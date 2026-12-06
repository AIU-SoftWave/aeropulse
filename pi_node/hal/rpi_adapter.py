"""Physical Raspberry Pi + Hanback `IoT Smart Server Plus` HAT adapter (`HARDWARE_MODE=rpi`).

All hardware-specific libraries (`gpiozero`, `spidev`, `smbus2`, `adafruit_dht`,
`board`) are imported lazily inside `__init__` so importing this module on a
developer laptop or Docker simulation container never raises ImportError.

MANDATORY ELECTRICAL SAFETY REMINDER:
- Raspberry Pi BCM GPIO pins (D00-D27) are strictly 3.3V logic and NOT 5V
  tolerant. Never feed 5V signals directly into GPIO inputs without HAT
  conditioning/voltage dividers.
- Never wire 220V AC mains to the kit 5V relay (SRD-05VDC-SL-C); use dry-contact
  or low-voltage DC loads only.
- Power off (SW1 OFF + barrel supply unplugged) before changing any jumper wire.
"""

from __future__ import annotations

import logging
import threading
import time
from typing import Any

from pi_node.config import (
    ADC_VREF,
    DUST_LED_ACTIVE_HIGH,
    PIN_BUTTON,
    PIN_BUZZER,
    PIN_DHT11,
    PIN_DUST_ADC_CH,
    PIN_DUST_LED,
    PIN_FAN_DIR,
    PIN_FAN_PWM,
    PIN_PIR,
    PIN_RELAY,
    PIN_RGB_B,
    PIN_RGB_G,
    PIN_RGB_R,
    RELAY_ACTIVE_HIGH,
    RPI_ADC_BUS,
    dust_voltage_to_pm25,
)
from pi_node.hal.base import ActuatorState, BaseHardwareAdapter, SensorReading

logger = logging.getLogger(__name__)

# Sharp GP2Y1010 datasheet timing (10 ms total cycle)
_GP2Y_SAMPLING_US: float = 0.000280  # 280 us IR LED settle before ADC sample
_GP2Y_DELTA_US: float = 0.000040     # 40 us hold after ADC sample (320 us ON)
_GP2Y_SLEEP_US: float = 0.009680     # 9.68 ms OFF recovery time

# ADS7828 single-ended channel command bytes (SD=1, PD=01 internal ref off)
_ADS7828_CH_CMDS: tuple[int, ...] = (0x84, 0xC4, 0x94, 0xD4, 0xA4, 0xE4, 0xB4, 0xF4)
_ADS7828_I2C_ADDR: int = 0x48


class RPiAdapter(BaseHardwareAdapter):
    """Production physical driver for the Hanback IoT Smart Server Plus HAT."""

    def __init__(self, adc_bus: str = RPI_ADC_BUS, vref: float = ADC_VREF) -> None:
        # Lazy hardware imports keep non-Pi imports clean
        import adafruit_dht
        import board
        from gpiozero import Button, DigitalInputDevice, DigitalOutputDevice, PWMOutputDevice

        self._lock = threading.Lock()
        self._vref: float = vref
        self._adc_mode: str = "none"
        self._spi: Any = None
        self._i2c: Any = None
        self._actuator_state: ActuatorState = ActuatorState()
        self._button_pressed: bool = False

        # Last-known-good sensor values for fault tolerance (FR-03)
        self._last_dust_v: float = 0.6
        self._last_pm25: float = 0.0
        self._last_temp_c: float = 24.0
        self._last_humidity: float = 50.0

        # 1. Initialize HAT 8-channel ADC (SPI MCP3208 vs I2C ADS7828)
        self._init_adc(adc_bus)

        # 2. Sensors & Local Input (conflict-free pins from pi_node/config.py)
        self._dust_led = DigitalOutputDevice(
            PIN_DUST_LED,
            active_high=DUST_LED_ACTIVE_HIGH,
            initial_value=False,
        )
        dht_pin = getattr(board, f"D{PIN_DHT11}")
        self._dht = adafruit_dht.DHT11(dht_pin, use_pulseio=False)
        self._pir = DigitalInputDevice(PIN_PIR, pull_up=False)
        self._button = Button(PIN_BUTTON, pull_up=True, bounce_time=0.05)
        self._button.when_pressed = self._on_button_pressed

        # 3. Actuators (Fan HW PWM + DIR, 5V Relay, RGB LED, Buzzer PWM)
        self._fan_pwm = PWMOutputDevice(PIN_FAN_PWM, frequency=1000, initial_value=0.0)
        self._fan_dir = DigitalOutputDevice(PIN_FAN_DIR, initial_value=False)
        self._relay = DigitalOutputDevice(
            PIN_RELAY,
            active_high=RELAY_ACTIVE_HIGH,
            initial_value=False,
        )
        self._buzzer = PWMOutputDevice(PIN_BUZZER, frequency=2000, initial_value=0.0)
        self._rgb_r = DigitalOutputDevice(PIN_RGB_R, initial_value=False)
        self._rgb_g = DigitalOutputDevice(PIN_RGB_G, initial_value=True)
        self._rgb_b = DigitalOutputDevice(PIN_RGB_B, initial_value=False)

        logger.info("RPiAdapter initialized (ADC bus=%s, vref=%.2fV)", self._adc_mode, self._vref)

    def _init_adc(self, requested_bus: str) -> None:
        bus = requested_bus.strip().lower()
        if bus in ("auto", "spi"):
            if self._try_open_spi():
                return
            if bus == "spi":
                raise RuntimeError("Requested SPI ADC (/dev/spidev0.0) could not be opened")

        if bus in ("auto", "i2c"):
            if self._try_open_i2c():
                return
            if bus == "i2c":
                raise RuntimeError("Requested I2C ADC (ADS7828 @ 0x48) could not be opened")

        raise RuntimeError(
            f"Unable to initialize HAT ADC bus (requested={requested_bus!r}); "
            "verify SPI/I2C is enabled via raspi-config"
        )

    def _try_open_spi(self) -> bool:
        try:
            import spidev

            spi = spidev.SpiDev()
            spi.open(0, 0)
            spi.max_speed_hz = 1_000_000
            self._spi = spi
            self._adc_mode = "spi"
            return True
        except Exception as exc:  # noqa: BLE001
            logger.debug("SPI ADC probe skipped/failed: %s", exc)
            return False

    def _try_open_i2c(self) -> bool:
        try:
            from smbus2 import SMBus

            i2c = SMBus(1)
            # Probe ADS7828 at 0x48 on channel 0
            i2c.read_i2c_block_data(_ADS7828_I2C_ADDR, _ADS7828_CH_CMDS[0], 2)
            self._i2c = i2c
            self._adc_mode = "i2c"
            return True
        except Exception as exc:  # noqa: BLE001
            logger.debug("I2C ADC probe skipped/failed: %s", exc)
            return False

    def _read_adc_voltage(self, channel: int) -> float:
        if not 0 <= channel <= 7:
            raise ValueError(f"ADC channel must be 0..7, got {channel}")

        if self._adc_mode == "spi" and self._spi is not None:
            # MCP3208 12-bit single-ended transfer
            cmd1 = 0x06 | ((channel & 0x04) >> 2)
            cmd2 = (channel & 0x03) << 6
            resp = self._spi.xfer2([cmd1, cmd2, 0x00])
            raw = ((resp[1] & 0x0F) << 8) | resp[2]
            return (raw / 4095.0) * self._vref

        if self._adc_mode == "i2c" and self._i2c is not None:
            data = self._i2c.read_i2c_block_data(
                _ADS7828_I2C_ADDR,
                _ADS7828_CH_CMDS[channel],
                2,
            )
            raw = ((data[0] & 0x0F) << 8) | data[1]
            return (raw / 4095.0) * self._vref

        raise RuntimeError("HAT ADC is not initialized")

    def _sample_dust_sensor(self, samples: int = 3) -> tuple[float, float, str | None]:
        voltages: list[float] = []
        try:
            for _ in range(samples):
                self._dust_led.on()
                time.sleep(_GP2Y_SAMPLING_US)
                voltage = self._read_adc_voltage(PIN_DUST_ADC_CH)
                time.sleep(_GP2Y_DELTA_US)
                self._dust_led.off()
                time.sleep(_GP2Y_SLEEP_US)
                voltages.append(voltage)
        except Exception as exc:  # noqa: BLE001
            self._dust_led.off()
            logger.warning("GP2Y1010 ADC read error: %s", exc)
            return self._last_pm25, self._last_dust_v, "adc_read_error"

        avg_v = round(sum(voltages) / len(voltages), 3)
        if avg_v <= 0.02 or avg_v >= 4.95:
            logger.warning("GP2Y1010 voltage out of plausible range: %.3f V", avg_v)
            return self._last_pm25, self._last_dust_v, "adc_out_of_range"

        pm25 = dust_voltage_to_pm25(avg_v)
        self._last_dust_v = avg_v
        self._last_pm25 = pm25
        return pm25, avg_v, None

    def _read_dht11(self) -> tuple[float, float, str | None]:
        try:
            temp = self._dht.temperature
            hum = self._dht.humidity
            if temp is None or hum is None:
                return self._last_temp_c, self._last_humidity, "dht11_empty"
            temp_f = round(float(temp), 1)
            hum_f = round(float(hum), 1)
            if not (-10.0 <= temp_f <= 60.0 and 0.0 <= hum_f <= 100.0):
                return self._last_temp_c, self._last_humidity, "dht11_out_of_range"
            self._last_temp_c = temp_f
            self._last_humidity = hum_f
            return temp_f, hum_f, None
        except RuntimeError as exc:
            logger.debug("Transient DHT11 read error: %s", exc)
            return self._last_temp_c, self._last_humidity, "dht11_checksum"
        except Exception as exc:  # noqa: BLE001
            logger.warning("Unexpected DHT11 error: %s", exc)
            return self._last_temp_c, self._last_humidity, "dht11_error"

    def _on_button_pressed(self) -> None:
        with self._lock:
            self._button_pressed = True

    def read_sensors(self) -> SensorReading:
        """Read GP2Y1010 dust sensor, DHT11, and PIR with fault tolerance."""
        with self._lock:
            pm25, dust_v, dust_fault = self._sample_dust_sensor()
            temp_c, humidity, dht_fault = self._read_dht11()
            occupied = bool(self._pir.value)
            fault = dust_fault or dht_fault
            return SensorReading(
                pm25=pm25,
                dust_v=dust_v,
                temp_c=temp_c,
                humidity=humidity,
                occupied=occupied,
                fault=fault,
            )

    def apply_actuators(self, state: ActuatorState) -> None:
        """Apply fan PWM, 5V relay, RGB LED traffic light, and buzzer outputs."""
        with self._lock:
            fan_pct = max(0, min(100, int(state.fan_pct)))
            self._fan_dir.off()
            self._fan_pwm.value = fan_pct / 100.0

            if state.relay:
                self._relay.on()
            else:
                self._relay.off()

            color = state.led.strip().lower()
            self._rgb_r.value = color in ("red", "yellow")
            self._rgb_g.value = color in ("green", "yellow")
            self._rgb_b.value = color == "blue"

            if state.buzzer:
                self._buzzer.blink(on_time=0.25, off_time=0.25, n=None, background=True)
            else:
                self._buzzer.off()

            self._actuator_state = ActuatorState(
                fan_pct=fan_pct,
                relay=bool(state.relay),
                led=color,
                buzzer=bool(state.buzzer),
                mode=str(state.mode),
                aqi_state=str(state.aqi_state),
            )

    def poll_button_pressed(self) -> bool:
        """Return True once per debounced physical push button press on D22."""
        with self._lock:
            pressed = self._button_pressed
            self._button_pressed = False
            return pressed

    def estimate_current_ma(self) -> float:
        """Estimate active Raspberry Pi + HAT current draw in mA."""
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
        """Safely power down all actuators and close GPIO/DHT/ADC handles."""
        with self._lock:
            for dev in (
                self._fan_pwm,
                self._fan_dir,
                self._relay,
                self._buzzer,
                self._rgb_r,
                self._rgb_g,
                self._rgb_b,
                self._dust_led,
            ):
                try:
                    dev.off()
                    dev.close()
                except Exception:  # noqa: BLE001
                    pass

            for dev in (self._pir, self._button):
                try:
                    dev.close()
                except Exception:  # noqa: BLE001
                    pass

            try:
                self._dht.exit()
            except Exception:  # noqa: BLE001
                pass

            if self._spi is not None:
                try:
                    self._spi.close()
                except Exception:  # noqa: BLE001
                    pass
            if self._i2c is not None:
                try:
                    self._i2c.close()
                except Exception:  # noqa: BLE001
                    pass
