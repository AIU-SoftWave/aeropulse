"""Closed-loop room physics Hardware Adapter for `HARDWARE_MODE=sim`.

Simulates a university electronics & soldering lab with realistic PM2.5
injection and fan/relay ventilation decay, temperature/humidity dynamics,
virtual PIR occupancy, clickable D22 push button, sensor fault injection, and
per-component current draw estimation (R10).

Every reading converts room PM2.5 -> Sharp GP2Y1010 voltage -> calibrated PM2.5
using `pi_node.config.dust_voltage_to_pm25` so simulation exercises the exact
same R1 calibration pipeline as physical hardware.
"""

from __future__ import annotations

import random
import threading
from typing import Any

from pi_node.config import dust_voltage_to_pm25, pm25_to_dust_voltage
from pi_node.hal.base import ActuatorState, BaseHardwareAdapter, SensorReading


class SimAdapter(BaseHardwareAdapter):
    """Realistic closed-loop room physics simulator for the Hanback kit."""

    def __init__(self, seed: int | None = None) -> None:
        self._lock = threading.Lock()
        self._rng = random.Random(seed)

        # Normal electronics lab baseline state
        self.pm25_ambient: float = 12.0
        self.pm25: float = 14.0
        self.pm25_injection: float = 0.0
        self._injection_decay: float = 0.0

        self.temp_c: float = 23.5
        self.temp_target: float = 23.5
        self.humidity: float = 46.0
        self.humidity_target: float = 46.0

        self.occupied: bool = True
        self.fault: str | None = None

        self._actuator_state: ActuatorState = ActuatorState()
        self._button_pressed: bool = False

    def step_physics(self, dt_s: float = 2.0) -> None:
        """Advance closed-loop room air-quality physics by `dt_s` seconds."""
        with self._lock:
            self._step_physics_locked(dt_s)

    def _step_physics_locked(self, dt_s: float = 2.0) -> None:
        ticks = max(0.1, dt_s / 2.0)
        fan_frac = max(0.0, min(1.0, self._actuator_state.fan_pct / 100.0))
        relay_on = self._actuator_state.relay

        # Particulate matter dynamics:
        # - Passive room settling: 5% of excess per 2s tick
        # - Fan ventilation: up to 13% of excess per 2s tick at 100% fan
        # - Relay bonus exhaust: +4% of excess per 2s tick (~22% total at 100%+relay)
        passive_rate = 0.05
        fan_clearance = fan_frac * 0.13
        relay_bonus = 0.04 if relay_on else 0.0
        clearance_rate = min(0.85, (passive_rate + fan_clearance + relay_bonus) * ticks)

        excess = max(0.0, self.pm25 - self.pm25_ambient)
        cleared = excess * clearance_rate
        added = self.pm25_injection * ticks
        self.pm25 = max(0.0, min(500.0, self.pm25 + added - cleared))

        if self._injection_decay > 0.0 and self.pm25_injection > 0.0:
            self.pm25_injection = max(0.0, self.pm25_injection - (self._injection_decay * ticks))

        # Thermal & humidity dynamics with mild ventilation cooling/dehumidification
        vent_factor = fan_frac + (0.25 if relay_on else 0.0)
        effective_temp_target = self.temp_target - (vent_factor * 1.8)
        effective_hum_target = self.humidity_target - (vent_factor * 6.5)

        approach = min(0.6, 0.22 * ticks)
        self.temp_c += (effective_temp_target - self.temp_c) * approach
        self.humidity += (effective_hum_target - self.humidity) * approach

        self.temp_c = max(10.0, min(50.0, self.temp_c))
        self.humidity = max(15.0, min(99.0, self.humidity))

    def read_sensors(self) -> SensorReading:
        """Advance physics one tick and return calibrated sensor readings."""
        with self._lock:
            self._step_physics_locked(dt_s=2.0)

            ideal_v = pm25_to_dust_voltage(self.pm25)
            noisy_v = max(0.0, min(3.6, ideal_v + self._rng.uniform(-0.008, 0.008)))
            dust_v = round(noisy_v, 3)

            # Exercise the exact same R1 calibration formula as physical hardware
            calibrated_pm25 = dust_voltage_to_pm25(dust_v)

            temp_noise = self._rng.uniform(-0.1, 0.1)
            hum_noise = self._rng.uniform(-0.3, 0.3)

            return SensorReading(
                pm25=calibrated_pm25,
                dust_v=dust_v,
                temp_c=round(max(10.0, min(50.0, self.temp_c + temp_noise)), 1),
                humidity=round(max(10.0, min(99.0, self.humidity + hum_noise)), 1),
                occupied=self.occupied,
                fault=self.fault,
            )

    def apply_actuators(self, state: ActuatorState) -> None:
        """Update simulated actuator outputs."""
        with self._lock:
            self._actuator_state = ActuatorState(
                fan_pct=max(0, min(100, int(state.fan_pct))),
                relay=bool(state.relay),
                led=str(state.led),
                buzzer=bool(state.buzzer),
                mode=str(state.mode),
                aqi_state=str(state.aqi_state),
            )

    def poll_button_pressed(self) -> bool:
        """Consume and return queued virtual D22 button press."""
        with self._lock:
            pressed = self._button_pressed
            self._button_pressed = False
            return pressed

    def apply_sim_env(self, env: dict[str, Any]) -> None:
        """Apply preset scenarios, slider overrides, faults, or virtual button presses."""
        if not isinstance(env, dict):
            return

        with self._lock:
            preset = env.get("preset")
            if isinstance(preset, str):
                self._apply_preset_locked(preset)

            pm25_inj = env.get("pm25_injection")
            if pm25_inj is not None:
                self.pm25_injection = max(0.0, float(pm25_inj))
                self._injection_decay = 0.0
                if self.pm25_injection > 15.0:
                    snappy_pm25 = min(500.0, self.pm25_ambient + (self.pm25_injection * 3.0))
                    self.pm25 = max(self.pm25, snappy_pm25)

            hum_target = env.get("humidity_target")
            if hum_target is not None:
                self.humidity_target = max(15.0, min(99.0, float(hum_target)))

            temp_target = env.get("temp_target")
            if temp_target is not None:
                self.temp_target = max(10.0, min(50.0, float(temp_target)))

            occupied = env.get("occupied")
            if occupied is not None:
                self.occupied = bool(occupied)

            if "fault" in env:
                incoming_fault = env["fault"]
                if incoming_fault is not None:
                    self.fault = str(incoming_fault)
                elif preset != "sensor_fault":
                    self.fault = None

            if env.get("button_press"):
                self._button_pressed = True

    def _apply_preset_locked(self, preset: str) -> None:
        key = preset.strip().lower()
        if key == "normal":
            self.pm25 = 14.0
            self.pm25_injection = 0.0
            self._injection_decay = 0.0
            self.temp_c = 23.5
            self.temp_target = 23.5
            self.humidity = 46.0
            self.humidity_target = 46.0
            self.occupied = True
            self.fault = None
        elif key == "soldering_spike":
            self.pm25 = 112.0
            self.pm25_injection = 8.0
            self._injection_decay = 1.5
            self.temp_target = 26.0
            self.humidity_target = 52.0
            self.occupied = True
            self.fault = None
        elif key == "humid_crowded":
            self.pm25 = 48.0
            self.pm25_injection = 2.0
            self._injection_decay = 0.0
            self.temp_c = 29.5
            self.temp_target = 30.5
            self.humidity = 75.5
            self.humidity_target = 78.0
            self.occupied = True
            self.fault = None
        elif key == "empty_eco":
            self.pm25 = 52.0
            self.pm25_injection = 5.5
            self._injection_decay = 0.0
            self.temp_c = 26.5
            self.temp_target = 26.5
            self.humidity = 60.0
            self.humidity_target = 60.0
            self.occupied = False
            self.fault = None
        elif key == "sensor_fault":
            self.fault = "dht11_checksum"

    def estimate_current_ma(self) -> float:
        """Estimate active Raspberry Pi + HAT + actuator current draw in mA."""
        with self._lock:
            base_rpi_ma = 480.0
            hat_sensors_ma = 45.0
            fan_ma = (self._actuator_state.fan_pct / 100.0) * 220.0
            relay_ma = 70.0 if self._actuator_state.relay else 0.0
            buzzer_ma = 25.0 if self._actuator_state.buzzer else 0.0
            rgb_ma = 15.0
            return round(
                base_rpi_ma + hat_sensors_ma + fan_ma + relay_ma + buzzer_ma + rgb_ma,
                1,
            )

    def cleanup(self) -> None:
        """Reset simulated actuators cleanly to safe idle state."""
        with self._lock:
            self._actuator_state = ActuatorState()
            self._button_pressed = False
