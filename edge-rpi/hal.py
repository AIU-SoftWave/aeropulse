import random, time
from contextlib import suppress

PIN_DHT11, PIN_DUST_LED, ADC_CH_DUST, I2C_LCD_ADDR = 4, 17, 0, 0x27
PIN_RELAY, PIN_BUZZER, PIN_LED_R, PIN_LED_G, PIN_LED_B = 24, 12, 5, 6, 13

def dust_voltage_to_ugm3(voltage: float) -> float:
    """Convert Sharp GP2Y1010AU0F analog voltage to calibrated ug/m3."""
    return round(max(0.0, (0.17 * voltage - 0.1) * 1000.0), 1)

def _setup_gpio(pins: tuple[int, ...], high: bool = False):
    import RPi.GPIO as GPIO
    GPIO.setwarnings(False)
    GPIO.setmode(GPIO.BCM)
    for pin in pins:
        GPIO.setup(pin, GPIO.OUT, initial=GPIO.HIGH if high else GPIO.LOW)
    return GPIO

class SensorBundle:
    """Reads DHT11, Sharp dust ADC, and I2C LCD in sim or RPi mode."""
    def __init__(self, simulate: bool = True):
        self.simulate, self.temp, self.humidity, self.dust = simulate, 24.5, 48.0, 95.0
        self.gpio = self.dht = self.spi = self.bus = None
        if not simulate:
            try:
                import adafruit_dht, board, smbus2, spidev
                self.gpio = _setup_gpio((PIN_DUST_LED,), high=True)
                self.dht = adafruit_dht.DHT11(getattr(board, f"D{PIN_DHT11}"), use_pulseio=False)
                self.spi, self.bus = spidev.SpiDev(), smbus2.SMBus(1)
                self.spi.open(0, 0); self.spi.max_speed_hz = 1350000
            except Exception as exc:
                print(f"[HAL] Sensor init warning: {exc}")

    def read(self, fan_on: bool = False, inject_spike: bool = False) -> dict:
        if self.simulate:
            if inject_spike:
                self.dust = min(660.0, max(635.0, self.dust + 15.0) + random.uniform(-8, 12))
                self.temp = min(29.5, self.temp + random.uniform(0.15, 0.35))
            else:
                self.dust = max(95.0, self.dust - random.uniform(135, 150)) if fan_on else max(85.0, self.dust + (105.0 - self.dust) * 0.45 + random.uniform(-8, 8))
                self.temp += (24.5 - self.temp) * (0.3 if fan_on else 0.25) + random.uniform(-0.15, 0.15)
            self.humidity = max(35.0, min(65.0, self.humidity + random.uniform(-0.5, 0.5)))
            dust_v, i2c_status = round((self.dust / 1000.0 + 0.1) / 0.17, 3), "LCD_SIM"
        else:
            dust_v, i2c_status = 0.0, "LCD_ERR"
            with suppress(Exception):
                if self.dht and (t := self.dht.temperature) is not None and (h := self.dht.humidity) is not None:
                    self.temp, self.humidity = float(t), float(h)
            with suppress(Exception):
                if self.gpio and self.spi:
                    self.gpio.output(PIN_DUST_LED, self.gpio.LOW); time.sleep(0.00028)
                    raw = self.spi.xfer2([1, (8 + ADC_CH_DUST) << 4, 0])
                    self.gpio.output(PIN_DUST_LED, self.gpio.HIGH)
                    dust_v = round((((raw[1] & 3) << 8) | raw[2]) * 5.0 / 1023.0, 3)
                    self.dust = dust_voltage_to_ugm3(dust_v)
            with suppress(Exception):
                if self.bus: self.bus.read_byte(I2C_LCD_ADDR); i2c_status = "LCD_OK"
        return {"temp": round(self.temp, 1), "humidity": round(self.humidity, 1), "dust": round(self.dust, 1), "dust_v": dust_v, "i2c_status": i2c_status}

class ActuatorController:
    """Drives 5V Relay Fan, Buzzer, and RGB LED in simulation or on RPi."""
    def __init__(self, simulate: bool = True):
        self.simulate, self.fan_on, self.led, self.gpio = simulate, False, "GREEN", None
        if not simulate:
            try:
                self.gpio = _setup_gpio((PIN_RELAY, PIN_BUZZER, PIN_LED_R, PIN_LED_G, PIN_LED_B))
                self.gpio.output(PIN_LED_G, self.gpio.HIGH)
            except Exception as exc:
                print(f"[HAL] Actuator init warning: {exc}")

    def apply(self, command: str, led: str = "GREEN", buzzer: bool | None = None) -> None:
        on, led_u = str(command).upper() == "ON", str(led).upper()
        buz = on if buzzer is None else bool(buzzer)
        changed = (on != self.fan_on) or (led_u != self.led)
        self.fan_on, self.led = on, led_u
        if self.gpio:
            for pin, val in ((PIN_RELAY, on), (PIN_BUZZER, buz), (PIN_LED_R, led_u == "RED"), (PIN_LED_G, led_u == "GREEN"), (PIN_LED_B, led_u == "BLUE")):
                self.gpio.output(pin, self.gpio.HIGH if val else self.gpio.LOW)
        elif changed:
            print(f"[ACTUATOR] fan={'ON' if on else 'OFF'} buzzer={'ON' if buz else 'OFF'} led={led_u}", flush=True)

    def cleanup(self) -> None:
        self.apply("OFF", "OFF", False)
        if self.gpio:
            self.gpio.cleanup()
