# Edge Raspberry Pi Firmware (`R1`, `R2`, `R3`)

This folder holds the **Perception & Actuation edge firmware** for the **Hanback IoT Smart Server Plus + Raspberry Pi**:
- **`hal.py`**: Hardware Abstraction Layer (`SensorBundle`, `ActuatorController`, `dust_voltage_to_ugm3`) isolating real GPIO/SPI/I2C calls from our `--simulate` closed-loop room simulator.
- **`main.py`**: MQTTS (`port 8883`) edge loop publishing calibrated JSON telemetry and reacting immediately to `aiu/lab/air/control`.

## Why We Built It This Way (`R1`–`R3`)
Keeping sensor/actuator drivers inside `hal.py` lets us test the full MQTTS TLS loop and closed-loop fan recovery (`--simulate`) on a laptop before connecting real hardware.

## Hanback IoT Smart Server Plus Wiring

> **3.3V GPIO SAFETY WARNING:** Raspberry Pi GPIO pins are **3.3 V logic only**! Never connect 5 V sensor outputs directly into GPIO inputs without a level divider or HAT ADC conditioning.

| Component | Bus / Role | Hanback HAT / RPi Pin (`BCM`) |
| :--- | :--- | :--- |
| **DHT11 Temp & Humidity** | Digital Sensor | `D04` (`GPIO 4`), `3V3`, `GND` |
| **Sharp GP2Y1010AU0F Dust** | Analog ADC + 280 us Pulse | `A0` (`ADC CH0`), `D17` (`GPIO 17`), `5V`, `GND` |
| **I2C 16x2 LCD** | I2C Bus (`0x27`) | `D02` (`SDA`), `D03` (`SCL`), `5V`, `GND` |
| **5V Songle Relay (Fan)** | Digital Output (`R3`) | `D24` (`GPIO 24`), `5V`, `GND` |
| **Active / PWM Buzzer** | Digital Alert (`R3`) | `D12` (`GPIO 12`), `3V3`, `GND` |
| **RGB LED Module** | Digital Status (`R3`) | `D05` (R), `D06` (G), `D13` (B), `GND` |

## 2-Minute Switch from `--simulate` to Real Raspberry Pi
1. On the Raspberry Pi, create a venv, install `requirements.txt` plus the commented Pi libraries (`RPi.GPIO`, `adafruit-circuitpython-dht`, `spidev`, `smbus2`), and enable SPI/I2C (`raspi-config`).
2. In `../.env`, set `MQTT_HOST` to your Mosquitto laptop's LAN IP (keep `MQTT_PORT=8883` and `certs/ca.crt`).
3. Run `python main.py` **without `--simulate`** (keep `--simulate` for laptop demos).
