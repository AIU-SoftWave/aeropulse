# Lab Tomorrow Guide — Physical Bring-Up, Multimeter & 10-Min TA Demo

## 1. Hanback IoT Smart Server Plus Pin Map & Safety
> **3.3V GPIO SAFETY WARNING:** Raspberry Pi GPIO pins use **3.3 V logic only**! Never wire a 5 V sensor signal directly into a GPIO input without a voltage divider or HAT ADC conditioning.

| Device | Bus / Function | Hanback HAT / RPi Pin (`BCM`) |
| :--- | :--- | :--- |
| **DHT11 Temp & Humidity** | Digital (`R1`) | `D04` (`GPIO 4`), `3V3`, `GND` |
| **Sharp GP2Y1010AU0F Dust** | Analog ADC + 280 us Pulse (`R1`) | `A0` (`ADC CH0`), `D17` (`GPIO 17`), `5V`, `GND` |
| **I2C 16x2 LCD** | I2C Bus `0x27` (`R1`) | `D02` (`SDA`), `D03` (`SCL`), `5V`, `GND` |
| **5V Songle Relay (DC Fan)** | Digital Output (`R2`) | `D24` (`GPIO 24`), `5V`, `GND` |
| **Active / PWM Buzzer** | Digital Alert (`R2`) | `D12` (`GPIO 12`), `3V3`, `GND` |
| **RGB LED Module** | Digital Status (`R2`) | `D05` (R), `D06` (G), `D13` (B), `GND` |

## 2. 2-Minute Switch from `--simulate` to Real Raspberry Pi (Wi-Fi)
1. On your **laptop** (broker + backend), find your LAN IP (`hostname -I`) and regenerate TLS certs with that SAN IP:
   `BROKER_IP=<laptop-ip> ./mosquitto/generate-certs.sh && docker compose up -d --force-recreate`
2. On the **Raspberry Pi** (same lab Wi-Fi), copy `certs/ca.crt` and `.env`, set `MQTT_HOST=<laptop-ip>` in `.env`, install `edge-rpi/requirements.txt` + Pi libraries (`RPi.GPIO`, `adafruit-circuitpython-dht`, `spidev`, `smbus2`), and enable SPI/I2C in `raspi-config`.
3. Start backend on laptop (`cd backend && npm start`) and run firmware on Pi (`python3 edge-rpi/main.py`, **without** `--simulate`).

## 3. `R10` Multimeter Energy Measurement Guide
1. Put a USB inline meter or digital multimeter (**10A DC mode, in series** on the 5 V supply rail) between the power source and Raspberry Pi + HAT.
2. Record **Idle mA** (fan OFF, steady Wi-Fi telemetry) and **Active mA** (fan/relay + buzzer ON during alert).
3. Plug your measured values into our `R10` calculator:
   `python3 simulation/energy_calculator.py --active-ma 680 --idle-ma 420 --duty 0.25 --voltage 5.0 --battery-mah 10000`

## 4. 10-Minute TA / Doctor Demo Script
1. **Architecture & Security (`0–3 min`):** Run `./mosquitto/verify-tls.sh` to prove port `8883` TLS + rejection of anonymous/bad-password clients (`R5`, `R9`).
2. **Closed-Loop Control (`3–6 min`):** Open `http://localhost:3000`, trigger dust (`> 500`, e.g., smoke/chalk or `--spike-after`), show RED alert banner, fan/buzzer `ON`, and automatic recovery back to GREEN `AIR QUALITY NORMAL` (`R7`, `R8`).
3. **Manual Override & Persistence (`6–8 min`):** Click `Force Fan ON` -> `Force Fan OFF` -> `Return to Auto (R8)`, then restart backend to show Chart.js history reloads from SQLite (`R6`).
4. **Energy & Q&A (`8–10 min`):** Show multimeter mA reading + `energy_calculator.py` runtime (`R10`).

## 5. Top 5 Expected TA Q&A
1. **Why MQTTS `:8883` instead of plain HTTP/MQTT?** Lightweight QoS 1 pub/sub fits embedded IoT telemetry while TLS 1.2+ and `passwd` prevent eavesdropping or spoofed actuator commands.
2. **Why convert dust ADC voltage to ug/m3 on the Pi (`R1`)?** Calibration belongs in the perception layer (`dust_voltage_to_ugm3`) so backend rules stay sensor-agnostic.
3. **How does Wi-Fi meet `R4`?** Built-in 802.11n/ac covers ~30–50 m lab range at < 200 B/s payload, easily covered by a 5 V supply (~300–500 mA TX).
4. **Why separate `hal.py` from `main.py`?** Identical MQTTS/control code runs in `--simulate` on laptops and on real Hanback HAT pins on the Pi.
5. **What prevents false alarms or lockups?** Threshold rules (`dust > 500` or `temp > 30`) re-evaluate every reading, transient DHT/I2C errors are caught cleanly, and `AUTO` restores automatic control immediately.
