"""Core M2 unit tests for AeroPulse calibration, AQI rules, SimAdapter physics, and SQLite DB."""

from __future__ import annotations

import csv
import io
from pathlib import Path

import pytest

from backend.database import CSV_COLUMNS, AeroPulseDB
from backend.rules_engine import AQIRulesEngine, RulesConfig
from pi_node.config import (
    PIN_BUTTON,
    PIN_BUZZER,
    PIN_DHT11,
    PIN_DUST_LED,
    PIN_FAN_DIR,
    PIN_FAN_PWM,
    PIN_PIR,
    PIN_RELAY,
    PIN_RGB_B,
    PIN_RGB_G,
    PIN_RGB_R,
    dust_voltage_to_pm25,
    pm25_to_dust_voltage,
)
from pi_node.hal.base import ActuatorState
from pi_node.hal.sim_adapter import SimAdapter
from pi_node.main import AeroPulseNode


# ---------------------------------------------------------------------------
# 1. Sharp GP2Y1010 Calibration & Conflict-Free Pin Map Tests (R1)
# ---------------------------------------------------------------------------
def test_dust_calibration_baseline_and_linear_scaling() -> None:
    """Verify clean-air baseline V0=0.6V maps to 0.0 and 0.005 V/(ug/m3) scales linearly."""
    assert dust_voltage_to_pm25(0.6) == 0.0
    assert dust_voltage_to_pm25(0.85) == 50.0
    assert dust_voltage_to_pm25(1.10) == 100.0
    assert dust_voltage_to_pm25(1.60) == 200.0
    # Custom baseline V0
    assert dust_voltage_to_pm25(0.95, v0=0.7) == 50.0


def test_dust_calibration_clamping_bounds() -> None:
    """Verify out-of-range voltages clamp strictly to [0.0, 500.0] ug/m3."""
    assert dust_voltage_to_pm25(0.0) == 0.0
    assert dust_voltage_to_pm25(0.45) == 0.0
    assert dust_voltage_to_pm25(3.10) == 500.0
    assert dust_voltage_to_pm25(4.80) == 500.0
    assert dust_voltage_to_pm25(float("nan")) == 0.0
    with pytest.raises(ValueError):
        dust_voltage_to_pm25(1.0, sensitivity=0.0)


def test_dust_calibration_roundtrip_inverse() -> None:
    """Verify pm25_to_dust_voltage is an accurate inverse clamped to [0.0, 3.6] V."""
    for target_pm25 in (0.0, 14.0, 35.0, 75.0, 120.5, 500.0):
        voltage = pm25_to_dust_voltage(target_pm25)
        assert 0.0 <= voltage <= 3.6
        assert dust_voltage_to_pm25(voltage) == pytest.approx(target_pm25, abs=0.2)

    assert pm25_to_dust_voltage(-500.0) == 0.0
    assert pm25_to_dust_voltage(1000.0) == 3.6


def test_hat_pin_map_is_conflict_free() -> None:
    """Ensure assigned BCM GPIO pins are unique and never collide with reserved buses."""
    assigned = [
        PIN_DUST_LED,
        PIN_DHT11,
        PIN_PIR,
        PIN_BUTTON,
        PIN_FAN_PWM,
        PIN_FAN_DIR,
        PIN_RELAY,
        PIN_BUZZER,
        PIN_RGB_R,
        PIN_RGB_G,
        PIN_RGB_B,
    ]
    assert len(assigned) == len(set(assigned))

    reserved_eeprom = {0, 1}
    reserved_i2c = {2, 3}
    reserved_spi = {7, 8, 9, 10, 11}
    reserved_uart = {14, 15}
    forbidden = reserved_eeprom | reserved_i2c | reserved_spi | reserved_uart

    assert set(assigned).isdisjoint(forbidden)


# ---------------------------------------------------------------------------
# 2. 3-Level AQI Rules Engine, Hysteresis, Eco Mode & Overrides Tests (R8)
# ---------------------------------------------------------------------------
def test_rules_good_to_moderate_to_poor_transitions() -> None:
    """Verify GOOD -> MODERATE -> POOR escalation and exact actuator mappings."""
    engine = AQIRulesEngine(config=RulesConfig())
    t0 = 1_000.0

    d_good = engine.evaluate(
        {"pm25": 14.0, "humidity": 45.0, "temp_c": 23.0, "occupied": True},
        now=t0,
    )
    assert d_good.aqi_state == "GOOD"
    assert d_good.fan_pct == 0
    assert d_good.relay is False
    assert d_good.led == "green"
    assert d_good.buzzer is False

    d_mod = engine.evaluate(
        {"pm25": 35.0, "humidity": 48.0, "temp_c": 24.0, "occupied": True},
        now=t0 + 2.0,
    )
    assert d_mod.aqi_state == "MODERATE"
    assert d_mod.fan_pct == 60
    assert d_mod.relay is True
    assert d_mod.led == "yellow"
    assert d_mod.buzzer is False
    assert any(a["aqi_state"] == "MODERATE" for a in d_mod.alerts)

    d_poor = engine.evaluate(
        {"pm25": 75.0, "humidity": 50.0, "temp_c": 25.0, "occupied": True},
        now=t0 + 4.0,
    )
    assert d_poor.aqi_state == "POOR"
    assert d_poor.fan_pct == 100
    assert d_poor.relay is True
    assert d_poor.led == "red"
    assert d_poor.buzzer is True
    assert any(a["severity"] == "critical" for a in d_poor.alerts)


def test_rules_hysteresis_hold_and_clean_drop() -> None:
    """Verify deadband hysteresis holds at 34/74 & 29/66 and drops cleanly at <=28 & <=65."""
    engine = AQIRulesEngine(config=RulesConfig())
    t0 = 2_000.0

    # Hold in GOOD at 34.0 (just below 35.0 entry)
    assert engine.evaluate(
        {"pm25": 34.0, "humidity": 45.0, "temp_c": 23.0, "occupied": True},
        now=t0,
    ).aqi_state == "GOOD"

    # Enter MODERATE at 35.0
    assert engine.evaluate(
        {"pm25": 35.0, "humidity": 45.0, "temp_c": 23.0, "occupied": True},
        now=t0 + 2.0,
    ).aqi_state == "MODERATE"

    # Hold MODERATE at 74.0 (below POOR entry 75.0) and at 29.0 (above GOOD exit 28.0)
    assert engine.evaluate(
        {"pm25": 74.0, "humidity": 45.0, "temp_c": 23.0, "occupied": True},
        now=t0 + 4.0,
    ).aqi_state == "MODERATE"
    assert engine.evaluate(
        {"pm25": 29.0, "humidity": 45.0, "temp_c": 23.0, "occupied": True},
        now=t0 + 6.0,
    ).aqi_state == "MODERATE"

    # Escalate to POOR at 75.0
    assert engine.evaluate(
        {"pm25": 75.0, "humidity": 45.0, "temp_c": 23.0, "occupied": True},
        now=t0 + 8.0,
    ).aqi_state == "POOR"

    # Hold POOR at 66.0 (above POOR exit 65.0)
    assert engine.evaluate(
        {"pm25": 66.0, "humidity": 45.0, "temp_c": 23.0, "occupied": True},
        now=t0 + 10.0,
    ).aqi_state == "POOR"

    # Step down to MODERATE at 65.0
    assert engine.evaluate(
        {"pm25": 65.0, "humidity": 45.0, "temp_c": 23.0, "occupied": True},
        now=t0 + 12.0,
    ).aqi_state == "MODERATE"

    # Hold MODERATE at 29.0, then drop cleanly to GOOD at 28.0
    assert engine.evaluate(
        {"pm25": 29.0, "humidity": 45.0, "temp_c": 23.0, "occupied": True},
        now=t0 + 14.0,
    ).aqi_state == "MODERATE"
    assert engine.evaluate(
        {"pm25": 28.0, "humidity": 45.0, "temp_c": 23.0, "occupied": True},
        now=t0 + 16.0,
    ).aqi_state == "GOOD"


def test_rules_humidity_and_temperature_escalation() -> None:
    """Verify humidity and temperature thresholds also trigger MODERATE and POOR."""
    engine = AQIRulesEngine(config=RulesConfig())
    t0 = 3_000.0

    d_hum_mod = engine.evaluate(
        {"pm25": 10.0, "humidity": 65.0, "temp_c": 23.0, "occupied": True},
        now=t0,
    )
    assert d_hum_mod.aqi_state == "MODERATE"

    d_temp_poor = engine.evaluate(
        {"pm25": 10.0, "humidity": 50.0, "temp_c": 32.0, "occupied": True},
        now=t0 + 2.0,
    )
    assert d_temp_poor.aqi_state == "POOR"


def test_rules_pir_occupancy_eco_mode() -> None:
    """Verify MODERATE drops from 60%+Relay to 35%+Relay OFF with Eco alert after >=60s empty."""
    engine = AQIRulesEngine(config=RulesConfig(occupancy_timeout_s=60))
    t0 = 4_000.0

    # Occupied in MODERATE -> Fan 60%, Relay ON
    d_occ = engine.evaluate(
        {"pm25": 50.0, "humidity": 50.0, "temp_c": 24.0, "occupied": True},
        now=t0,
    )
    assert d_occ.aqi_state == "MODERATE"
    assert d_occ.fan_pct == 60
    assert d_occ.relay is True
    assert d_occ.eco_active is False

    # Unoccupied for 30s (<60s) -> still 60%, Relay ON
    d_wait = engine.evaluate(
        {"pm25": 50.0, "humidity": 50.0, "temp_c": 24.0, "occupied": False},
        now=t0 + 30.0,
    )
    assert d_wait.fan_pct == 60
    assert d_wait.relay is True
    assert d_wait.eco_active is False

    # Unoccupied for 60s (>=60s) -> Eco Mode: Fan 35%, Relay OFF, Eco alert emitted
    d_eco = engine.evaluate(
        {"pm25": 50.0, "humidity": 50.0, "temp_c": 24.0, "occupied": False},
        now=t0 + 60.0,
    )
    assert d_eco.aqi_state == "MODERATE"
    assert d_eco.fan_pct == 35
    assert d_eco.relay is False
    assert d_eco.eco_active is True
    assert any("Eco" in a["title"] or "Eco" in a["message"] for a in d_eco.alerts)

    # Motion resumes -> immediately returns to 60%, Relay ON
    d_back = engine.evaluate(
        {"pm25": 50.0, "humidity": 50.0, "temp_c": 24.0, "occupied": True},
        now=t0 + 62.0,
    )
    assert d_back.fan_pct == 60
    assert d_back.relay is True
    assert d_back.eco_active is False


def test_rules_poor_unoccupied_keeps_full_ventilation_mutes_buzzer() -> None:
    """Verify POOR keeps 100% fan & relay ON even when unoccupied, while muting buzzer."""
    engine = AQIRulesEngine(config=RulesConfig(occupancy_timeout_s=60))
    t0 = 5_000.0
    engine.evaluate({"pm25": 12.0, "humidity": 45.0, "temp_c": 23.0, "occupied": True}, now=t0)

    d_poor_empty = engine.evaluate(
        {"pm25": 95.0, "humidity": 50.0, "temp_c": 25.0, "occupied": False},
        now=t0 + 90.0,
    )
    assert d_poor_empty.aqi_state == "POOR"
    assert d_poor_empty.fan_pct == 100
    assert d_poor_empty.relay is True
    assert d_poor_empty.led == "red"
    assert d_poor_empty.buzzer is False


def test_rules_manual_overrides_and_auto_expiry() -> None:
    """Verify force_on, force_off, silence_buzzer overrides and automatic expiry back to auto."""
    engine = AQIRulesEngine(config=RulesConfig(override_default_duration_s=120))
    t0 = 6_000.0

    # force_on overrides clean air to Fan 100%, Relay ON, Blue LED
    engine.set_override("force_on", duration_s=60, now=t0)
    d_on = engine.evaluate(
        {"pm25": 10.0, "humidity": 45.0, "temp_c": 23.0, "occupied": True},
        now=t0 + 5.0,
    )
    assert d_on.mode == "force_on"
    assert d_on.fan_pct == 100
    assert d_on.relay is True
    assert d_on.led == "blue"
    assert d_on.buzzer is False

    # force_off forces Fan 0%, Relay OFF, Blue LED even in POOR air
    engine.set_override("force_off", duration_s=60, now=t0 + 10.0)
    d_off = engine.evaluate(
        {"pm25": 95.0, "humidity": 50.0, "temp_c": 25.0, "occupied": True},
        now=t0 + 12.0,
    )
    assert d_off.mode == "force_off"
    assert d_off.fan_pct == 0
    assert d_off.relay is False
    assert d_off.led == "blue"
    assert d_off.buzzer is False

    # silence_buzzer keeps POOR ventilation active (100% + relay) while muting buzzer
    engine.set_override("silence_buzzer", duration_s=30, now=t0 + 20.0)
    d_sil = engine.evaluate(
        {"pm25": 95.0, "humidity": 50.0, "temp_c": 25.0, "occupied": True},
        now=t0 + 25.0,
    )
    assert d_sil.mode == "silence_buzzer"
    assert d_sil.aqi_state == "POOR"
    assert d_sil.fan_pct == 100
    assert d_sil.relay is True
    assert d_sil.led == "red"
    assert d_sil.buzzer is False

    # After 30s TTL expires, control returns automatically to auto with buzzer restored in POOR
    d_expired = engine.evaluate(
        {"pm25": 95.0, "humidity": 50.0, "temp_c": 25.0, "occupied": True},
        now=t0 + 55.0,
    )
    assert d_expired.mode == "auto"
    assert d_expired.buzzer is True
    assert engine.get_override_status(now=t0 + 55.0)["active"] is False


def test_rules_sensor_fault_alert_emitted_once() -> None:
    """Verify a reported sensor fault emits a warning alert without duplicate spam."""
    engine = AQIRulesEngine(config=RulesConfig())
    t0 = 7_000.0
    fault_frame = {
        "pm25": 15.0,
        "humidity": 46.0,
        "temp_c": 23.5,
        "occupied": True,
        "fault": "dht11_checksum",
    }
    d1 = engine.evaluate(fault_frame, now=t0)
    assert any("dht11_checksum" in a["message"] for a in d1.alerts)

    d2 = engine.evaluate(fault_frame, now=t0 + 2.0)
    assert not any("dht11_checksum" in a["message"] for a in d2.alerts)


# ---------------------------------------------------------------------------
# 3. SimAdapter Closed-Loop Physics & Energy Model Tests (R1, R2, R10)
# ---------------------------------------------------------------------------
def test_sim_adapter_soldering_spike_closed_loop_clearance() -> None:
    """Verify soldering_spike triggers POOR -> 100% fan+relay visibly clears PM2.5 below 35."""
    sim = SimAdapter(seed=42)
    engine = AQIRulesEngine(config=RulesConfig())
    t = 8_000.0

    sim.apply_sim_env({"preset": "soldering_spike"})
    first = sim.read_sensors()
    assert first.pm25 > 75.0

    saw_poor = False
    peak_pm25 = first.pm25
    latest_pm25 = first.pm25

    for step in range(25):
        reading = first if step == 0 else sim.read_sensors()
        decision = engine.evaluate(
            {
                "pm25": reading.pm25,
                "humidity": reading.humidity,
                "temp_c": reading.temp_c,
                "occupied": reading.occupied,
                "fault": reading.fault,
            },
            now=t + (step * 2.0),
        )
        if decision.aqi_state == "POOR":
            saw_poor = True
            assert decision.fan_pct == 100
            assert decision.relay is True
        sim.apply_actuators(
            ActuatorState(
                fan_pct=decision.fan_pct,
                relay=decision.relay,
                led=decision.led,
                buzzer=decision.buzzer,
                mode=decision.mode,
                aqi_state=decision.aqi_state,
            )
        )
        latest_pm25 = reading.pm25

    assert saw_poor is True
    assert latest_pm25 < 35.0
    assert latest_pm25 < peak_pm25 * 0.4


def test_sim_adapter_current_estimation_scales_with_actuators() -> None:
    """Verify R10 current draw model increases monotonically with fan, relay, and buzzer."""
    sim = SimAdapter(seed=7)

    sim.apply_actuators(ActuatorState(fan_pct=0, relay=False, led="green", buzzer=False))
    idle_ma = sim.estimate_current_ma()
    assert idle_ma == pytest.approx(540.0)

    sim.apply_actuators(ActuatorState(fan_pct=35, relay=False, led="yellow", buzzer=False))
    eco_ma = sim.estimate_current_ma()
    assert eco_ma == pytest.approx(617.0)

    sim.apply_actuators(ActuatorState(fan_pct=60, relay=True, led="yellow", buzzer=False))
    mod_ma = sim.estimate_current_ma()
    assert mod_ma == pytest.approx(742.0)

    sim.apply_actuators(ActuatorState(fan_pct=100, relay=True, led="red", buzzer=True))
    poor_ma = sim.estimate_current_ma()
    assert poor_ma == pytest.approx(855.0)

    assert idle_ma < eco_ma < mod_ma < poor_ma


def test_sim_adapter_presets_and_virtual_button() -> None:
    """Verify remaining presets (empty_eco, humid_crowded, sensor_fault, normal) and button."""
    sim = SimAdapter(seed=11)

    sim.apply_sim_env({"preset": "empty_eco"})
    r_eco = sim.read_sensors()
    assert r_eco.occupied is False
    assert 35.0 <= r_eco.pm25 < 75.0

    sim.apply_sim_env({"preset": "humid_crowded"})
    r_hum = sim.read_sensors()
    assert r_hum.occupied is True
    assert r_hum.humidity >= 65.0

    sim.apply_sim_env({"preset": "sensor_fault", "fault": None})
    r_fault = sim.read_sensors()
    assert r_fault.fault == "dht11_checksum"

    sim.apply_sim_env({"preset": "normal", "button_press": True})
    assert sim.poll_button_pressed() is True
    assert sim.poll_button_pressed() is False
    r_norm = sim.read_sensors()
    assert r_norm.fault is None
    assert r_norm.pm25 < 28.0


def test_pi_node_offline_failsafe_and_local_button_toggle() -> None:
    """Verify AeroPulseNode enters local failsafe >15s offline and toggles button override."""
    sim = SimAdapter(seed=99)
    node = AeroPulseNode(adapter=sim, device_id="pi-01", hw_mode="sim", failsafe_timeout_s=15.0)

    # Trigger soldering spike while disconnected > 15s
    sim.apply_sim_env({"preset": "soldering_spike"})
    t_offline = node._boot_mono + 20.0
    telemetry = node.run_once(now_mono=t_offline)

    assert telemetry["mode"] == "failsafe"
    assert telemetry["aqi_state"] == "POOR"
    assert telemetry["fan_pct"] == 100
    assert telemetry["relay"] is True
    assert telemetry["led"] == "red"

    # Simulate connected state and virtual D22 button press toggling force_on <-> auto
    node._connected = True
    node._disconnected_since = None
    node.actuator_state = ActuatorState(mode="auto", aqi_state="GOOD")
    sim.apply_sim_env({"preset": "normal", "button_press": True})
    t_btn1 = node.run_once(now_mono=t_offline + 2.0)
    assert t_btn1["mode"] == "force_on"
    assert t_btn1["fan_pct"] == 100
    assert t_btn1["led"] == "blue"

    sim.apply_sim_env({"button_press": True})
    t_btn2 = node.run_once(now_mono=t_offline + 4.0)
    assert t_btn2["mode"] == "auto"


# ---------------------------------------------------------------------------
# 4. SQLite Time-Series Database Tests (R6)
# ---------------------------------------------------------------------------
def test_database_telemetry_insert_and_chronological_history(tmp_path: Path) -> None:
    """Verify telemetry persistence returns chronological (oldest -> newest) history."""
    db = AeroPulseDB(str(tmp_path / "aeropulse.db"))
    try:
        samples = [
            ("2026-12-06T19:00:00.000Z", 14.0, "GOOD", 0, False),
            ("2026-12-06T19:00:02.000Z", 42.5, "MODERATE", 60, True),
            ("2026-12-06T19:00:04.000Z", 88.2, "POOR", 100, True),
        ]
        for ts, pm25, aqi, fan, relay in samples:
            row_id = db.insert_telemetry(
                {
                    "ts": ts,
                    "device_id": "pi-01",
                    "pm25": pm25,
                    "dust_v": pm25_to_dust_voltage(pm25),
                    "temp_c": 24.5,
                    "humidity": 52.0,
                    "occupied": True,
                    "fan_pct": fan,
                    "relay": relay,
                    "led": "red" if aqi == "POOR" else "green",
                    "buzzer": aqi == "POOR",
                    "mode": "auto",
                    "aqi_state": aqi,
                    "current_ma": 540.0 + fan * 2.2,
                    "uptime_s": 100,
                    "fault": None,
                }
            )
            assert row_id > 0

        history = db.get_history(limit=10)
        assert len(history) == 3
        assert [row["ts"] for row in history] == [s[0] for s in samples]
        assert history[2]["aqi_state"] == "POOR"
        assert history[2]["relay"] is True

        recent_two = db.get_history(limit=2)
        assert [row["pm25"] for row in recent_two] == [42.5, 88.2]
    finally:
        db.close()


def test_database_latency_alerts_stats_and_csv_export(tmp_path: Path) -> None:
    """Verify actuator latency updates, alerts ordering, stats, and valid CSV export."""
    db = AeroPulseDB(str(tmp_path / "aeropulse_eval.db"))
    try:
        db.insert_telemetry(
            {
                "ts": "2026-12-06T19:10:00.000Z",
                "device_id": "pi-01",
                "pm25": 48.0,
                "dust_v": 0.84,
                "temp_c": 25.1,
                "humidity": 55.0,
                "occupied": True,
                "fan_pct": 60,
                "relay": True,
                "led": "yellow",
                "buzzer": False,
                "mode": "auto",
                "aqi_state": "MODERATE",
                "current_ma": 742.0,
                "uptime_s": 300,
                "fault": None,
            }
        )

        db.insert_actuator_event(
            {
                "ts": "2026-12-06T19:10:00.100Z",
                "cmd_id": "cmd-001",
                "source": "rules",
                "aqi_state": "MODERATE",
                "fan_pct": 60,
                "relay": True,
                "led": "yellow",
                "buzzer": False,
                "mode": "auto",
            }
        )
        db.insert_actuator_event(
            {
                "ts": "2026-12-06T19:10:02.100Z",
                "cmd_id": "cmd-002",
                "source": "rules",
                "aqi_state": "POOR",
                "fan_pct": 100,
                "relay": True,
                "led": "red",
                "buzzer": True,
                "mode": "auto",
            }
        )
        assert db.update_event_latency("cmd-001", 20.0) is True
        assert db.update_event_latency("cmd-002", 40.0) is True
        assert db.update_event_latency("cmd-nonexistent", 15.0) is False

        stats = db.get_stats()
        assert stats["msg_count"] == 1
        assert stats["avg_latency_ms"] == pytest.approx(30.0)

        db.insert_alert(
            severity="warning",
            title="Moderate AQI",
            message="PM2.5 exceeded 35 ug/m3",
            aqi_state="MODERATE",
            ts="2026-12-06T19:10:00.000Z",
        )
        db.insert_alert(
            severity="critical",
            title="Poor AQI",
            message="PM2.5 exceeded 75 ug/m3",
            aqi_state="POOR",
            ts="2026-12-06T19:10:02.000Z",
        )
        alerts = db.get_alerts(limit=10)
        assert len(alerts) == 2
        assert alerts[0]["title"] == "Poor AQI"
        assert alerts[1]["title"] == "Moderate AQI"

        csv_text = db.export_csv()
        reader = csv.DictReader(io.StringIO(csv_text))
        assert tuple(reader.fieldnames or ()) == CSV_COLUMNS
        rows = list(reader)
        assert len(rows) == 1
        assert rows[0]["aqi_state"] == "MODERATE"
        assert rows[0]["relay"] == "true"
        assert rows[0]["buzzer"] == "false"
        assert float(rows[0]["pm25"]) == pytest.approx(48.0)
    finally:
        db.close()
