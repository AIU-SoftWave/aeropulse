import RPi.GPIO as GPIO
import time

PIN_BTN, PIN_FAN, PIN_BUZZER, PIN_LED_R, PIN_LED_G = 22, 24, 12, 5, 6
GPIO.setmode(GPIO.BCM)
try:
    GPIO.setup(PIN_BTN, GPIO.IN, pull_up_down=GPIO.PUD_UP)
except TypeError:
    GPIO.setup(PIN_BTN, GPIO.IN)
for p in (PIN_FAN, PIN_BUZZER, PIN_LED_R, PIN_LED_G):
    GPIO.setup(p, GPIO.OUT)
    GPIO.output(p, GPIO.LOW)

def dust_voltage_to_ugm3(v):
    return round(max(0.0, (0.17 * v - 0.1) * 1000.0), 1)

dust_v, temp_c, fan_on = 1.15, 24.5, False
print("AIU Lab Air Quality Closed-Loop Ready (R1/R2/R8)")
for step in range(1, 200):
    btn_pressed = GPIO.input(PIN_BTN) == GPIO.LOW
    if step in (3, 4) or btn_pressed:
        dust_v, temp_c = 4.35, 31.2
    elif fan_on:
        dust_v = max(1.15, dust_v - 0.75)
        temp_c = max(24.5, round(temp_c - 1.4, 1))
    dust = dust_voltage_to_ugm3(dust_v)
    alert = dust > 500 or temp_c > 30
    fan_on = alert
    GPIO.output(PIN_FAN, GPIO.HIGH if alert else GPIO.LOW)
    GPIO.output(PIN_BUZZER, GPIO.HIGH if alert else GPIO.LOW)
    GPIO.output(PIN_LED_R, GPIO.HIGH if alert else GPIO.LOW)
    GPIO.output(PIN_LED_G, GPIO.LOW if alert else GPIO.HIGH)
    print(f"[{step}] dust={dust} ug/m3 temp={temp_c}C btn={btn_pressed} fan={'ON' if fan_on else 'OFF'} alert={alert}")
    time.sleep(1)
