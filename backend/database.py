"""Thread-safe SQLite (WAL) persistence layer for AeroPulse."""

from __future__ import annotations

import csv
import io
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

CSV_COLUMNS: tuple[str, ...] = (
    "ts",
    "pm25",
    "dust_v",
    "temp_c",
    "humidity",
    "occupied",
    "fan_pct",
    "relay",
    "led",
    "buzzer",
    "mode",
    "aqi_state",
    "current_ma",
    "uptime_s",
    "fault",
)


def _utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format with millisecond precision."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _to_int_bool(value: Any) -> int | None:
    """Convert a boolean-like value to SQLite integer (0/1), preserving None."""
    if value is None:
        return None
    return 1 if bool(value) else 0


def _to_csv_bool(value: Any) -> str:
    """Format an integer/bool column value as lowercase JSON/CSV boolean string."""
    if value is None:
        return ""
    return "true" if bool(value) else "false"


class AeroPulseDB:
    """Thread-safe SQLite time-series database using WAL mode."""

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        if db_path != ":memory:":
            parent = Path(db_path).parent
            if str(parent):
                parent.mkdir(parents=True, exist_ok=True)

        self._lock = threading.Lock()
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL;")
            self._conn.execute("PRAGMA synchronous=NORMAL;")
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS telemetry (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts TEXT NOT NULL,
                    device_id TEXT NOT NULL,
                    pm25 REAL,
                    dust_v REAL,
                    temp_c REAL,
                    humidity REAL,
                    occupied INTEGER,
                    fan_pct INTEGER,
                    relay INTEGER,
                    led TEXT,
                    buzzer INTEGER,
                    mode TEXT,
                    aqi_state TEXT,
                    current_ma REAL,
                    uptime_s REAL,
                    fault TEXT
                );
                CREATE INDEX IF NOT EXISTS idx_telemetry_ts ON telemetry(ts);

                CREATE TABLE IF NOT EXISTS actuator_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts TEXT NOT NULL,
                    cmd_id TEXT UNIQUE,
                    source TEXT,
                    aqi_state TEXT,
                    fan_pct INTEGER,
                    relay INTEGER,
                    led TEXT,
                    buzzer INTEGER,
                    mode TEXT,
                    latency_ms REAL
                );
                CREATE INDEX IF NOT EXISTS idx_actuator_events_ts ON actuator_events(ts);

                CREATE TABLE IF NOT EXISTS alerts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts TEXT NOT NULL,
                    severity TEXT,
                    title TEXT,
                    message TEXT,
                    aqi_state TEXT
                );
                CREATE INDEX IF NOT EXISTS idx_alerts_ts ON alerts(ts);
                """
            )
            self._conn.commit()

    def insert_telemetry(self, record: dict[str, Any]) -> int:
        """Persist a single telemetry record and return its inserted row id."""
        ts = str(record.get("ts") or _utc_now_iso())
        device_id = str(record.get("device_id") or "pi-01")
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT INTO telemetry (
                    ts, device_id, pm25, dust_v, temp_c, humidity,
                    occupied, fan_pct, relay, led, buzzer, mode,
                    aqi_state, current_ma, uptime_s, fault
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ts,
                    device_id,
                    record.get("pm25"),
                    record.get("dust_v"),
                    record.get("temp_c"),
                    record.get("humidity"),
                    _to_int_bool(record.get("occupied")),
                    record.get("fan_pct"),
                    _to_int_bool(record.get("relay")),
                    record.get("led"),
                    _to_int_bool(record.get("buzzer")),
                    record.get("mode"),
                    record.get("aqi_state"),
                    record.get("current_ma"),
                    record.get("uptime_s"),
                    record.get("fault"),
                ),
            )
            self._conn.commit()
            return int(cur.lastrowid or 0)

    def insert_actuator_event(self, event: dict[str, Any]) -> int:
        """Persist a downlink actuator command event and return its row id."""
        ts = str(event.get("ts") or _utc_now_iso())
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT INTO actuator_events (
                    ts, cmd_id, source, aqi_state, fan_pct,
                    relay, led, buzzer, mode, latency_ms
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(cmd_id) DO UPDATE SET
                    ts = excluded.ts,
                    source = excluded.source,
                    aqi_state = excluded.aqi_state,
                    fan_pct = excluded.fan_pct,
                    relay = excluded.relay,
                    led = excluded.led,
                    buzzer = excluded.buzzer,
                    mode = excluded.mode,
                    latency_ms = COALESCE(excluded.latency_ms, actuator_events.latency_ms)
                """,
                (
                    ts,
                    event.get("cmd_id"),
                    event.get("source"),
                    event.get("aqi_state"),
                    event.get("fan_pct"),
                    _to_int_bool(event.get("relay")),
                    event.get("led"),
                    _to_int_bool(event.get("buzzer")),
                    event.get("mode"),
                    event.get("latency_ms"),
                ),
            )
            self._conn.commit()
            return int(cur.lastrowid or 0)

    def update_event_latency(self, cmd_id: str, latency_ms: float) -> bool:
        """Update measured acknowledgment latency for a previously logged command."""
        with self._lock:
            cur = self._conn.execute(
                "UPDATE actuator_events SET latency_ms = ? WHERE cmd_id = ?",
                (float(latency_ms), cmd_id),
            )
            self._conn.commit()
            return cur.rowcount > 0

    def insert_alert(
        self,
        severity: str,
        title: str,
        message: str,
        aqi_state: str,
        ts: str | None = None,
    ) -> dict[str, Any]:
        """Insert an alert record and return its dictionary representation."""
        alert_ts = ts or _utc_now_iso()
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT INTO alerts (ts, severity, title, message, aqi_state)
                VALUES (?, ?, ?, ?, ?)
                """,
                (alert_ts, severity, title, message, aqi_state),
            )
            self._conn.commit()
            alert_id = int(cur.lastrowid or 0)
        return {
            "id": alert_id,
            "ts": alert_ts,
            "severity": severity,
            "level": severity,
            "title": title,
            "message": message,
            "aqi_state": aqi_state,
        }

    def get_history(self, limit: int = 120) -> list[dict[str, Any]]:
        """Return recent telemetry rows in chronological (oldest -> newest) order."""
        safe_limit = max(1, min(int(limit), 5000))
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT
                    id, ts, device_id, pm25, dust_v, temp_c, humidity,
                    occupied, fan_pct, relay, led, buzzer, mode,
                    aqi_state, current_ma, uptime_s, fault
                FROM telemetry
                ORDER BY id DESC
                LIMIT ?
                """,
                (safe_limit,),
            ).fetchall()

        items: list[dict[str, Any]] = []
        for row in reversed(rows):
            items.append(
                {
                    "id": row["id"],
                    "ts": row["ts"],
                    "device_id": row["device_id"],
                    "pm25": row["pm25"],
                    "dust_v": row["dust_v"],
                    "temp_c": row["temp_c"],
                    "humidity": row["humidity"],
                    "occupied": bool(row["occupied"]) if row["occupied"] is not None else False,
                    "fan_pct": row["fan_pct"],
                    "relay": bool(row["relay"]) if row["relay"] is not None else False,
                    "led": row["led"],
                    "buzzer": bool(row["buzzer"]) if row["buzzer"] is not None else False,
                    "mode": row["mode"],
                    "aqi_state": row["aqi_state"],
                    "current_ma": row["current_ma"],
                    "uptime_s": row["uptime_s"],
                    "fault": row["fault"],
                }
            )
        return items

    def get_alerts(self, limit: int = 30) -> list[dict[str, Any]]:
        """Return recent alerts ordered newest first."""
        safe_limit = max(1, min(int(limit), 500))
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT id, ts, severity, title, message, aqi_state
                FROM alerts
                ORDER BY id DESC
                LIMIT ?
                """,
                (safe_limit,),
            ).fetchall()

        return [
            {
                "id": row["id"],
                "ts": row["ts"],
                "severity": row["severity"],
                "level": row["severity"],
                "title": row["title"],
                "message": row["message"],
                "aqi_state": row["aqi_state"],
            }
            for row in rows
        ]

    def get_stats(self) -> dict[str, Any]:
        """Return telemetry message count and rolling average command latency (ms)."""
        with self._lock:
            count_row = self._conn.execute("SELECT COUNT(*) AS cnt FROM telemetry").fetchone()
            latency_row = self._conn.execute(
                """
                SELECT AVG(latency_ms) AS avg_lat
                FROM (
                    SELECT latency_ms
                    FROM actuator_events
                    WHERE latency_ms IS NOT NULL
                    ORDER BY id DESC
                    LIMIT 50
                )
                """
            ).fetchone()

        msg_count = int(count_row["cnt"]) if count_row is not None else 0
        avg_val = latency_row["avg_lat"] if latency_row is not None else None
        avg_latency_ms = round(float(avg_val), 2) if avg_val is not None else 0.0
        return {
            "msg_count": msg_count,
            "avg_latency_ms": avg_latency_ms,
        }

    def export_csv(self) -> str:
        """Export all stored telemetry rows chronologically as CSV with a header row."""
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT
                    ts, pm25, dust_v, temp_c, humidity, occupied,
                    fan_pct, relay, led, buzzer, mode, aqi_state,
                    current_ma, uptime_s, fault
                FROM telemetry
                ORDER BY id ASC
                """
            ).fetchall()

        buf = io.StringIO()
        writer = csv.writer(buf, lineterminator="\n")
        writer.writerow(CSV_COLUMNS)
        for row in rows:
            writer.writerow(
                [
                    row["ts"] or "",
                    "" if row["pm25"] is None else row["pm25"],
                    "" if row["dust_v"] is None else row["dust_v"],
                    "" if row["temp_c"] is None else row["temp_c"],
                    "" if row["humidity"] is None else row["humidity"],
                    _to_csv_bool(row["occupied"]),
                    "" if row["fan_pct"] is None else row["fan_pct"],
                    _to_csv_bool(row["relay"]),
                    row["led"] or "",
                    _to_csv_bool(row["buzzer"]),
                    row["mode"] or "",
                    row["aqi_state"] or "",
                    "" if row["current_ma"] is None else row["current_ma"],
                    "" if row["uptime_s"] is None else row["uptime_s"],
                    "" if row["fault"] is None else row["fault"],
                ]
            )
        return buf.getvalue()

    def close(self) -> None:
        """Close the underlying SQLite connection safely."""
        with self._lock:
            self._conn.close()
