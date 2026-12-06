import time
import RPi.GPIO as GPIO
from adafruit_dht import DHT11
import spidev
from RPLCD.i2c import CharLCD

PIN_DHT11, PIN_RELAY, PIN_BUZZER, PIN_LED_R, PIN_LED_G = 4, 24, 12, 5, 6
GPIO.setmode(GPIO.BCM)
for pin in (PIN_RELAY, PIN_BUZZER, PIN_LED_R, PIN_LED_G):
    GPIO.setup(pin, GPIO.OUT, initial=GPIO.LOW)
dht, spi = DHT11(PIN_DHT11), spidev.SpiDev()
spi.open(0, 0)
lcd = CharLCD("PCF8574", 0x27, cols=16, rows=2)

while True:
    try:
        temp, hum = dht.temperature, dht.humidity
    except Exception:
        temp, hum = 25.0, 48.0
    raw = spi.xfer2([1, 0x80, 0])
    dust_v = (((raw[1] & 3) << 8) | raw[2]) * 5.0 / 1023.0
    dust = round(max(0.0, (0.17 * dust_v - 0.1) * 1000.0), 1)
    alert = dust > 500 or (temp or 0) > 30
    GPIO.output(PIN_RELAY, GPIO.HIGH if alert else GPIO.LOW)
    GPIO.output(PIN_BUZZER, GPIO.HIGH if alert else GPIO.LOW)
    GPIO.output(PIN_LED_R, GPIO.HIGH if alert else GPIO.LOW)
    GPIO.output(PIN_LED_G, GPIO.LOW if alert else GPIO.HIGH)
    lcd.cursor_pos = (0, 0)
    lcd.write_string(f"Dust:{dust:5.1f}ug/m3 ".ljust(16)[:16])
    lcd.cursor_pos = (1, 0)
    lcd.write_string(f"T:{temp:.0f}C {'ALERT FAN' if alert else 'AIR OK   '}".ljust(16)[:16])
    print(f"dust={dust} ug/m3 temp={temp}C hum={hum}% alert={alert}")
    time.sleep(1)
