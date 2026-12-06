# AGENTS.md — AeroPulse Workspace Guide (`AIU-SOFTWAVE/aeropulse`)

This repository holds **AeroPulse**, an Autonomous Lab Air Quality Sensing & Closed-Loop Ventilation IoT platform built for **CSE 464 (Internet of Things)** on the **Hanback Electronics `IoT Smart Server Plus` (Raspberry Pi)** kit.

## 1. Core Architecture & Frozen Contracts

AeroPulse implements the 4-layer IoT reference stack (`sense → think → act`):
1. **Perception (`pi_node/`):** Structured Python firmware using a swappable Hardware Abstraction Layer (`BaseHardwareAdapter` → `SimAdapter` with closed-loop room physics, or `RPiAdapter` for the physical HAT).
2. **Network (`mosquitto/`):** Encrypted **MQTT over TLS 1.2/1.3 (`port 8883`)** with `allow_anonymous false` and least-privilege topic ACLs (`pi_node`, `backend_service`).
3. **Data & Rules (`backend/`):** FastAPI server + SQLite time-series storage + 3-level AQI Rules Engine (`GOOD`, `MODERATE`, `POOR`) with hysteresis, PIR occupancy-aware Eco mode, and auto-expiring manual overrides.
4. **Application (`backend/static/`):** 3-tab browser UI (`http://localhost:8080`) featuring the **Visual Kit Simulator**, **Live Monitoring Dashboard**, and **Interactive Pin Wiring Guide**.

### Frozen MQTT Topics (`DEVICE_ID=pi-01`)
- `lab/airquality/pi-01/telemetry` (Pi → Backend, QoS 1): `{ts, pm25, dust_v, temp_c, humidity, occupied, fan_pct, relay, led, buzzer, mode, aqi_state, current_ma, uptime_s, fault}`
- `lab/airquality/pi-01/status` (Pi → Backend, QoS 1, retained + LWT): `{online, hw_mode, uptime_s, ts}`
- `lab/airquality/pi-01/cmd` (Backend → Pi, QoS 1): `{cmd_id, ts, aqi_state, fan_pct, relay, led, buzzer, mode, source}`
- `lab/airquality/pi-01/ack` (Pi → Backend, QoS 1): `{cmd_id, applied, latency_ms, ts}`
- `lab/airquality/pi-01/sim/env` (Backend → Pi sim only, QoS 1): `{preset, pm25_injection, humidity_target, temp_target, occupied, fault, button_press}`

### Frozen Backend REST & WebSocket Endpoints (`:8080`)
- `GET /api/health` · `GET /api/state` · `GET /api/history?limit=120` · `GET /api/export/csv`
- `POST /api/override` · `POST /api/sim/env` · `POST /api/sim/preset` · `POST /api/sim/button`
- `WS /ws/live` (pushes `{type: "telemetry"|"alert"|"mqtt_frame"|"status", payload: ...}`)

## 2. Verified Conflict-Free `IoT Smart Server Plus` HAT Pin Map

Never assign pins reserved for SPI (`D07–D11`), I2C (`D02–D03`), UART (`D14–D15`), or ID EEPROM (`D00–D01`):
- **Sharp GP2Y1010 Dust Sensor:** `A0` (`V, G, S` on HAT ADC) + `D17` (`LED` 280 µs pulse)
- **DHT11 Temp & Humidity:** `3V3`, `GND`, `D04`
- **PIR Motion Sensor (Occupancy):** `5V`, `GND`, `D27`
- **Push Button (`SWITCH`):** `3V3`, `GND`, `D22` (pull-up)
- **DC Motor (Ventilation Fan):** `5V`, `GND`, `D18` (HW PWM), `D23` (DIR)
- **5V Relay (`SRD-05VDC-SL-C`):** `5V`, `GND`, `D24`
- **Buzzer:** `3V3`, `GND`, `D12` (PWM)
- **RGB LED:** `GND`, `D05` (R), `D06` (G), `D13` (B)

## 3. Team Ownership (`@AIU-SOFTWAVE/aeropulse-core` — 5 Members)
- `@AbooSalh` — Team Lead · Architecture, Backend, AQI Rules Engine & Governance
- `@Mostafa-abozead` — Security & Infra · Mosquitto TLS/ACLs, Docker `compose.yaml`, Pytest CI & R9 Security Audit
- `@yomnaElmenawy` — Frontend · Visual Kit Simulator, Live Dashboard, Interactive Wiring UI & IEEE Report
- `@Slim-Hady` — Edge Firmware · MQTT Spec, Raspberry Pi HAL (`SimAdapter` + `RPiAdapter`), Sensor Calibration & `systemd`
- `@mostafaelbhary` — Hardware & Eval · HAT Wiring, Bus Check, Actuators, Real Energy (R10) & Latency/Accuracy Eval

## 4. Essential Commands
```bash
python3 scripts/setup.py                       # Generate local .env, TLS certs, Mosquitto passwd
docker compose -f compose.yaml up -d --build   # Start Mosquitto + Backend + Simulated Pi Node
python3 -m pytest tests/ -v                    # Run unit tests
python3 scripts/verify_tls_security.py         # Run R9 TLS/Auth/ACL audit
~/.gemini/config/skills/github-workflow-hygiene/scripts/check_hygiene.sh --dir . --forbid-glob "CSE464_*.pdf"
```
