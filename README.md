# AIU Lab Air Quality Monitoring System (CSE 464 IoT)

A full closed-loop (**Sense -> Think -> Act**) Lab Air Quality Monitoring platform built strictly for the **Hanback Electronics IoT Smart Server Plus + Raspberry Pi** kit (no ESP32 used).

## 4-Layer IoT Architecture & Requirements (`R1`–`R10`)

| Layer / Req | Implementation | Folder |
| :--- | :--- | :--- |
| **Perception (`R1`, `R2`, `R3`)** | Modular Python firmware reading DHT11, Dust ADC (`ug/m3`), & I2C LCD; driving Relay Fan, Buzzer, & RGB LED (plus `--simulate`) | [`edge-rpi/`](./edge-rpi/README.md) |
| **Network (`R4`, `R5`, `R9`)** | Raspberry Pi Wi-Fi + Dockerized Eclipse Mosquitto on **MQTTS port `8883`** with Self-Signed TLS CA & username/password auth | [`mosquitto/`](./mosquitto/README.md) |
| **Data & Rules (`R6`, `R8`)** | Node.js + Express MQTTS subscriber (`aiu/lab/air/data` & `telemetry`), SQLite time-series DB, auto `dust > 500` or `temp > 30` control | [`backend/`](./backend/README.md) |
| **Application (`R7`, `R10`)** | Live Chart.js dashboard (`http://localhost:3000`) with Force ON/OFF/Auto controls, E2E verification, & Multimeter energy guide | [`dashboard/`](./dashboard/README.md) & [`simulation/`](./simulation/README.md) |

## Wireless Justification (`R4`)
The **Raspberry Pi built-in Wi-Fi (802.11n/ac, 2.4/5 GHz)** provides ~30–50 m indoor lab coverage and 50–150 Mbps throughput, easily handling JSON MQTT packets (< 200 B/s) and TLS 1.2+ encryption overhead. Its ~300–500 mA active TX draw is safely supported by a 5 V wall adapter or USB power bank.

## Hanback IoT Smart Server Plus Pinout Map

> **SAFETY WARNING:** Raspberry Pi GPIO pins use **3.3 V logic**! Never feed 5 V sensor outputs directly into GPIO inputs without a level divider or HAT conditioning.

| Device | Type / Bus | Hanback HAT / RPi Pin |
| :--- | :--- | :--- |
| **DHT11 Temp & Humidity** | Digital | `D04` (`GPIO 4`), `3V3`, `GND` |
| **Sharp GP2Y1010AU0F Dust** | Analog ADC + Pulse | `A0` (ADC `CH0`), `D17` (`GPIO 17` LED), `5V`, `GND` |
| **I2C 16x2 LCD / OLED** | I2C Digital Bus (`0x27`) | `D02` (`SDA`), `D03` (`SCL`), `5V`, `GND` |
| **5V Songle Relay (DC Fan)** | Digital Output | `D24` (`GPIO 24`), `5V`, `GND` |
| **Active/PWM Buzzer** | Digital / PWM | `D12` (`GPIO 12`), `3V3`, `GND` |
| **RGB LED Module** | Digital Output | `D05` (R), `D06` (G), `D13` (B), `GND` |

## Quick Start

```bash
# 1. Generate TLS certs & credentials and start Mosquitto MQTTS (:8883)
./mosquitto/generate-certs.sh && docker compose up -d

# 2. Install & start Node.js Express backend + live dashboard (:3000)
cd backend && npm install && npm start

# 3. Run Edge Raspberry Pi firmware in simulation mode (in a new terminal)
python3 edge-rpi/main.py --simulate
```

See [LAB_TOMORROW_GUIDE.md](./LAB_TOMORROW_GUIDE.md) for tomorrow's lab wiring, Wi-Fi switch, multimeter energy test, and 10-minute TA demo script.
