"""FastAPI backend, MQTT-over-TLS bridge, and WebSocket hub for AeroPulse."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import tempfile
import threading
import time
import uuid
from collections import deque
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

import paho.mqtt.client as mqtt
from fastapi import FastAPI, Query, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.database import AeroPulseDB
from backend.rules_engine import AQIRulesEngine, RuleDecision, RulesConfig

logger = logging.getLogger("aeropulse.backend")

STATIC_DIR = Path(__file__).resolve().parent / "static"

OverrideMode = Literal["auto", "force_on", "force_off", "silence_buzzer"]
SimPresetName = Literal[
    "normal",
    "soldering_spike",
    "humid_crowded",
    "empty_eco",
    "sensor_fault",
]


def _utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format with millisecond precision."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _resolve_db_path() -> str:
    """Resolve SQLite database path from DB_PATH env var with safe local fallback."""
    explicit = os.getenv("DB_PATH")
    if explicit:
        return explicit

    default_path = Path("/app/data/aeropulse.db")
    try:
        default_path.parent.mkdir(parents=True, exist_ok=True)
        return str(default_path)
    except OSError:
        fallback = Path(tempfile.gettempdir()) / "aeropulse" / "aeropulse.db"
        logger.warning("Default DB directory /app/data unavailable; falling back to %s", fallback)
        return str(fallback)


class OverrideRequest(BaseModel):
    """Request payload for POST /api/override."""

    mode: OverrideMode
    duration_s: int | None = Field(default=None, ge=1, le=3600)


class SimEnvRequest(BaseModel):
    """Request payload for POST /api/sim/env."""

    pm25_injection: float | None = Field(default=None, ge=0.0, le=500.0)
    humidity_target: float | None = Field(default=None, ge=0.0, le=100.0)
    temp_target: float | None = Field(default=None, ge=-10.0, le=80.0)
    occupied: bool | None = None
    fault: str | None = None


class SimPresetRequest(BaseModel):
    """Request payload for POST /api/sim/preset."""

    preset: SimPresetName


class ConnectionManager:
    """Manages active browser WebSocket connections and fan-out broadcasts."""

    def __init__(self) -> None:
        self._connections: set[WebSocket] = set()

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self._connections.add(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        self._connections.discard(websocket)

    async def broadcast(self, message: dict[str, Any]) -> None:
        if not self._connections:
            return
        dead: list[WebSocket] = []
        for ws in list(self._connections):
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self._connections.discard(ws)


class BackendRuntime:
    """Holds backend state, SQLite storage, AQI rules engine, WebSockets, and MQTT client."""

    def __init__(self, loop: asyncio.AbstractEventLoop | None = None) -> None:
        self.device_id: str = os.getenv("DEVICE_ID", "pi-01")
        self.hw_mode: str = os.getenv("HARDWARE_MODE", "sim")
        self.mqtt_host: str = os.getenv("MQTT_HOST", "mosquitto")
        self.mqtt_port: int = int(os.getenv("MQTT_PORT", "8883"))
        self.mqtt_ca_cert: str = os.getenv("MQTT_CA_CERT", "/certs/ca.crt")
        self.mqtt_user: str = os.getenv("MQTT_BACKEND_USER", "backend_service")
        self.mqtt_pass: str = os.getenv("MQTT_BACKEND_PASS", "")

        self.db = AeroPulseDB(_resolve_db_path())
        self.rules = AQIRulesEngine(RulesConfig.from_env())
        self.ws_manager = ConnectionManager()
        self.loop = loop

        self._state_lock = threading.Lock()
        self.start_time: float = time.monotonic()
        self.mqtt_connected: bool = False
        self.latest_telemetry: dict[str, Any] | None = None
        self.latest_pi_status: dict[str, Any] = {
            "online": False,
            "hw_mode": self.hw_mode,
            "uptime_s": 0,
            "ts": None,
        }
        self.mqtt_frames: deque[dict[str, Any]] = deque(maxlen=40)
        self.last_published_cmd: tuple[int, bool, str, bool, str, str] | None = None
        self._cmd_counter: int = 0
        self.mqtt_client: mqtt.Client | None = None

    def start_mqtt(self) -> None:
        """Initialize and start the background paho-mqtt v2 TLS client gracefully."""
        if not self.mqtt_ca_cert or not Path(self.mqtt_ca_cert).is_file():
            logger.warning(
                "MQTT CA certificate not found at '%s'; running backend without active MQTT link.",
                self.mqtt_ca_cert,
            )
            return

        client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id=f"aeropulse-backend-{uuid.uuid4().hex[:8]}",
            protocol=mqtt.MQTTv311,
        )
        if self.mqtt_user:
            client.username_pw_set(self.mqtt_user, self.mqtt_pass)

        try:
            client.tls_set(ca_certs=self.mqtt_ca_cert)
            client.reconnect_delay_set(min_delay=1, max_delay=30)
            client.on_connect = self._on_connect
            client.on_disconnect = self._on_disconnect
            client.on_message = self._on_message
            client.connect_async(self.mqtt_host, self.mqtt_port, keepalive=60)
            client.loop_start()
            self.mqtt_client = client
            logger.info(
                "Started MQTT TLS client targeting %s:%d",
                self.mqtt_host,
                self.mqtt_port,
            )
        except Exception as exc:
            logger.warning("Failed to start MQTT TLS client: %s", exc)
            self.mqtt_client = None

    def shutdown(self) -> None:
        """Stop background MQTT loop and close SQLite connection cleanly."""
        if self.mqtt_client is not None:
            try:
                self.mqtt_client.loop_stop()
                self.mqtt_client.disconnect()
            except Exception as exc:
                logger.debug("Ignoring MQTT disconnect error during shutdown: %s", exc)
            self.mqtt_client = None
        self.mqtt_connected = False
        self.db.close()

    def _schedule_broadcast(self, message: dict[str, Any]) -> None:
        loop = self.loop
        if loop is None or not loop.is_running():
            return
        try:
            asyncio.run_coroutine_threadsafe(self.ws_manager.broadcast(message), loop)
        except RuntimeError:
            pass

    def _record_mqtt_frame(
        self,
        direction: Literal["rx", "tx"],
        topic: str,
        payload: dict[str, Any],
        qos: int = 1,
    ) -> dict[str, Any]:
        frame = {
            "ts": _utc_now_iso(),
            "direction": direction,
            "topic": topic,
            "qos": qos,
            "payload": payload,
        }
        with self._state_lock:
            self.mqtt_frames.append(frame)
        self._schedule_broadcast({"type": "mqtt_frame", "payload": frame})
        return frame

    def _publish_json(self, topic: str, payload: dict[str, Any], qos: int = 1) -> bool:
        published = False
        if self.mqtt_client is not None and self.mqtt_connected:
            try:
                info = self.mqtt_client.publish(topic, json.dumps(payload), qos=qos, retain=False)
                published = info.rc == mqtt.MQTT_ERR_SUCCESS
            except Exception as exc:
                logger.warning("Failed to publish to %s: %s", topic, exc)
        self._record_mqtt_frame("tx", topic, payload, qos=qos)
        return published

    def _next_cmd_id(self) -> str:
        with self._state_lock:
            self._cmd_counter += 1
            return f"c-{self._cmd_counter}"

    def _publish_decision_cmd(self, device_id: str, decision: RuleDecision) -> dict[str, Any]:
        cmd_id = self._next_cmd_id()
        cmd_payload: dict[str, Any] = {
            "cmd_id": cmd_id,
            "ts": _utc_now_iso(),
            "aqi_state": decision.aqi_state,
            "fan_pct": decision.fan_pct,
            "relay": decision.relay,
            "led": decision.led,
            "buzzer": decision.buzzer,
            "mode": decision.mode,
            "source": decision.source,
        }
        target_tuple = (
            decision.fan_pct,
            decision.relay,
            decision.led,
            decision.buzzer,
            decision.mode,
            decision.aqi_state,
        )
        with self._state_lock:
            self.last_published_cmd = target_tuple

        topic = f"lab/airquality/{device_id}/cmd"
        self._publish_json(topic, cmd_payload, qos=1)
        self.db.insert_actuator_event(cmd_payload)
        return cmd_payload

    def _on_connect(
        self,
        client: mqtt.Client,
        userdata: Any,
        flags: Any,
        reason_code: Any,
        properties: Any,
    ) -> None:
        is_failure = bool(getattr(reason_code, "is_failure", reason_code != 0))
        if is_failure:
            self.mqtt_connected = False
            logger.warning("MQTT broker rejected connection: %s", reason_code)
            return

        self.mqtt_connected = True
        topics = [
            ("lab/airquality/+/telemetry", 1),
            ("lab/airquality/+/status", 1),
            ("lab/airquality/+/ack", 1),
        ]
        client.subscribe(topics)
        logger.info("Connected to MQTT TLS broker and subscribed to AeroPulse topics.")

    def _on_disconnect(
        self,
        client: mqtt.Client,
        userdata: Any,
        disconnect_flags: Any,
        reason_code: Any,
        properties: Any,
    ) -> None:
        self.mqtt_connected = False
        logger.warning("Disconnected from MQTT broker (reason=%s)", reason_code)

    def _on_message(self, client: mqtt.Client, userdata: Any, msg: mqtt.MQTTMessage) -> None:
        try:
            payload = json.loads(msg.payload.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            logger.warning("Ignoring malformed JSON on %s: %s", msg.topic, exc)
            return

        if not isinstance(payload, dict):
            logger.warning("Ignoring non-object JSON payload on %s", msg.topic)
            return

        self._record_mqtt_frame("rx", msg.topic, payload, qos=int(msg.qos))

        parts = msg.topic.split("/")
        if len(parts) < 4 or parts[0] != "lab" or parts[1] != "airquality":
            return

        device_id = parts[2]
        subtopic = "/".join(parts[3:])

        if subtopic == "telemetry":
            self.handle_telemetry(device_id, payload)
        elif subtopic == "status":
            self.handle_status(device_id, payload)
        elif subtopic == "ack":
            self.handle_ack(device_id, payload)

    def handle_telemetry(self, device_id: str, payload: dict[str, Any]) -> RuleDecision:
        """Process an incoming telemetry payload through rules, DB persistence, and downlink."""
        with self._state_lock:
            decision = self.rules.evaluate(payload)
            override_status = self.rules.get_override_status()
            prev_cmd = self.last_published_cmd

        enriched = dict(payload)
        enriched["ts"] = str(payload.get("ts") or _utc_now_iso())
        enriched["device_id"] = device_id
        enriched["aqi_state"] = decision.aqi_state
        enriched["mode"] = decision.mode
        enriched["eco_active"] = decision.eco_active
        enriched["eco_mode"] = decision.eco_active
        enriched["override"] = override_status

        with self._state_lock:
            self.latest_telemetry = enriched

        self.db.insert_telemetry(enriched)

        for alert in decision.alerts:
            stored = self.db.insert_alert(
                severity=str(alert["severity"]),
                title=str(alert["title"]),
                message=str(alert["message"]),
                aqi_state=str(alert["aqi_state"]),
                ts=alert.get("ts"),
            )
            self._schedule_broadcast({"type": "alert", "payload": stored})

        target_tuple = (
            decision.fan_pct,
            decision.relay,
            decision.led,
            decision.buzzer,
            decision.mode,
            decision.aqi_state,
        )
        fan_drift = "fan_pct" in payload and payload.get("fan_pct") != decision.fan_pct
        if prev_cmd != target_tuple or fan_drift:
            self._publish_decision_cmd(device_id, decision)

        self._schedule_broadcast({"type": "telemetry", "payload": enriched})
        return decision

    def handle_status(self, device_id: str, payload: dict[str, Any]) -> None:
        """Process an incoming retained birth or LWT /status message."""
        status_obj = {
            "device_id": device_id,
            "online": bool(payload.get("online", False)),
            "hw_mode": str(payload.get("hw_mode") or self.hw_mode),
            "uptime_s": payload.get("uptime_s", 0),
            "ts": str(payload.get("ts") or _utc_now_iso()),
        }
        with self._state_lock:
            self.latest_pi_status = status_obj
        self._schedule_broadcast({"type": "status", "payload": status_obj})

    def handle_ack(self, device_id: str, payload: dict[str, Any]) -> None:
        """Process an incoming /ack message and record round-trip command latency."""
        cmd_id = payload.get("cmd_id")
        latency_ms = payload.get("latency_ms")
        if cmd_id is not None and latency_ms is not None:
            try:
                self.db.update_event_latency(str(cmd_id), float(latency_ms))
            except (TypeError, ValueError):
                logger.warning("Invalid latency_ms in ack from %s: %r", device_id, latency_ms)

    def apply_override_and_publish(
        self,
        mode: str,
        duration_s: int | None = None,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        """Update override mode, re-evaluate immediately, and publish downlink /cmd."""
        with self._state_lock:
            override = self.rules.set_override(mode=mode, duration_s=duration_s)
            baseline = dict(
                self.latest_telemetry
                or {
                    "pm25": 0.0,
                    "humidity": 45.0,
                    "temp_c": 23.0,
                    "occupied": True,
                }
            )
            decision = self.rules.evaluate(baseline)

        cmd = self._publish_decision_cmd(self.device_id, decision)
        return override, cmd

    def publish_sim_env(self, payload: dict[str, Any]) -> tuple[str, bool]:
        """Publish a simulator environment or preset message to /sim/env."""
        topic = f"lab/airquality/{self.device_id}/sim/env"
        published = self._publish_json(topic, payload, qos=1)
        return topic, published

    def trigger_sim_button(self) -> tuple[str, bool, dict[str, Any], dict[str, Any]]:
        """Publish virtual button press to /sim/env and toggle local override immediately."""
        topic, published = self.publish_sim_env({"button_press": True})

        with self._state_lock:
            current_override = self.rules.get_override_status()
            occupied = bool((self.latest_telemetry or {}).get("occupied", True))
            if current_override["active"]:
                next_mode = "auto"
            elif self.rules.current_state == "POOR" and occupied:
                next_mode = "silence_buzzer"
            else:
                next_mode = "force_on"

        override, cmd = self.apply_override_and_publish(mode=next_mode)
        return topic, published, override, cmd

    def build_health(self) -> dict[str, Any]:
        """Build the GET /api/health response payload."""
        stats = self.db.get_stats()
        with self._state_lock:
            pi_status = dict(self.latest_pi_status)
        pi_online = bool(pi_status.get("online", False))
        return {
            "status": "ok",
            "device_id": self.device_id,
            "mqtt_connected": self.mqtt_connected,
            "broker_connected": self.mqtt_connected,
            "pi_online": pi_online,
            "online": pi_online,
            "hw_mode": str(pi_status.get("hw_mode") or self.hw_mode),
            "uptime_s": round(time.monotonic() - self.start_time, 1),
            "msg_count": stats["msg_count"],
            "avg_latency_ms": stats["avg_latency_ms"],
        }

    def build_state_snapshot(self) -> dict[str, Any]:
        """Build the GET /api/state and initial WS /ws/live snapshot payload."""
        health = self.build_health()
        alerts = self.db.get_alerts(limit=30)
        with self._state_lock:
            telemetry = dict(self.latest_telemetry) if self.latest_telemetry is not None else None
            aqi_state = self.rules.current_state
            eco_active = self.rules.eco_active
            override = self.rules.get_override_status()
            pi_status = dict(self.latest_pi_status)
            frames = list(self.mqtt_frames)

        return {
            "device_id": self.device_id,
            "online": health["pi_online"],
            "hw_mode": health["hw_mode"],
            "telemetry": telemetry,
            "aqi_state": aqi_state,
            "eco_active": eco_active,
            "eco_mode": eco_active,
            "override": override,
            "pi_status": pi_status,
            "alerts": alerts,
            "recent_alerts": alerts,
            "mqtt_frames": frames,
            "health": health,
        }


def _get_runtime(application: FastAPI) -> BackendRuntime:
    runtime: BackendRuntime | None = getattr(application.state, "runtime", None)
    if runtime is None:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            loop = None
        runtime = BackendRuntime(loop=loop)
        application.state.runtime = runtime
    elif runtime.loop is None:
        try:
            runtime.loop = asyncio.get_running_loop()
        except RuntimeError:
            pass
    return runtime


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    """Initialize SQLite, Rules Engine, WebSockets, and MQTT TLS client on startup."""
    loop = asyncio.get_running_loop()
    runtime = BackendRuntime(loop=loop)
    application.state.runtime = runtime
    runtime.start_mqtt()
    try:
        yield
    finally:
        runtime.shutdown()
        application.state.runtime = None


app = FastAPI(
    title="AeroPulse Backend",
    description="Autonomous Lab Air Quality Sensing & Closed-Loop Ventilation IoT Platform",
    version="1.0.0",
    lifespan=lifespan,
)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR), check_dir=False), name="static")


@app.get("/", response_model=None)
async def serve_index() -> Response:
    """Serve the 3-tab browser UI entry page."""
    index_path = STATIC_DIR / "index.html"
    if index_path.is_file():
        return FileResponse(index_path)
    return HTMLResponse(
        content=(
            "<!doctype html><html><head><title>AeroPulse Backend</title></head>"
            "<body><h1>AeroPulse Backend Running</h1>"
            "<p>UI assets not mounted yet. Visit <code>/api/health</code> or "
            "<code>/api/state</code>.</p></body></html>"
        ),
        status_code=200,
    )


@app.get("/api/health")
async def get_health() -> dict[str, Any]:
    """Return MQTT broker connectivity, Pi LWT online state, uptime, and latency stats."""
    runtime = _get_runtime(app)
    return runtime.build_health()


@app.get("/api/state")
async def get_state() -> dict[str, Any]:
    """Return latest telemetry, AQI rules state, override status, alerts, and MQTT frames."""
    runtime = _get_runtime(app)
    return runtime.build_state_snapshot()


@app.get("/api/history")
async def get_history(limit: int = Query(default=120, ge=1, le=5000)) -> dict[str, Any]:
    """Return recent telemetry history in chronological order (oldest -> newest)."""
    runtime = _get_runtime(app)
    items = runtime.db.get_history(limit=limit)
    return {"count": len(items), "items": items}


@app.get("/api/export/csv")
async def export_csv() -> Response:
    """Download stored telemetry history as a CSV file."""
    runtime = _get_runtime(app)
    csv_body = runtime.db.export_csv()
    return Response(
        content=csv_body,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="aeropulse_telemetry.csv"'},
    )


@app.post("/api/override")
async def post_override(req: OverrideRequest) -> dict[str, Any]:
    """Apply a manual override and immediately publish a downlink /cmd over MQTT+TLS."""
    runtime = _get_runtime(app)
    override, cmd = runtime.apply_override_and_publish(mode=req.mode, duration_s=req.duration_s)
    effective_duration = (
        0
        if req.mode == "auto"
        else (
            req.duration_s
            if req.duration_s is not None
            else runtime.rules.config.override_default_duration_s
        )
    )
    return {
        "ok": True,
        "applied": True,
        "mode": override["mode"],
        "duration_s": effective_duration,
        "cmd_id": cmd["cmd_id"],
        "override": override,
        "cmd": cmd,
    }


@app.post("/api/sim/env")
async def post_sim_env(req: SimEnvRequest) -> dict[str, Any]:
    """Publish updated simulator room physics targets to /sim/env over MQTT+TLS."""
    runtime = _get_runtime(app)
    raw = req.model_dump(exclude_unset=True)
    payload = {key: value for key, value in raw.items() if value is not None or key == "fault"}
    topic, published = runtime.publish_sim_env(payload)
    return {
        "ok": True,
        "published": published,
        "topic": topic,
        "payload": payload,
    }


@app.post("/api/sim/preset")
async def post_sim_preset(req: SimPresetRequest) -> dict[str, Any]:
    """Publish one of the 5 frozen simulator presets to /sim/env over MQTT+TLS."""
    runtime = _get_runtime(app)
    topic, published = runtime.publish_sim_env({"preset": req.preset})
    return {
        "ok": True,
        "published": published,
        "preset": req.preset,
        "topic": topic,
    }


@app.post("/api/sim/button")
async def post_sim_button() -> dict[str, Any]:
    """Trigger a virtual D22 push button press and immediately toggle local override."""
    runtime = _get_runtime(app)
    topic, published, override, cmd = runtime.trigger_sim_button()
    return {
        "ok": True,
        "published": published,
        "button_press": True,
        "topic": topic,
        "override": override,
        "cmd": cmd,
    }


@app.websocket("/ws/live")
async def websocket_live(websocket: WebSocket) -> None:
    """Stream real-time telemetry, alerts, status, and MQTT frames to browser tabs."""
    runtime = _get_runtime(app)
    await runtime.ws_manager.connect(websocket)
    try:
        await websocket.send_json({"type": "state", "payload": runtime.build_state_snapshot()})
        while True:
            text = await websocket.receive_text()
            if text.strip().lower() == "ping":
                await websocket.send_json({"type": "pong", "payload": {"ts": _utc_now_iso()}})
    except WebSocketDisconnect:
        pass
    finally:
        runtime.ws_manager.disconnect(websocket)
