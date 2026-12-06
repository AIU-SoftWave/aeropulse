"""AeroPulse structured Raspberry Pi edge firmware (`pi_node/main.py`).

Implements the Perception Layer super-loop (CSE 464 R1-R3):
- Strict HAL parity: `AeroPulseNode` interacts solely with `BaseHardwareAdapter`
  and never branches on `HARDWARE_MODE`.
- Fixed 2.0-second sensing & telemetry cycle over MQTT + TLS 1.2/1.3 (QoS 1).
- Retained birth message + broker Last Will & Testament (LWT) on `/status`.
- Immediate downlink `/cmd` actuation with measured round-trip `latency_ms` on `/ack`.
- Local/virtual D22 push button override toggle (`force_on` <-> `auto`).
- 15-second offline local safety failsafe if MQTT connectivity drops.
"""

from __future__ import annotations

import json
import logging
import signal
import ssl
import threading
import time
from datetime import datetime, timezone
from typing import Any

import paho.mqtt.client as mqtt

from pi_node import config
from pi_node.hal.base import ActuatorState, BaseHardwareAdapter, SensorReading
from pi_node.hal.rpi_adapter import RPiAdapter
from pi_node.hal.sim_adapter import SimAdapter

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("aeropulse.pi_node")


def _utc_now_iso() -> str:
    """Return current UTC timestamp in frozen ISO-8601 millisecond format."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def _compute_latency_ms(cmd_ts: str | None) -> float:
    """Calculate elapsed milliseconds between an ISO-8601 `cmd.ts` and now."""
    if not cmd_ts:
        return 0.0
    try:
        parsed = datetime.fromisoformat(cmd_ts.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        delta_ms = (datetime.now(timezone.utc) - parsed).total_seconds() * 1000.0
        return round(max(0.0, delta_ms), 2)
    except ValueError:
        return 0.0


def create_adapter(mode: str | None = None) -> BaseHardwareAdapter:
    """Factory instantiating the selected HAL adapter from `HARDWARE_MODE`."""
    selected = (mode or config.HARDWARE_MODE).strip().lower()
    if selected == "sim":
        return SimAdapter()
    if selected == "rpi":
        return RPiAdapter()
    raise ValueError(f"Unsupported HARDWARE_MODE={selected!r}; expected 'sim' or 'rpi'")


class AeroPulseNode:
    """Structured edge firmware controller for AeroPulse (`pi-01`)."""

    def __init__(
        self,
        adapter: BaseHardwareAdapter,
        device_id: str = config.DEVICE_ID,
        hw_mode: str = config.HARDWARE_MODE,
        sample_interval_s: float = config.SAMPLE_INTERVAL_S,
        failsafe_timeout_s: float = config.OFFLINE_FAILSAFE_TIMEOUT_S,
    ) -> None:
        self.adapter = adapter
        self.device_id = device_id
        self.hw_mode = hw_mode
        self.sample_interval_s = sample_interval_s
        self.failsafe_timeout_s = failsafe_timeout_s

        self._boot_mono: float = time.monotonic()
        self._stop_event = threading.Event()
        self._state_lock = threading.Lock()

        self.actuator_state: ActuatorState = ActuatorState()
        self._connected: bool = False
        self._disconnected_since: float | None = self._boot_mono
        self._failsafe_active: bool = False
        self._failsafe_aqi: str = "GOOD"
        self._last_motion_mono: float = self._boot_mono
        self._local_override_until: float = 0.0
        self._last_cmd_id: str | None = None

        self._topic_telemetry = config.topic_telemetry(device_id)
        self._topic_status = config.topic_status(device_id)
        self._topic_cmd = config.topic_cmd(device_id)
        self._topic_ack = config.topic_ack(device_id)
        self._topic_sim_env = config.topic_sim_env(device_id)

        self._client: mqtt.Client | None = None

    def uptime_s(self, now_mono: float | None = None) -> int:
        """Return integer seconds elapsed since node startup."""
        current = time.monotonic() if now_mono is None else now_mono
        return max(0, int(current - self._boot_mono))

    def _build_mqtt_client(self) -> mqtt.Client:
        client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id=f"aeropulse-{self.device_id}",
            protocol=mqtt.MQTTv311,
        )
        client.username_pw_set(config.MQTT_PI_USER, config.MQTT_PI_PASS)
        client.tls_set(
            ca_certs=config.MQTT_CA_CERT,
            tls_version=ssl.PROTOCOL_TLS_CLIENT,
        )
        client.reconnect_delay_set(min_delay=1, max_delay=10)

        lwt_payload = json.dumps(
            {
                "online": False,
                "hw_mode": self.hw_mode,
                "uptime_s": 0,
                "ts": _utc_now_iso(),
            }
        )
        client.will_set(self._topic_status, payload=lwt_payload, qos=1, retain=True)

        client.on_connect = self._on_connect
        client.on_disconnect = self._on_disconnect
        client.on_message = self._on_message
        return client

    def _on_connect(
        self,
        client: mqtt.Client,
        _userdata: Any,
        _flags: Any,
        reason_code: Any,
        _properties: Any = None,
    ) -> None:
        if reason_code == 0:
            with self._state_lock:
                self._connected = True
                self._disconnected_since = None
                if self._failsafe_active:
                    logger.info("Broker reconnected; leaving offline local failsafe mode")
                    self._failsafe_active = False
                    if self.actuator_state.mode == "failsafe":
                        self.actuator_state.mode = "auto"

            client.subscribe(self._topic_cmd, qos=1)
            client.subscribe(self._topic_sim_env, qos=1)

            birth_payload = json.dumps(
                {
                    "online": True,
                    "hw_mode": self.hw_mode,
                    "uptime_s": self.uptime_s(),
                    "ts": _utc_now_iso(),
                }
            )
            client.publish(self._topic_status, payload=birth_payload, qos=1, retain=True)
            logger.info(
                "Connected to MQTT TLS broker %s:%d (device=%s, mode=%s)",
                config.MQTT_HOST,
                config.MQTT_PORT,
                self.device_id,
                self.hw_mode,
            )
        else:
            logger.error("MQTT connection refused (reason_code=%s)", reason_code)

    def _on_disconnect(
        self,
        _client: mqtt.Client,
        _userdata: Any,
        _disconnect_flags: Any,
        reason_code: Any,
        _properties: Any = None,
    ) -> None:
        with self._state_lock:
            self._connected = False
            if self._disconnected_since is None:
                self._disconnected_since = time.monotonic()
        logger.warning("Disconnected from MQTT broker (reason_code=%s)", reason_code)

    def _on_message(
        self,
        _client: mqtt.Client,
        _userdata: Any,
        msg: mqtt.MQTTMessage,
    ) -> None:
        try:
            payload = json.loads(msg.payload.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            logger.warning("Ignoring malformed JSON on %s: %s", msg.topic, exc)
            return

        if not isinstance(payload, dict):
            logger.warning("Ignoring non-object JSON payload on %s", msg.topic)
            return

        if msg.topic == self._topic_cmd:
            self._handle_cmd(payload)
        elif msg.topic == self._topic_sim_env:
            self._handle_sim_env(payload)

    def _handle_cmd(self, payload: dict[str, Any]) -> None:
        cmd_id = str(payload.get("cmd_id", ""))
        cmd_ts = payload.get("ts")
        new_state = ActuatorState(
            fan_pct=max(0, min(100, int(payload.get("fan_pct", 0)))),
            relay=bool(payload.get("relay", False)),
            led=str(payload.get("led", "green")),
            buzzer=bool(payload.get("buzzer", False)),
            mode=str(payload.get("mode", "auto")),
            aqi_state=str(payload.get("aqi_state", "GOOD")),
        )

        self.adapter.apply_actuators(new_state)
        latency_ms = _compute_latency_ms(cmd_ts if isinstance(cmd_ts, str) else None)

        with self._state_lock:
            self.actuator_state = new_state
            self._last_cmd_id = cmd_id
            if new_state.mode == "auto":
                self._local_override_until = 0.0

        ack_payload = {
            "cmd_id": cmd_id,
            "applied": True,
            "latency_ms": latency_ms,
            "ts": _utc_now_iso(),
        }
        if self._client is not None:
            self._client.publish(self._topic_ack, payload=json.dumps(ack_payload), qos=1)
        logger.info(
            "Applied /cmd %s: aqi=%s fan=%d%% relay=%s led=%s buzzer=%s mode=%s (latency=%.1fms)",
            cmd_id,
            new_state.aqi_state,
            new_state.fan_pct,
            new_state.relay,
            new_state.led,
            new_state.buzzer,
            new_state.mode,
            latency_ms,
        )

    def _handle_sim_env(self, payload: dict[str, Any]) -> None:
        # Duck-typed dispatch preserves strict HAL parity without HARDWARE_MODE branching
        apply_sim = getattr(self.adapter, "apply_sim_env", None)
        if callable(apply_sim):
            apply_sim(payload)
            logger.info("Applied simulator environment update: %s", payload)

    def _handle_local_button(self, now_mono: float) -> None:
        with self._state_lock:
            currently_forced = self.actuator_state.mode != "auto"
            if not currently_forced:
                next_state = ActuatorState(
                    fan_pct=100,
                    relay=True,
                    led="blue",
                    buzzer=False,
                    mode="force_on",
                    aqi_state=self.actuator_state.aqi_state,
                )
                self._local_override_until = now_mono + config.OVERRIDE_DEFAULT_DURATION_S
                logger.info("Local D22 button pressed -> activating force_on override")
            else:
                next_state = ActuatorState(
                    fan_pct=self.actuator_state.fan_pct,
                    relay=self.actuator_state.relay,
                    led=self._led_for_aqi(self.actuator_state.aqi_state),
                    buzzer=False,
                    mode="auto",
                    aqi_state=self.actuator_state.aqi_state,
                )
                self._local_override_until = 0.0
                logger.info("Local D22 button pressed -> returning to auto mode")
            self.actuator_state = next_state

        self.adapter.apply_actuators(next_state)

    @staticmethod
    def _led_for_aqi(aqi_state: str) -> str:
        return {"GOOD": "green", "MODERATE": "yellow", "POOR": "red"}.get(aqi_state, "green")

    def _evaluate_offline_failsafe(self, reading: SensorReading, now_mono: float) -> None:
        """Run local AQI hysteresis control when disconnected > 15s (FR-07)."""
        with self._state_lock:
            if self._connected or self._disconnected_since is None:
                return
            if (now_mono - self._disconnected_since) < self.failsafe_timeout_s:
                return
            if not self._failsafe_active:
                logger.warning(
                    "MQTT disconnected > %.0fs — entering offline local safety failsafe",
                    self.failsafe_timeout_s,
                )
                self._failsafe_active = True

            # Respect active local button force_on override even while offline
            if self.actuator_state.mode == "force_on" and now_mono < self._local_override_until:
                return

            prev = self._failsafe_aqi
            poor_entry = (
                reading.pm25 >= config.PM25_POOR_ON
                or reading.humidity >= config.HUMIDITY_POOR_ON
                or reading.temp_c >= config.TEMP_POOR_ON
            )
            poor_exit = (
                reading.pm25 <= config.PM25_POOR_OFF
                and reading.humidity <= config.HUMIDITY_POOR_OFF
                and reading.temp_c <= config.TEMP_POOR_OFF
            )
            mod_entry = (
                reading.pm25 >= config.PM25_MODERATE_ON
                or reading.humidity >= config.HUMIDITY_MODERATE_ON
                or reading.temp_c >= config.TEMP_MODERATE_ON
            )
            mod_exit = (
                reading.pm25 <= config.PM25_MODERATE_OFF
                and reading.humidity <= config.HUMIDITY_MODERATE_OFF
                and reading.temp_c <= config.TEMP_MODERATE_OFF
            )

            if poor_entry:
                aqi = "POOR"
            elif prev == "POOR":
                aqi = "MODERATE" if poor_exit else "POOR"
            elif prev == "MODERATE":
                aqi = "GOOD" if mod_exit else "MODERATE"
            else:
                aqi = "MODERATE" if mod_entry else "GOOD"

            self._failsafe_aqi = aqi
            unoccupied_eco = (now_mono - self._last_motion_mono) >= config.OCCUPANCY_TIMEOUT_S

            if aqi == "POOR":
                target = ActuatorState(
                    fan_pct=100,
                    relay=True,
                    led="red",
                    buzzer=not unoccupied_eco,
                    mode="failsafe",
                    aqi_state="POOR",
                )
            elif aqi == "MODERATE":
                target = ActuatorState(
                    fan_pct=35 if unoccupied_eco else 60,
                    relay=not unoccupied_eco,
                    led="yellow",
                    buzzer=False,
                    mode="failsafe",
                    aqi_state="MODERATE",
                )
            else:
                target = ActuatorState(
                    fan_pct=0,
                    relay=False,
                    led="green",
                    buzzer=False,
                    mode="failsafe",
                    aqi_state="GOOD",
                )

            self.actuator_state = target

        self.adapter.apply_actuators(target)

    def run_once(self, now_mono: float | None = None) -> dict[str, Any]:
        """Execute a single 2.0-second sensing, failsafe, and telemetry publish tick."""
        now = time.monotonic() if now_mono is None else now_mono
        reading = self.adapter.read_sensors()

        with self._state_lock:
            if reading.occupied:
                self._last_motion_mono = now
            if (
                self._local_override_until > 0.0
                and now >= self._local_override_until
                and self.actuator_state.mode == "force_on"
            ):
                self._local_override_until = 0.0
                self.actuator_state.mode = "auto"

        if self.adapter.poll_button_pressed():
            self._handle_local_button(now)

        self._evaluate_offline_failsafe(reading, now)

        with self._state_lock:
            state = self.actuator_state
            connected = self._connected

        telemetry = {
            "ts": _utc_now_iso(),
            "pm25": reading.pm25,
            "dust_v": reading.dust_v,
            "temp_c": reading.temp_c,
            "humidity": reading.humidity,
            "occupied": reading.occupied,
            "fan_pct": state.fan_pct,
            "relay": state.relay,
            "led": state.led,
            "buzzer": state.buzzer,
            "mode": state.mode,
            "aqi_state": state.aqi_state,
            "current_ma": self.adapter.estimate_current_ma(),
            "uptime_s": self.uptime_s(now),
            "fault": reading.fault,
        }

        if connected and self._client is not None:
            self._client.publish(self._topic_telemetry, payload=json.dumps(telemetry), qos=1)

        return telemetry

    def start(self) -> None:
        """Connect to the Mosquitto TLS broker and run the 2.0-second firmware loop."""
        self._client = self._build_mqtt_client()
        self._client.loop_start()

        try:
            self._client.connect_async(config.MQTT_HOST, config.MQTT_PORT, keepalive=30)
        except Exception as exc:  # noqa: BLE001
            logger.error("Initial MQTT connect_async error: %s", exc)

        logger.info("AeroPulse pi_node loop started (interval=%.1fs)", self.sample_interval_s)
        try:
            while not self._stop_event.is_set():
                tick_start = time.monotonic()
                try:
                    self.run_once(now_mono=tick_start)
                except Exception as exc:  # noqa: BLE001
                    logger.exception("Unhandled error during sensing cycle: %s", exc)

                elapsed = time.monotonic() - tick_start
                sleep_s = max(0.05, self.sample_interval_s - elapsed)
                self._stop_event.wait(timeout=sleep_s)
        finally:
            self.stop()

    def stop(self) -> None:
        """Gracefully publish offline status, disconnect MQTT, and release hardware."""
        self._stop_event.set()
        if self._client is not None:
            try:
                if self._connected:
                    offline_payload = json.dumps(
                        {
                            "online": False,
                            "hw_mode": self.hw_mode,
                            "uptime_s": self.uptime_s(),
                            "ts": _utc_now_iso(),
                        }
                    )
                    info = self._client.publish(
                        self._topic_status,
                        payload=offline_payload,
                        qos=1,
                        retain=True,
                    )
                    info.wait_for_publish(timeout=2.0)
            except Exception:  # noqa: BLE001
                pass
            try:
                self._client.loop_stop()
                self._client.disconnect()
            except Exception:  # noqa: BLE001
                pass
            self._client = None

        self.adapter.cleanup()
        logger.info("AeroPulse pi_node stopped cleanly")


def main() -> None:
    """Entry point for `python -m pi_node.main`."""
    adapter = create_adapter(config.HARDWARE_MODE)
    node = AeroPulseNode(adapter=adapter, device_id=config.DEVICE_ID, hw_mode=config.HARDWARE_MODE)

    def _handle_signal(signum: int, _frame: Any) -> None:
        logger.info("Received signal %d — shutting down AeroPulse pi_node", signum)
        node._stop_event.set()

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)
    node.start()


if __name__ == "__main__":
    main()
