# AeroPulse — ESP32 Hardware Setup & Full Project Guide

Welcome! This folder explains **everything** you need to build, wire, program, and run **AeroPulse** using a physical **ESP32** board connected to our **Docker + Mosquitto + FastAPI Backend + Web Dashboard** stack.

Everything is written in **simple, clear English** so any teammate can follow step by step.

---

## Read the Guides in Order

| # | File | What You Will Learn |
| :---: | :--- | :--- |
| **1** | [01_FULL_PROJECT_EXPLAINED.md](./01_FULL_PROJECT_EXPLAINED.md) | The big picture: how the 4 layers work together (`ESP32 → MQTT → Backend → Web Dashboard`), what AQI rules do, and how the ESP32 matches the Raspberry Pi design |
| **2** | [02_HARDWARE_AND_WIRING.md](./02_HARDWARE_AND_WIRING.md) | Shopping list (BOM), 3.3V safety rules, exact ESP32 pin map, and wire-by-wire instructions for every sensor and actuator |
| **3** | [03_ESP32_FIRMWARE_SETUP.md](./03_ESP32_FIRMWARE_SETUP.md) | How to install Arduino IDE, add ESP32 support + libraries, set up Wi-Fi and TLS certificate (`ca.crt`), flash the board, and calibrate the dust sensor |
| **4** | [04_DOCKER_AND_BACKEND.md](./04_DOCKER_AND_BACKEND.md) | Simple explanation of Docker, `compose.yaml`, `scripts/setup.py`, Mosquitto security (TLS + passwords + ACLs), FastAPI backend, SQLite database, and WebSockets |
| **5** | [05_TESTING_AND_TROUBLESHOOTING.md](./05_TESTING_AND_TROUBLESHOOTING.md) | Step-by-step lab test checklist (smoke test, humidity, Eco mode, override button, offline failsafe) and quick fixes for common problems |

---

## Quick 6-Step Overview

1. **Prepare your laptop (server):** Run `python3 scripts/setup.py --host-ip <LAPTOP_IP>` and start Mosquitto + Backend with Docker (`docker compose -f compose.yaml up -d --build mosquitto backend`).
2. **Wire the ESP32 safely (power OFF):** Connect the Sharp GP2Y1010 dust sensor, DHT11/DHT22, PIR motion sensor, push button, RGB LED, buzzer, 5V relay, and DC fan (through a motor driver/MOSFET).
3. **Install Arduino IDE + ESP32 board package + libraries:** `DHT sensor library`, `Adafruit Unified Sensor`, `ArduinoJson`, `ESP32Servo`, `LiquidCrystal I2C`.
4. **Configure `secrets.h`:** Add your Wi-Fi name/password, laptop IP (`mqtts://<LAPTOP_IP>:8883`), `pi_node` password from `.env`, and `certs/ca.crt`.
5. **Upload firmware to ESP32:** Open Serial Monitor (`115200` baud) and confirm Wi-Fi, NTP time sync, and MQTT TLS connection.
6. **Open the Web Dashboard:** Visit `http://localhost:8080` on your laptop and watch live air-quality telemetry and automatic fan/relay/alarm control in real time.

---

*Maintained by `@AIU-SOFTWAVE/aeropulse-core` for CSE 464 (Internet of Things).*
