"""Configuration, verified HAT pin map, and Sharp GP2Y1010 calibration for AeroPulse.

All BCM GPIO assignments below are conflict-free on the Hanback Electronics
`IoT Smart Server Plus` HAT — avoiding reserved SPI (D07-D11), I2C (D02-D03),
UART (D14-D15), and HAT ID EEPROM (D00-D01) pins.

Safety note: Raspberry Pi GPIO signal pins are strictly 3.3V logic and are NOT
5V tolerant. Always verify sensor signal voltage levels before wiring directly.
"""

from __future__ import annotations

import math
import os

# ---------------------------------------------------------------------------
# Verified Conflict-Free IoT Smart Server Plus HAT Pin Constants (BCM)
# ---------------------------------------------------------------------------
PIN_DUST_ADC_CH: int = 0   # A0 on HAT 8-channel ADC (SPI MCP3208 / I2C ADS7828)
PIN_DUST_LED: int = 17     # D17: Sharp GP2Y1010 280 us IR LED excitation pulse
PIN_DHT11: int = 4         # D04: DHT11 single-wire temp & humidity (3V3)
PIN_PIR: int = 27          # D27: PIR motion sensor occupancy input (3.3V signal)
PIN_BUTTON: int = 22       # D22: Local push button SWITCH (pull-up, 3V3)
PIN_FAN_PWM: int = 18      # D18: DC motor ventilation fan HW PWM speed (DC_A)
PIN_FAN_DIR: int = 23      # D23: DC motor ventilation fan direction (DC_B)
PIN_RELAY: int = 24        # D24: 5V Relay (SRD-05VDC-SL-C) dry-contact control
PIN_BUZZER: int = 12       # D12: Buzzer PWM audible alarm (3V3)
PIN_RGB_R: int = 5         # D05: RGB LED Red channel
PIN_RGB_G: int = 6         # D06: RGB LED Green channel
PIN_RGB_B: int = 13        # D13: RGB LED Blue channel

# ---------------------------------------------------------------------------
# Sharp GP2Y1010 Optical Dust Calibration & Hardware Polarity
# ---------------------------------------------------------------------------
DUST_V0: float = float(os.getenv("DUST_V0", "0.6"))
DUST_SENSITIVITY: float = 0.005  # Volts per (ug/m3) -> 0.5 V per 100 ug/m3
RELAY_ACTIVE_HIGH: bool = os.getenv("RELAY_ACTIVE_HIGH", "true").lower() == "true"
DUST_LED_ACTIVE_HIGH: bool = os.getenv("DUST_LED_ACTIVE_HIGH", "true").lower() == "true"
RPI_ADC_BUS: str = os.getenv("RPI_ADC_BUS", "auto").lower()
ADC_VREF: float = float(os.getenv("ADC_VREF", "3.3"))

# ---------------------------------------------------------------------------
# Device, MQTT over TLS & Firmware Timing Settings
# ---------------------------------------------------------------------------
DEVICE_ID: str = os.getenv("DEVICE_ID", "pi-01")
HARDWARE_MODE: str = os.getenv("HARDWARE_MODE", "sim").lower()

MQTT_HOST: str = os.getenv("MQTT_HOST", "mosquitto")
MQTT_PORT: int = int(os.getenv("MQTT_PORT", "8883"))
MQTT_CA_CERT: str = os.getenv("MQTT_CA_CERT", "/certs/ca.crt")
MQTT_PI_USER: str = os.getenv("MQTT_PI_USER", "pi_node")
MQTT_PI_PASS: str = os.getenv("MQTT_PI_PASS", "")

SAMPLE_INTERVAL_S: float = float(os.getenv("SAMPLE_INTERVAL_S", "2.0"))
OFFLINE_FAILSAFE_TIMEOUT_S: float = float(os.getenv("OFFLINE_FAILSAFE_TIMEOUT_S", "15.0"))

# ---------------------------------------------------------------------------
# Local Offline Failsafe AQI Thresholds (aligned with .env.example & FR-04/FR-07)
# ---------------------------------------------------------------------------
PM25_MODERATE_ON: float = float(os.getenv("PM25_MODERATE_ON", "35.0"))
PM25_MODERATE_OFF: float = float(os.getenv("PM25_MODERATE_OFF", "28.0"))
PM25_POOR_ON: float = float(os.getenv("PM25_POOR_ON", "75.0"))
PM25_POOR_OFF: float = float(os.getenv("PM25_POOR_OFF", "65.0"))

HUMIDITY_MODERATE_ON: float = float(os.getenv("HUMIDITY_MODERATE_ON", "65.0"))
HUMIDITY_MODERATE_OFF: float = float(os.getenv("HUMIDITY_MODERATE_OFF", "58.0"))
HUMIDITY_POOR_ON: float = float(os.getenv("HUMIDITY_POOR_ON", "75.0"))
HUMIDITY_POOR_OFF: float = float(os.getenv("HUMIDITY_POOR_OFF", "68.0"))

TEMP_MODERATE_ON: float = float(os.getenv("TEMP_MODERATE_ON", "28.0"))
TEMP_MODERATE_OFF: float = float(os.getenv("TEMP_MODERATE_OFF", "26.0"))
TEMP_POOR_ON: float = float(os.getenv("TEMP_POOR_ON", "32.0"))
TEMP_POOR_OFF: float = float(os.getenv("TEMP_POOR_OFF", "30.0"))

OCCUPANCY_TIMEOUT_S: float = float(os.getenv("OCCUPANCY_TIMEOUT_S", "60"))
OVERRIDE_DEFAULT_DURATION_S: float = float(os.getenv("OVERRIDE_DEFAULT_DURATION_S", "120"))


# ---------------------------------------------------------------------------
# Frozen MQTT Topic Helpers (DEVICE_ID=pi-01)
# ---------------------------------------------------------------------------
def topic_telemetry(device_id: str = DEVICE_ID) -> str:
    """Return the frozen uplink telemetry topic."""
    return f"lab/airquality/{device_id}/telemetry"


def topic_status(device_id: str = DEVICE_ID) -> str:
    """Return the frozen retained status / LWT topic."""
    return f"lab/airquality/{device_id}/status"


def topic_cmd(device_id: str = DEVICE_ID) -> str:
    """Return the frozen downlink actuator command topic."""
    return f"lab/airquality/{device_id}/cmd"


def topic_ack(device_id: str = DEVICE_ID) -> str:
    """Return the frozen uplink command acknowledgment topic."""
    return f"lab/airquality/{device_id}/ack"


def topic_sim_env(device_id: str = DEVICE_ID) -> str:
    """Return the frozen simulator environment control topic."""
    return f"lab/airquality/{device_id}/sim/env"


# ---------------------------------------------------------------------------
# Sharp GP2Y1010 Physical Unit Calibration (CSE 464 R1 / FR-01)
# ---------------------------------------------------------------------------
def dust_voltage_to_pm25(
    voltage: float,
    v0: float = DUST_V0,
    sensitivity: float = DUST_SENSITIVITY,
) -> float:
    """Convert Sharp GP2Y1010 ADC voltage (V) into calibrated PM2.5 (ug/m3).

    Formula: PM2.5 = clamp((V_out - V0) / sensitivity, 0.0, 500.0)
    Returns a float strictly clamped to [0.0, 500.0] and rounded to 2 decimals.
    """
    if sensitivity <= 0:
        raise ValueError("sensitivity must be strictly positive")
    if not math.isfinite(voltage):
        return 0.0
    raw_pm25 = (voltage - v0) / sensitivity
    clamped = max(0.0, min(500.0, raw_pm25))
    return round(clamped, 2)


def pm25_to_dust_voltage(
    pm25: float,
    v0: float = DUST_V0,
    sensitivity: float = DUST_SENSITIVITY,
) -> float:
    """Inverse helper converting PM2.5 (ug/m3) to Sharp GP2Y1010 voltage (V).

    Clamped strictly to [0.0, 3.6] V and rounded to 3 decimals.
    """
    if sensitivity <= 0:
        raise ValueError("sensitivity must be strictly positive")
    if not math.isfinite(pm25):
        return round(max(0.0, min(3.6, v0)), 3)
    voltage = v0 + (pm25 * sensitivity)
    clamped = max(0.0, min(3.6, voltage))
    return round(clamped, 3)
