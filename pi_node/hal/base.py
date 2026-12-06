"""Abstract Hardware Abstraction Layer (HAL) contract for AeroPulse pi_node.

All sensor reads and actuator writes in `pi_node/main.py` flow through
`BaseHardwareAdapter` so `SimAdapter` (`HARDWARE_MODE=sim`) and `RPiAdapter`
(`HARDWARE_MODE=rpi`) remain strictly interchangeable.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass


@dataclass(slots=True)
class SensorReading:
    """Calibrated perception reading from one 2.0-second sensing cycle."""

    pm25: float
    dust_v: float
    temp_c: float
    humidity: float
    occupied: bool
    fault: str | None = None


@dataclass(slots=True)
class ActuatorState:
    """Target or applied actuator state for all 4 HAT output modules."""

    fan_pct: int = 0
    relay: bool = False
    led: str = "green"
    buzzer: bool = False
    mode: str = "auto"
    aqi_state: str = "GOOD"


class BaseHardwareAdapter(ABC):
    """Swappable hardware interface for simulated and physical Raspberry Pi HATs."""

    @abstractmethod
    def read_sensors(self) -> SensorReading:
        """Read all sensors and return calibrated physical units."""

    @abstractmethod
    def apply_actuators(self, state: ActuatorState) -> None:
        """Drive DC fan PWM, 5V relay, RGB LED, and buzzer to match `state`."""

    @abstractmethod
    def poll_button_pressed(self) -> bool:
        """Return True once if the local/virtual push button (D22) was pressed."""

    @abstractmethod
    def estimate_current_ma(self) -> float:
        """Estimate active node current draw in milliamperes (mA) for R10."""

    @abstractmethod
    def cleanup(self) -> None:
        """Safely de-energize actuators and release hardware resources."""
