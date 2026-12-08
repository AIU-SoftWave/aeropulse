# 1. Full Project Explained (Simple English)

**AeroPulse** is an **autonomous smart lab air-quality and ventilation system**.
Its job is simple:
1. **Sense** the air in a lab (dust/PM2.5, temperature, humidity, and whether people are in the room).
2. **Think** using a smart rules engine (decide if the air is `GOOD`, `MODERATE`, or `POOR`).
3. **Act** automatically (turn on the ventilation fan, switch the exhaust relay, change the RGB status light, and sound a buzzer alarm if needed).

---

## The 4 Layers of AeroPulse

AeroPulse follows the standard 4-layer IoT architecture:

```mermaid
flowchart TB
    L1["1. Perception Layer (ESP32)<br/>Reads sensors every 2 seconds<br/>Controls fan, relay, RGB LED, buzzer, LCD"]
    L2["2. Network Layer (Mosquitto MQTT + TLS :8883)<br/>Encrypted messages over Wi-Fi<br/>Requires username, password, and topic permissions"]
    L3["3. Data & Rules Layer (FastAPI Backend + SQLite)<br/>Saves history to database<br/>Decides GOOD / MODERATE / POOR and sends commands"]
    L4["4. Application Layer (Web Dashboard :8080)<br/>Shows live charts, visual kit, alerts, and manual override buttons"]

    L1 -->|"Telemetry, Status, Ack"| L2
    L2 --> L3
    L3 -->|"Commands (/cmd)"| L2
    L2 --> L1
    L3 <-->|"REST API & WebSocket"| L4
```

### Layer 1 — Perception (Your ESP32 Board)
- Reads 4 inputs every **2.0 seconds**:
  - **Sharp GP2Y1010** optical dust sensor → converted to **PM2.5** ($\mu\text{g/m}^3$)
  - **DHT11 / DHT22** → **Temperature** (°C) and **Humidity** (%RH)
  - **PIR Motion Sensor** → **Occupied** (`true` if people are in the lab, `false` if empty)
  - **Push Button** → **Local Override** (press to force ventilation ON for 120 seconds, press again to return to `auto`)
- Drives 4+ outputs:
  - **DC Fan** (speed `0%`, `35%`, `60%`, or `100%`)
  - **5V Relay** (turns ON/OFF an auxiliary exhaust load)
  - **RGB LED** (`green` = GOOD, `yellow` = MODERATE, `red` = POOR, `blue` = Manual Override)
  - **Buzzer** (beeps only when air is `POOR` **and** people are in the room)
  - **Optional I2C LCD 16×2** (shows live PM2.5, AQI state, Fan %, Temp, Humidity right on the desk)

### Layer 2 — Network (Eclipse Mosquitto MQTT Broker)
- Runs inside Docker on your laptop on port **`8883` (MQTT over TLS 1.2/1.3)**.
- **No anonymous access:** every client must log in with a username and password.
  - The ESP32 logs in as **`pi_node`**.
  - The backend logs in as **`backend_service`**.
- **Strict topic permissions (`acl.conf`):** `pi_node` can only publish sensor data and read commands — it cannot fake commands to itself.

### Layer 3 — Data & Rules (FastAPI Backend + SQLite)
- Runs inside Docker on your laptop on port **`8080`**.
- Stores every sensor reading, actuator command, and alert in **SQLite** (`data/aeropulse.db`).
- Runs the **3-Level AQI Rules Engine** (`backend/rules_engine.py`):

| AQI Level | When It Turns ON | When It Drops Down (Hysteresis) | Fan Speed | Relay | RGB LED | Buzzer |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: |
| **GOOD** | Below moderate thresholds | — | `0%` | OFF | Green | OFF |
| **MODERATE** (Occupied) | PM2.5 $\ge 35$ OR Humidity $\ge 65\%$ OR Temp $\ge 28^\circ\text{C}$ | All $\le 28$ / $58\%$ / $26^\circ\text{C}$ | `60%` | ON | Yellow | OFF |
| **MODERATE** (Empty Eco $\ge 60\text{s}$) | Same as Moderate, no motion for 60s | Same | `35%` | OFF | Yellow | OFF |
| **POOR** | PM2.5 $\ge 75$ OR Humidity $\ge 75\%$ OR Temp $\ge 32^\circ\text{C}$ | All $\le 65$ / $68\%$ / $30^\circ\text{C}$ | `100%` | ON | Red | ON if occupied, OFF if empty |

- **Why Hysteresis?** If PM2.5 hovers around `35`, the fan would rapidly click ON/OFF every 2 seconds. Hysteresis uses a lower exit threshold (`28`) so ventilation runs smoothly until the air is genuinely clean.
- **Offline Failsafe (15 seconds):** If Wi-Fi or the laptop broker disconnects for more than **15 seconds**, the ESP32 automatically runs these same AQI rules locally (`mode: "failsafe"`) so the lab stays safe even without a server.

### Layer 4 — Application (3-Tab Web Dashboard)
Open **`http://localhost:8080`** in your browser:
- **Tab 1 (Visual Kit Simulator):** Live visual board status, KPIs, and quick override controls.
- **Tab 2 (Live Dashboard & Control):** Real-time charts, alert log, live MQTT packet console, manual override buttons (`Auto`, `Force ON`, `Force OFF`, `Silence Buzzer`), and CSV export.
- **Tab 3 (Wiring & Milestones):** Interactive wiring reference.

---

## Frozen MQTT Topics (Contract Between ESP32 & Backend)

Your ESP32 uses `DEVICE_ID = "pi-01"` and speaks the exact same 5 topics as the Raspberry Pi version:

| Topic | Direction | Purpose |
| :--- | :--- | :--- |
| `lab/airquality/pi-01/telemetry` | ESP32 → Backend | Sensor readings + actuator states every `2.0 s` |
| `lab/airquality/pi-01/status` | ESP32 → Backend | Retained online status + Last Will & Testament (`online: false` if ESP32 drops) |
| `lab/airquality/pi-01/cmd` | Backend → ESP32 | Actuator command (`fan_pct`, `relay`, `led`, `buzzer`, `mode`, `aqi_state`) |
| `lab/airquality/pi-01/ack` | ESP32 → Backend | Confirmation with measured round-trip `latency_ms` |
| `lab/airquality/pi-01/sim/env` | Backend → ESP32 | Optional dashboard test presets |

Because these topics and JSON keys are identical, **zero backend code changes** are needed to use an ESP32!
