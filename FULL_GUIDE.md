# AeroPulse — Complete Wokwi ESP32 + Raspberry Pi + Backend + Tunnel Guide

> **Product:** **AeroPulse** — Autonomous Lab Air Quality Sensing & Closed-Loop Ventilation IoT Platform
> **Repository:** `AIU-SOFTWAVE/aeropulse` · **Team:** `@AIU-SOFTWAVE/aeropulse-core`
> **Hardware targets:** Wokwi `board-esp32-devkit-c-v4` *(simulation edition)* and the Hanback Electronics `IoT Smart Server Plus` HAT on a Raspberry Pi *(physical edition)*
> **Aligned contracts:** [`AGENTS.md`](../AGENTS.md) · [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) · [`docs/WIRING_GUIDE.md`](./WIRING_GUIDE.md) · [`docs/REAL_WORLD_DEPLOYMENT.md`](./REAL_WORLD_DEPLOYMENT.md) · [`.agents/rules/iot-hardware-safety.md`](../.agents/rules/iot-hardware-safety.md) · [`.agents/rules/git-hygiene-and-security.md`](../.agents/rules/git-hygiene-and-security.md)

This guide documents the **Wokwi ESP32 edition** of AeroPulse end to end: the 4-layer architecture, the byte-for-byte parity between the Wokwi node and the Raspberry Pi node, both complete pin-by-pin wiring maps, the backend/Mosquitto/Nginx/Cloudflare tunnel stack, and a copy-paste runbook.

> **The one-sentence summary:** the Wokwi ESP32 node is not a re-implementation or a mock — it is the **same AeroPulse platform** speaking the **same frozen MQTT topics**, publishing the **same calibrated telemetry schema**, and driven by the **same backend Rules Engine**, reached over `wss://` instead of raw TLS so it can pass through the Wokwi public cloud gateway. **Zero backend changes are required.**

---

## Table of Contents

1. [Full 4-Layer AeroPulse Architecture](#1-full-4-layer-aeropulse-architecture)
2. [Exact Parity with the Raspberry Pi Project](#2-exact-parity-with-the-raspberry-pi-project)
3. [Wokwi ESP32 DevKitC V4 Pin-by-Pin Wiring Guide](#3-wokwi-esp32-devkitc-v4-pin-by-pin-wiring-guide)
4. [Physical Raspberry Pi + HAT Pin-by-Pin Wiring Guide](#4-physical-raspberry-pi--hanback-hat-pin-by-pin-wiring-guide)
5. [Backend, Mosquitto, Nginx & Tunnel Explained](#5-backend-mosquitto-nginx--tunnel-explained)
6. [Step-by-Step Runbook](#6-step-by-step-runbook)
7. [Scenario Test Matrix](#7-scenario-test-matrix)
8. [Troubleshooting](#8-troubleshooting)
9. [Switching Back to the Physical Raspberry Pi](#9-switching-back-to-the-physical-raspberry-pi)
10. [Verification Checklist](#10-verification-checklist)
11. [Verified Wokwi / Espressif / Mosquitto / Cloudflare Findings](#11-verified-wokwi--espressif--mosquitto--cloudflare-findings)

---

## 1. Full 4-Layer AeroPulse Architecture

AeroPulse implements the standard 4-layer IoT reference stack (`sense → think → act`). The Wokwi edition substitutes only the **Perception layer hardware**; layers 2, 3 and 4 are the production artifacts, unmodified.

```mermaid
flowchart TB
    subgraph L1["1. Perception — Edge Node"]
        direction TB
        subgraph SIM["Wokwi Edition (sketch.ino)"]
            E1["ESP32 DevKitC V4<br/>GPIO34 pot = GP2Y1010 V0<br/>GPIO4 DHT22<br/>GPIO35 PIR<br/>GPIO32 button"]
            E2["Outputs<br/>GPIO18 fan PWM LED<br/>GPIO13 servo damper<br/>GPIO23 relay<br/>GPIO14 buzzer<br/>GPIO25/26/27 RGB<br/>GPIO21/22 LCD I2C"]
        end
        subgraph PHY["Physical Edition (pi_node/)"]
            P1["Sharp GP2Y1010 on A0 + D17<br/>DHT11 on D04<br/>PIR on D27<br/>Switch on D22"]
            P2["DC Motor D18 PWM + D23 DIR<br/>Relay D24<br/>Buzzer D12<br/>RGB D05 D06 D13"]
        end
        HAL["Shared behaviour<br/>2.0 s sensing loop<br/>pm25 = clamp((dust_v - 0.6) / 0.005, 0, 500)<br/>15 s offline local failsafe"]
        E1 --> HAL
        P1 --> HAL
        HAL -.-> E2
        HAL -.-> P2
    end

    subgraph L2["2. Network — Encrypted MQTT"]
        NET["MQTT v3.1.1 · QoS 1<br/>TLS 1.2/1.3 for backend and native Pi (:8883)<br/>MQTT over WSS for Wokwi (:443 -> nginx -> mosquitto :9001)<br/>allow_anonymous false · PBKDF2-SHA512 passwd · acl.conf"]
    end

    subgraph L3["3. Data and Rules — backend/"]
        BROKER["Eclipse Mosquitto"]
        API["FastAPI app.py"]
        DB[("SQLite WAL<br/>telemetry · actuator_events · alerts")]
        RULES["3-level AQI Rules Engine<br/>GOOD · MODERATE · POOR<br/>hysteresis · PIR 60 s Eco · 120 s override TTL"]
        BROKER --> API
        API --> DB
        API --> RULES
        RULES -.-> API
        API -.-> BROKER
    end

    subgraph L4["4. Application — backend/static/"]
        UI["3-Tab Browser UI :8080<br/>Tab 1 Visual Kit Simulator<br/>Tab 2 Live Monitoring Dashboard<br/>Tab 3 Interactive Wiring Guide"]
    end

    HAL -->|"uplink telemetry / status / ack"| NET
    NET --> BROKER
    BROKER -.->|"downlink /cmd and /sim/env"| NET
    NET -.->|"actuate"| HAL
    API -->|"WS /ws/live + REST + CSV"| UI
    UI -.->|"POST /api/override, /api/sim/*"| API
```

### 1.1 End-to-end network flow (Wokwi edition)

Wokwi's public gateway terminates outbound connections from the simulated ESP32 on Cloudflare's edge. That is why the ESP32 does **not** dial Mosquitto's `:8883` TLS port directly — it dials `wss://` on **port 443** through a Cloudflare Quick Tunnel into `nginx:alpine`, which upgrades and forwards the WebSocket to Mosquitto's internal `:9001` listener.

```mermaid
sequenceDiagram
    autonumber
    participant ESP as ESP32 in Wokwi
    participant CF as cloudflared edge
    participant NG as nginx alpine
    participant MQ as mosquitto
    participant BE as FastAPI backend
    participant DB as SQLite WAL
    participant UI as Browser dashboard

    Note over ESP,UI: Wokwi cloud gateway only permits outbound WSS on 443
    ESP->>CF: WSS connect wss://sub.trycloudflare.com/mqtt
    CF->>NG: TLS terminated, HTTP request forwarded
    NG->>MQ: Upgrade Connection to mosquitto 9001
    MQ-->>ESP: CONNACK as user pi_node

    ESP->>MQ: PUB telemetry QoS 1 every 2.0 s
    MQ->>BE: deliver lab airquality pi-01 telemetry
    BE->>DB: INSERT telemetry
    BE->>BE: AQIRulesEngine evaluate hysteresis and timers
    BE->>MQ: PUB cmd QoS 1 when targets change
    BE-->>UI: WS telemetry and alert frames
    MQ-->>ESP: deliver cmd
    ESP->>ESP: apply fan relay led buzzer mode
    ESP->>MQ: PUB ack cmd_id applied latency_ms
    MQ->>BE: deliver ack
    BE->>DB: UPDATE actuator_events latency_ms
```

If Wokwi's emulated TLS stack drops that handshake, `sketch.ino` tears the primary client down and reconnects over the optional plain-`ws` fallback URI, reaching the **same** Nginx → Mosquitto path. The broker, topics, credentials, and ACLs are unchanged — see [§5.7](#57-dual-uri-fallback-when-the-emulated-tls-handshake-drops).

### 1.2 Layer summary

| Layer | Core components | Primary files | Wokwi edition substitution |
| :--- | :--- | :--- | :--- |
| **1. Perception** | Sensors, edge compute, actuators | `pi_node/main.py`, `pi_node/config.py`, `pi_node/hal/*.py`, `wokwi/sketch.ino` | ESP32 replaces Pi + HAT; all sensor/actuator semantics preserved |
| **2. Network** | Encrypted MQTT broker + TLS/WSS transport | `mosquitto/config/mosquitto.conf`, `mosquitto/config/acl.conf`, `wokwi/mosquitto-wokwi.conf`, `wokwi/nginx.conf` | Adds a WebSockets listener + Nginx + Quick Tunnel |
| **3. Data & Rules** | FastAPI, SQLite, Rules Engine | `backend/app.py`, `backend/database.py`, `backend/rules_engine.py` | **None — identical, unchanged** |
| **4. Application** | 3-tab browser UI | `backend/static/index.html`, `backend/static/app.js`, `backend/static/styles.css` | **None — identical, unchanged** |

---

## 2. Exact Parity with the Raspberry Pi Project

The Wokwi edition exists to prove one claim: **AeroPulse is a platform, not a specific board.** Every frozen contract below is identical across `pi_node/`, `wokwi/sketch.ino`, `mosquitto/`, and `backend/`.

### 2.1 Side-by-side contract comparison

| Contract | Raspberry Pi edition (`pi_node/`) | Wokwi ESP32 edition (`wokwi/sketch.ino`) | Identical? |
| :--- | :--- | :--- | :---: |
| **Device identity** | `DEVICE_ID=pi-01` | `DEVICE_ID "pi-01"` from `wokwi/secrets.h` | ✅ |
| **`hw_mode` reported on `/status`** | `"rpi"` (`HARDWARE_MODE=rpi`) or `"sim"` | `"wokwi"` | ➖ value differs by design, schema identical |
| **Telemetry topic** | `lab/airquality/pi-01/telemetry` | `lab/airquality/pi-01/telemetry` | ✅ |
| **Status / LWT topic** | `lab/airquality/pi-01/status` (retained + LWT) | `lab/airquality/pi-01/status` (retained + LWT) | ✅ |
| **Command topic** | `lab/airquality/pi-01/cmd` | `lab/airquality/pi-01/cmd` | ✅ |
| **Ack topic** | `lab/airquality/pi-01/ack` | `lab/airquality/pi-01/ack` | ✅ |
| **Sim env topic** | `lab/airquality/pi-01/sim/env` | `lab/airquality/pi-01/sim/env` | ✅ |
| **QoS** | `1` on every topic | `1` on every topic | ✅ |
| **Telemetry schema** | `ts, pm25, dust_v, temp_c, humidity, occupied, fan_pct, relay, led, buzzer, mode, aqi_state, current_ma, uptime_s, fault` | Same 15 keys, same types | ✅ |
| **Dust calibration** | `dust_voltage_to_pm25()` in `pi_node/config.py` | Same formula in `sketch.ino` | ✅ |
| **Calibration formula** | `pm25 = clamp((dust_v - 0.6) / 0.005, 0.0, 500.0)` | `pm25 = clamp((dust_v - 0.6) / 0.005, 0.0, 500.0)` | ✅ |
| **Zero-dust baseline** | `DUST_V0 = 0.6` V | `DUST_V0 = 0.6` V | ✅ |
| **Sensitivity** | `0.005` V per µg/m³ (0.5 V per 100 µg/m³) | `0.005` V per µg/m³ | ✅ |
| **Sensing period** | `SAMPLE_INTERVAL_S = 2.0` | `2000 ms` loop period | ✅ |
| **AQI levels** | `GOOD`, `MODERATE`, `POOR` | `GOOD`, `MODERATE`, `POOR` | ✅ |
| **Hysteresis owner** | Backend `AQIRulesEngine` (authoritative) + local failsafe copy | Backend `AQIRulesEngine` (authoritative) + local failsafe copy | ✅ |
| **PIR Eco window** | `OCCUPANCY_TIMEOUT_S = 60` | `60 s` | ✅ |
| **Override TTL** | `OVERRIDE_DEFAULT_DURATION_S = 120` | `120 s` | ✅ |
| **Local button behaviour** | `force_on` ⇄ `auto` on `D22` | `force_on` ⇄ `auto` on `GPIO32` | ✅ |
| **Offline failsafe** | `15 s`, `mode: "failsafe"` | `15 s`, `mode: "failsafe"` | ✅ |
| **MQTT auth user** | `MQTT_PI_USER=pi_node` | `pi_node` | ✅ |
| **Broker ACLs** | `mosquitto/config/acl.conf` | Same file, same rules | ✅ |
| **Backend code** | `backend/` | `backend/` | ✅ **unchanged** |
| **Dashboard** | `http://localhost:8080` | `http://localhost:8080` | ✅ |

### 2.2 Frozen topics and payloads (`DEVICE_ID=pi-01`)

| Topic | Direction | QoS | Retain | Payload shape |
| :--- | :--- | :---: | :---: | :--- |
| `lab/airquality/pi-01/telemetry` | Node → Backend | 1 | false | `{ts, pm25, dust_v, temp_c, humidity, occupied, fan_pct, relay, led, buzzer, mode, aqi_state, current_ma, uptime_s, fault}` |
| `lab/airquality/pi-01/status` | Node → Backend | 1 | **true** | `{online, hw_mode, uptime_s, ts}` — retained birth plus broker LWT `online: false` |
| `lab/airquality/pi-01/cmd` | Backend → Node | 1 | false | `{cmd_id, ts, aqi_state, fan_pct, relay, led, buzzer, mode, source}` |
| `lab/airquality/pi-01/ack` | Node → Backend | 1 | false | `{cmd_id, applied, latency_ms, ts}` |
| `lab/airquality/pi-01/sim/env` | Backend → Node (sim) | 1 | false | `{preset, pm25_injection, humidity_target, temp_target, occupied, fault, button_press}` |

Because the topic paths and payload keys are identical, the backend's `_on_message()` router (`msg.topic.split("/")` → `device_id`, `subtopic`) cannot tell the two editions apart. **No backend change is needed to run either edition, or both at once on different device IDs.**

### 2.3 The calibration formula, exactly

Both editions convert the Sharp GP2Y1010 analog output into particulate mass concentration with the same linear transfer function:

$$\text{PM2.5} = \text{clamp}\!\left(\frac{\text{dust\_v} - 0.6}{0.005},\; 0.0,\; 500.0\right)\ \mu\text{g/m}^3$$

| Term | Value | Meaning |
| :--- | :--- | :--- |
| `dust_v` | `0.0 – 3.3` V (Wokwi potentiometer) / `0.0 – 5.0` V (HAT ADC) | Measured `V0` output voltage |
| `V0` | `0.6` V | Clean-air baseline, `DUST_V0` in `pi_node/config.py` |
| Sensitivity | `0.005` V per µg/m³ | Sharp linear slope, `0.5 V` per `100 µg/m³` |
| Clamp | `[0.0, 500.0]` | Rejects negative and physically implausible spikes |

**Worked example:** `dust_v = 1.023 V` → `(1.023 − 0.6) / 0.005 = 84.6 µg/m³`. `dust_v = 0.55 V` → negative → clamped to `0.0 µg/m³`.

### 2.4 Identical control timing

| Timing constant | Value | Where enforced |
| :--- | :--- | :--- |
| Sensing + publish loop | `2.0 s` | `SAMPLE_INTERVAL_S` / `sketch.ino` loop |
| PIR unoccupied window before Eco | `60 s` | `OCCUPANCY_TIMEOUT_S` / backend `occupancy_timeout_s` |
| Manual / button override TTL | `120 s` | `OVERRIDE_DEFAULT_DURATION_S` / backend `override_default_duration_s` |
| Offline disconnect before failsafe | `15 s` | `OFFLINE_FAILSAFE_TIMEOUT_S` / sketch constant |
| MQTT keepalive (native Pi) | `30 s` | `pi_node/main.py` `connect_async(keepalive=30)` |

### 2.5 The 15 s offline local failsafe

When the node cannot reach the broker for more than `15 s`, both editions keep ventilating the room **without the backend**:

```mermaid
stateDiagram-v2
    [*] --> Online
    Online --> Disconnected : MQTT link lost
    Disconnected --> Disconnected : less than 15 s, retry CONNECT
    Disconnected --> Failsafe : 15 s elapsed
    Failsafe --> Failsafe : local PM2.5 / humidity / temp hysteresis
    Failsafe --> Online : broker reconnected
    state Failsafe {
        [*] --> LocalRule
        LocalRule : mode = failsafe
        LocalRule : POOR means fan 100, relay ON, led red, buzzer if occupied
        LocalRule : MODERATE occupied means fan 60, relay ON, led yellow
        LocalRule : MODERATE unoccupied means fan 35, relay OFF, led yellow
        LocalRule : GOOD means fan 0, relay OFF, led green
    }
```

On reconnect the node re-publishes its retained `status` birth message (`online: true`) and yields actuation authority back to inbound `/cmd`. This is the behaviour implemented by `AeroPulseNode._evaluate_offline_failsafe()` in `pi_node/main.py` and mirrored in `sketch.ino`.

---

## 3. Wokwi ESP32 DevKitC V4 Pin-by-Pin Wiring Guide

Board part: **`board-esp32-devkit-c-v4`** (ESP32-WROOM-32 DevKitC V4). This pin map is **locked in and verified** against the ESP32 GPIO capability table.

### 3.1 Complete Wokwi pin map

| # | Wokwi part (`type`) | Part pins → ESP32 pin | Direction | Function in AeroPulse | Physical analogue |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | **`wokwi-potentiometer`** | `VCC`→`3V3`, `GND`→`GND`, `SIG`→`GPIO34` | Analog in | Simulated Sharp GP2Y1010 `V0`, `0–3.3 V` | `A0` HAT ADC channel |
| 2 | **`wokwi-led`** (yellow + 220 Ω) | `A`→`GPIO17`, `C`→`GND` | Digital out | 280 µs IR LED pulse *indicator* | `D17` GP2Y1010 LED drive |
| 3 | **`wokwi-dht22`** | `VCC`→`3V3`, `GND`→`GND`, `SDA`→`GPIO4` | Digital bidir | Temperature & humidity | `DHT11` on `D04` |
| 4 | **`wokwi-pir-motion-sensor`** | `VCC`→`5V`, `GND`→`GND`, `OUT`→`GPIO35` | Digital in | PIR occupancy | `PIR` on `D27` |
| 5 | **`wokwi-pushbutton`** | `1.l`→`GPIO32`, `2.r`→`GND` | Digital in, `INPUT_PULLUP` | Local override toggle | `SWITCH` on `D22` |
| 6 | **`wokwi-led`** (cyan/green + 220 Ω) | `A`→`GPIO18`, `C`→`GND` | PWM out | Fan speed brightness indicator `0–100 %` | `MOTOR` `DC_A` HW PWM |
| 7 | **`wokwi-servo`** | `V+`→`5V`, `GND`→`GND`, `PWM`→`GPIO13` | PWM out | Ventilation damper `0°–180°` = `0–100 %` | `MOTOR` `DC_A` / `DC_B` |
| 8 | **`wokwi-relay-module`** | `VCC`→`5V`, `GND`→`GND`, `IN`→`GPIO23` | Digital out | 5 V exhaust relay | `SRD-05VDC-SL-C` on `D24` |
| 9 | **`wokwi-buzzer`** | `1`→`GND`, `2`→`GPIO14` | PWM out (`tone()`) | Audible alarm | `BUZZER` on `D12` |
| 10 | **`wokwi-rgb-led`** (`common: "cathode"`) | `R`→`GPIO25` + 220 Ω, `G`→`GPIO26` + 220 Ω, `B`→`GPIO27` + 220 Ω, `COM`→`GND` | Digital out | AQI + override status LED | `LD1` on `D05`/`D06`/`D13` |
| 11 | **`wokwi-lcd1602`** (`pins: "i2c"`, `0x27`) | `VCC`→`5V`, `GND`→`GND`, `SDA`→`GPIO21`, `SCL`→`GPIO22` | I2C | Live edge telemetry display | none (new capability) |

### 3.2 Wokwi part reference — exact pin names and attributes

Pin names must match exactly in `diagram.json` connections (`"partId:pinName"`). All names below are verified from the official Wokwi part reference pages.

| Part `type` | Valid pin names | Attributes |
| :--- | :--- | :--- |
| `wokwi-potentiometer` | `GND`, `SIG`, `VCC` | `value` (`"0"`–`"1023"`, default `"0"`) |
| `wokwi-led` | `A` (anode), `C` (cathode) | `color` (e.g. `"yellow"`, `"cyan"`, `"limegreen"`) |
| `wokwi-dht22` | `VCC`, `SDA`, `NC`, `GND` | `temperature` (default `"24"`), `humidity` (default `"40"`) |
| `wokwi-pir-motion-sensor` | `GND`, `OUT`, `VCC` | `delayTime` (default `"5"`), `inhibitTime` (default `"1.2"`), `retrigger` |
| `wokwi-pushbutton` | `1.l`, `1.r`, `2.l`, `2.r` | `color` |
| `wokwi-servo` | `PWM`, `V+`, `GND` | `horn` (`"single"`/`"double"`/`"cross"`), `hornColor` |
| `wokwi-relay-module` | `VCC`, `GND`, `IN`, `NC`, `COM`, `NO` | `transistor` (`"npn"` active-low model default, `"pnp"` inverted) |
| `wokwi-buzzer` | `1` (negative), `2` (positive) | `volume` (`"0.01"`–`"1.0"`), `mode` (`"smooth"`/`"accurate"`) |
| `wokwi-rgb-led` | `R`, `G`, `B`, `COM` | `common` (`"anode"` default or `"cathode"`) |
| `wokwi-resistor` | `1`, `2` (either orientation) | `value` in ohms (`"220"` for every LED here) |
| `wokwi-lcd1602` | I2C mode: `GND`, `VCC`, `SDA`, `SCL` | `pins: "i2c"`, `i2cAddress` (`"0x27"` default), `color`, `background`, `variant` |

> **Relay polarity note (verified):** the Wokwi relay module's default `transistor: "npn"` model closes `COM`→`NC` when `IN` is *high or disconnected* and `COM`→`NO` when `IN` is *low*. AeroPulse firmware treats the relay as **active-HIGH** (`RELAY_ACTIVE_HIGH=true`). To make the visual relay indicator track the firmware's `relay` boolean correctly, set `"transistor": "pnp"` in `diagram.json`. If the indicator looks inverted, this attribute is the first thing to check — the electrical state in the model, not the MQTT payload, is what appears wrong.

### 3.3 The actual `diagram.json`

The tracked file [`wokwi/diagram.json`](../wokwi/diagram.json) is shown below in compact form. Connection entries follow the documented `["source:pin", "target:pin", "wireColor", ["routing"]]` format; IDs are unique and every pin name matches the Wokwi part reference.

```json
{
  "version": 1,
  "editor": "wokwi",
  "parts": [
    {"type": "board-esp32-devkit-c-v4", "id": "esp", "top": 0, "left": 0, "attrs": {}},
    {"type": "wokwi-dht22", "id": "dht", "top": -200, "left": -140, "attrs": {"temperature": "23.5", "humidity": "46"}},
    {"type": "wokwi-potentiometer", "id": "pot_dust", "top": -60, "left": -260, "attrs": {"value": "205"}},
    {"type": "wokwi-led", "id": "led_dust_ir", "top": 40, "left": -220, "attrs": {"color": "yellow", "label": "Dust IR"}},
    {"type": "wokwi-resistor", "id": "r_dust", "top": 85, "left": -170, "attrs": {"value": "220"}},
    {"type": "wokwi-pir-motion-sensor", "id": "pir", "top": 140, "left": -290, "attrs": {}},
    {"type": "wokwi-pushbutton", "id": "btn_override", "top": 290, "left": -250, "attrs": {"color": "blue", "label": "D22 Override"}},
    {"type": "wokwi-rgb-led", "id": "rgb", "top": 280, "left": 10, "attrs": {"common": "cathode"}},
    {"type": "wokwi-resistor", "id": "r_r", "top": 235, "left": -60, "attrs": {"value": "220"}},
    {"type": "wokwi-resistor", "id": "r_g", "top": 235, "left": 0, "attrs": {"value": "220"}},
    {"type": "wokwi-resistor", "id": "r_b", "top": 235, "left": 60, "attrs": {"value": "220"}},
    {"type": "wokwi-lcd1602", "id": "lcd", "top": -230, "left": 160, "attrs": {"pins": "i2c"}},
    {"type": "wokwi-led", "id": "led_fan", "top": -40, "left": 240, "attrs": {"color": "cyan", "label": "Fan PWM"}},
    {"type": "wokwi-resistor", "id": "r_fan", "top": 10, "left": 180, "attrs": {"value": "220"}},
    {"type": "wokwi-servo", "id": "servo_fan", "top": 70, "left": 220, "attrs": {}},
    {"type": "wokwi-relay-module", "id": "relay", "top": 200, "left": 220, "attrs": {}},
    {"type": "wokwi-buzzer", "id": "buzzer", "top": 310, "left": 230, "attrs": {}}
  ],
  "connections": [
    ["esp:TX", "$serialMonitor:RX", "", []],
    ["esp:RX", "$serialMonitor:TX", "", []],
    ["pot_dust:VCC", "esp:3V3", "red", ["v0"]],
    ["pot_dust:GND", "esp:GND.1", "black", ["v0"]],
    ["pot_dust:SIG", "esp:34", "orange", ["v0"]],
    ["esp:17", "r_dust:1", "gold", ["v0"]],
    ["r_dust:2", "led_dust_ir:A", "gold", ["v0"]],
    ["led_dust_ir:C", "esp:GND.1", "black", ["v0"]],
    ["dht:VCC", "esp:3V3", "red", ["v0"]],
    ["dht:GND", "esp:GND.1", "black", ["v0"]],
    ["dht:SDA", "esp:4", "green", ["v0"]],
    ["pir:VCC", "esp:5V", "red", ["v0"]],
    ["pir:GND", "esp:GND.2", "black", ["v0"]],
    ["pir:OUT", "esp:35", "purple", ["v0"]],
    ["btn_override:1.l", "esp:32", "blue", ["v0"]],
    ["btn_override:2.r", "esp:GND.1", "black", ["v0"]],
    ["esp:25", "r_r:1", "red", ["v0"]],
    ["r_r:2", "rgb:R", "red", ["v0"]],
    ["esp:26", "r_g:1", "green", ["v0"]],
    ["r_g:2", "rgb:G", "green", ["v0"]],
    ["esp:27", "r_b:1", "blue", ["v0"]],
    ["r_b:2", "rgb:B", "blue", ["v0"]],
    ["rgb:COM", "esp:GND.1", "black", ["v0"]],
    ["lcd:VCC", "esp:5V", "red", ["v0"]],
    ["lcd:GND", "esp:GND.3", "black", ["v0"]],
    ["lcd:SDA", "esp:21", "cyan", ["v0"]],
    ["lcd:SCL", "esp:22", "magenta", ["v0"]],
    ["esp:18", "r_fan:1", "cyan", ["v0"]],
    ["r_fan:2", "led_fan:A", "cyan", ["v0"]],
    ["led_fan:C", "esp:GND.3", "black", ["v0"]],
    ["servo_fan:V+", "esp:5V", "red", ["v0"]],
    ["servo_fan:GND", "esp:GND.3", "black", ["v0"]],
    ["servo_fan:PWM", "esp:13", "orange", ["v0"]],
    ["relay:VCC", "esp:5V", "red", ["v0"]],
    ["relay:GND", "esp:GND.2", "black", ["v0"]],
    ["relay:IN", "esp:23", "yellow", ["v0"]],
    ["buzzer:1", "esp:GND.2", "black", ["v0"]],
    ["buzzer:2", "esp:14", "pink", ["v0"]]
  ],
  "dependencies": {}
}
```

Notes on the file as shipped:

- The three 220 Ω current-limit resistors are explicit `wokwi-resistor` parts (`r_dust`, `r_fan`, `r_r`/`r_g`/`r_b`) wired between the GPIO and the LED anode, so the schematic shows real series resistance rather than an implicit assumption.
- `esp:GND.1`, `esp:GND.2`, `esp:GND.3` are distinct ground pins on the DevKitC symbol; all are the same net.
- The relay module ships with no `transistor` attribute, i.e. the Wokwi default `npn` model. See the relay polarity note above if its indicator appears inverted relative to `relay: true`.
- Validate before running with `wokwi-cli lint`.

### 3.4 Why `GPIO34` — ADC1 is mandatory, ADC2 is unusable with Wi-Fi

This is the single most important electrical decision in the Wokwi map, and it is verified directly from Espressif documentation.

The ESP32 integrates two SAR ADCs. **ADC2 is shared with the Wi-Fi radio.** While Wi-Fi is active, the Wi-Fi driver owns ADC2, so `adc2_get_raw()` blocks or returns invalid data. Since AeroPulse *must* hold a live MQTT connection, **any analog input on ADC2 is unusable in production**.

| ADC | Channels | GPIOs | Usable with Wi-Fi? |
| :--- | :--- | :--- | :--- |
| **ADC1** | 8 | `GPIO32`–`GPIO39` | ✅ **Yes — the only safe choice** |
| ADC2 | 10 | `GPIO0`, `GPIO2`, `GPIO4`, `GPIO12`–`GPIO15`, `GPIO25`–`GPIO27` | ❌ No — owned by the Wi-Fi driver |

`GPIO34` is `ADC1_CH6` — exactly what the dust-voltage reading needs. The complementary truth also matters: `GPIO34`, `GPIO35`, `GPIO36`, `GPIO39` are **input-only** (`GPI` in the Espressif table, no software pull-up/pull-down), which is why:

- `GPIO34` carries the potentiometer `SIG` (an input — perfect),
- `GPIO35` carries the PIR `OUT` (an input — perfect),
- the **pushbutton** must *not* use `GPIO34/35`, because `INPUT_PULLUP` is unavailable on input-only pins. It uses `GPIO32` (`ADC1_CH4`) as a plain digital input with `INPUT_PULLUP` instead.

### 3.5 Why the flash, strapping, and serial pins are avoided

| Pin group | GPIOs | Why it is excluded |
| :--- | :--- | :--- |
| **SPI flash** | `GPIO6`, `GPIO7`, `GPIO8`, `GPIO9`, `GPIO10`, `GPIO11` | Wired to the on-module flash (and PSRAM on WROVER modules). Driving them crashes the chip. |
| **Strapping** | `GPIO0`, `GPIO2`, `GPIO12`, `GPIO15` | Sampled at reset to select boot mode / flash voltage. A sensor pulling them at boot can prevent the device from starting. `GPIO12` (MTDI) is especially dangerous — it selects the flash regulator voltage. |
| **Serial / flashing** | `GPIO1` (`TXD0`), `GPIO3` (`RXD0`) | Used by the USB-UART bridge for flashing and the Wokwi serial monitor. |
| **JTAG** | `GPIO12`–`GPIO15` | Used as JTAG in debug builds; acceptable as plain digital I/O when not debugging, which is why `GPIO13` and `GPIO14` are permitted for the servo and buzzer. |

The chosen outputs (`13`, `14`, `17`, `18`, `23`, `25`, `26`, `27`, `21`, `22`) are all safe, general-purpose, non-strapping, non-flash pins.

### 3.6 Power-rail notes for the Wokwi map

- The DevKitC `3V3` rail feeds the potentiometer and the DHT22 — both are 3.3 V parts.
- The `5V` rail feeds the PIR, servo `V+`, relay module `VCC`, and the LCD1602 `VCC` — matching the physical HAT, where those four modules also run on `5V`.
- Every module's `GND` returns to a DevKitC `GND` pin. **One common ground** is what makes the relay, servo, and buzzer behave.
- 220 Ω series resistors on all four LEDs (yellow IR-pulse indicator, cyan fan indicator, and R/G/B) limit current and keep the Wokwi tint realistic.

---

## 4. Physical Raspberry Pi + Hanback HAT Pin-by-Pin Wiring Guide

The physical edition is the reference implementation. `pi_node/config.py` holds every pin as a named constant; the table below maps those constants to HAT silkscreen labels and 40-pin physical positions.

### 4.1 BCM / physical pin table

| AeroPulse function | `pi_node/config.py` constant | BCM | HAT label | 40-pin physical | Module silkscreen pins |
| :--- | :--- | :---: | :---: | :---: | :--- |
| Dust ADC channel | `PIN_DUST_ADC_CH = 0` | — | `A0` (`V`/`G`/`S`) | HAT ADC header | `V0`→`S`, `VCC`→`V` (5 V), `GND`→`G` |
| Dust IR LED pulse | `PIN_DUST_LED = 17` | `GPIO17` | `D17` | Pin 11 | `LED`→`D17` |
| Temperature & humidity | `PIN_DHT11 = 4` | `GPIO4` | `D04` | Pin 7 | `VCC`→`3V3`, `GND`→`GND`, `DHT11`→`D04` |
| PIR occupancy | `PIN_PIR = 27` | `GPIO27` | `D27` | Pin 13 | `VCC`→`5V`, `GND`→`GND`, `PIR`→`D27` |
| Local push button | `PIN_BUTTON = 22` | `GPIO22` | `D22` | Pin 15 | `VCC`→`3V3`, `GND`→`GND`, `SW`→`D22` |
| Fan PWM speed | `PIN_FAN_PWM = 18` | `GPIO18` | `D18` | Pin 12 | `DC_A`→`D18` |
| Fan direction | `PIN_FAN_DIR = 23` | `GPIO23` | `D23` | Pin 16 | `DC_B`→`D23` |
| 5 V exhaust relay | `PIN_RELAY = 24` | `GPIO24` | `D24` | Pin 18 | `VCC`→`5V`, `GND`→`GND`, `RELAY`→`D24` |
| Audible alarm | `PIN_BUZZER = 12` | `GPIO12` | `D12` | Pin 32 | `VCC`→`3V3`, `GND`→`GND`, `BUZZER`→`D12` |
| RGB status — red | `PIN_RGB_R = 5` | `GPIO5` | `D05` | Pin 29 | `R`→`D05` |
| RGB status — green | `PIN_RGB_G = 6` | `GPIO6` | `D06` | Pin 31 | `G`→`D06` |
| RGB status — blue | `PIN_RGB_B = 13` | `GPIO13` | `D13` | Pin 33 | `B`→`D13` |

> The fan's `VCC`/`GND` and the relay's `VCC`/`GND` come from the HAT center `5V`/`GND` power strips. The `MOTOR` module carries its own H-bridge driver, so `DC_A`/`DC_B` are logic-level control inputs, not motor power.

### 4.2 Reserved bus pins — never assign a module

| BCM pins | Hardware function | HAT subsystem | Policy |
| :--- | :--- | :--- | :--- |
| `D00`, `D01` | `ID_SD` / `ID_SC` | HAT ID EEPROM auto-probe | **FORBIDDEN** |
| `D02`, `D03` | `I2C1` `SDA` / `SCL` | Bottom `I2C` header, optional `ADS7828` ADC at `0x48`, future NDIR CO₂/VOC | **RESERVED** |
| `D07`–`D11` | `SPI0` `CE1`/`CE0`/`MISO`/`MOSI`/`SCLK` | Bottom `SPI` header and the onboard `MCP3208` ADC (`/dev/spidev0.0`) that reads `A0` | **RESERVED** |
| `D14`, `D15` | `UART0` `TXD` / `RXD` | Serial console and flashing | **FORBIDDEN** |

### 4.3 Mandatory 3.3 V CMOS GPIO safety warning

> ⚠️ **Raspberry Pi BCM GPIO signal pins (`D00`–`D27`) are strictly 3.3 V CMOS logic and are NOT 5 V tolerant.** Feeding a 5 V signal into any GPIO input (`D04`, `D22`, `D27`, …) can permanently destroy the SoC. The `PIR` module is powered from `5V` but its `PIR` output must be measured with a multimeter and confirmed to sit at `~3.3 V` HIGH before it is connected to `D27`. If a module outputs `5 V` logic, add HAT conditioning or a resistor divider first.

Additional mandatory rules:

1. **Power off before wiring.** Slide HAT `SW1` to **OFF** and unplug the `5V DC` barrel jack before inserting, removing, or moving any jumper.
2. **No 220 V AC on the kit relay.** The `SRD-05VDC-SL-C` screw terminals (`NO`/`COM`/`NC`) must only switch dry-contact or low-voltage DC loads (`≤ 12–24 V`). Never wire mains AC to an exposed kit relay.
3. **Verify `LED2` (`PWR`) after power-on.** If it dims or polyfuse `F1` warms, switch `SW1` **OFF** immediately and look for a `VCC`/`GND` short.
4. **Keep `I2C1` free.** `D02`/`D03` stay reserved for future expansion and for the optional `ADS7828` ADC path.

### 4.4 The 280 µs dust-sensor timing (physical only)

`RPiAdapter._sample_dust_sensor()` drives `D17` and samples `A0` with the datasheet timing, three samples averaged per `2.0 s` cycle:

| Phase | Duration | Action |
| :--- | :--- | :--- |
| LED ON settle | `280 µs` | `dust_led.on()`, wait for the optical pulse to stabilise |
| ADC sample | instantaneous | Read HAT ADC channel `0`, convert to volts |
| Hold | `40 µs` | Total ON pulse = `320 µs` |
| LED OFF recovery | `9,680 µs` | Completes the `10,000 µs` cycle |

If the averaged voltage is `≤ 0.02 V` or `≥ 4.95 V`, the adapter reports `fault = "adc_out_of_range"` instead of publishing a bogus concentration, and keeps the last known-good value. The Wokwi potentiometer simulates the *result* of this pipeline (`0–3.3 V` → `pm25`), which is why the yellow `GPIO17` LED exists purely as a visual pulse indicator.

---

## 5. Backend, Mosquitto, Nginx & Tunnel Explained

### 5.1 FastAPI endpoints (`backend/app.py`)

All endpoints live on port `8080` (`BACKEND_PORT`). They are the frozen contract between backend and frontend.

| Endpoint | Method | Purpose | Key implementation detail |
| :--- | :--- | :--- | :--- |
| `/` | `GET` | Serves the 3-tab UI | `FileResponse(STATIC_DIR / "index.html")` |
| `/api/health` | `GET` | Broker + node health | Returns `status`, `device_id`, `mqtt_connected`, `broker_connected`, `pi_online`, `online`, `hw_mode`, `uptime_s`, `msg_count`, `avg_latency_ms` |
| `/api/state` | `GET` | Full snapshot | `device_id`, `online`, `hw_mode`, `telemetry`, `aqi_state`, `eco_active`, `eco_mode`, `override`, `pi_status`, `alerts`, `recent_alerts`, `mqtt_frames`, `health` |
| `/api/history?limit=120` | `GET` | Time series for charts | `Query(ge=1, le=5000)`, returned oldest → newest as `{count, items}` |
| `/api/export/csv` | `GET` | CSV download | `text/csv`, `Content-Disposition: attachment; filename="aeropulse_telemetry.csv"` |
| `/api/override` | `POST` | Manual override | Body `{mode, duration_s?}`; `mode` ∈ `auto`, `force_on`, `force_off`, `silence_buzzer`; `duration_s` `1–3600`; publishes `/cmd` immediately |
| `/api/sim/env` | `POST` | Slider environment control | Body subset of `pm25_injection` (`0–500`), `humidity_target` (`0–100`), `temp_target` (`-10–80`), `occupied`, `fault`; publishes `/sim/env` |
| `/api/sim/preset` | `POST` | One-click scenario | `preset` ∈ `normal`, `soldering_spike`, `humid_crowded`, `empty_eco`, `sensor_fault` |
| `/api/sim/button` | `POST` | Virtual `D22` press | Publishes `{button_press: true}` then toggles override: `auto` if one is active, else `silence_buzzer` in occupied `POOR`, else `force_on` |
| `/ws/live` | `WS` | Live push stream | Sends `{type: "state", payload: …}` on connect; then `telemetry`, `alert`, `mqtt_frame`, `status` frames; answers `ping` with `pong` |

**`/ws/live` event envelope:** every frame is `{"type": "<event>", "payload": {…}}` where `type` is one of `telemetry`, `alert`, `mqtt_frame`, `status`. The `mqtt_frame` inspector keeps the last **40** frames in a `deque(maxlen=40)`.

**Downlink publish rule (important for verification):** the backend only publishes `/cmd` when the target tuple `(fan_pct, relay, led, buzzer, mode, aqi_state)` differs from the last published tuple, **or** when the node's reported `fan_pct` has drifted from the decided value. This is why telemetry on every tick does not produce a `/cmd` on every tick.

### 5.2 SQLite persistence (`backend/database.py`)

Thread-safe single connection with `PRAGMA journal_mode=WAL` and `PRAGMA synchronous=NORMAL`, guarded by a `threading.Lock`.

| Table | Columns | Purpose |
| :--- | :--- | :--- |
| `telemetry` | `id, ts, device_id, pm25, dust_v, temp_c, humidity, occupied, fan_pct, relay, led, buzzer, mode, aqi_state, current_ma, uptime_s, fault` | Full time series, indexed on `ts` |
| `actuator_events` | `id, ts, cmd_id UNIQUE, source, aqi_state, fan_pct, relay, led, buzzer, mode, latency_ms` | Downlink command audit; `cmd_id` upsert lets `/ack` fill in `latency_ms` |
| `alerts` | `id, ts, severity, title, message, aqi_state` | AQI escalations, Eco activation, sensor faults |

`get_stats()` returns `msg_count` (total telemetry rows) and `avg_latency_ms` (average of the newest 50 non-null latencies). Path resolution: `DB_PATH` env var, else `/app/data/aeropulse.db`, else a temp-dir fallback so local runs never crash.

### 5.3 3-level AQI Rules Engine (`backend/rules_engine.py`)

**Entry conditions use ANY (any one sensor crosses); exit conditions use ALL (every sensor must recover).** That asymmetry is the hysteresis.

| State | Entry (ANY) | Exit (ALL) | LED | Occupied | Unoccupied ≥ 60 s (Eco) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`GOOD`** | default | — | `green` | fan `0`, relay `OFF`, buzzer `OFF` | same |
| **`MODERATE`** | PM2.5 `≥ 35`, humidity `≥ 65`, temp `≥ 28` | PM2.5 `≤ 28` **AND** humidity `≤ 58` **AND** temp `≤ 26` → `GOOD` | `yellow` | fan `60`, relay `ON`, buzzer `OFF` | fan `35`, relay `OFF`, buzzer `OFF` |
| **`POOR`** | PM2.5 `≥ 75`, humidity `≥ 75`, temp `≥ 32` | PM2.5 `≤ 65` **AND** humidity `≤ 68` **AND** temp `≤ 30` → `MODERATE` | `red` | fan `100`, relay `ON`, buzzer `ON` | fan `100`, relay `ON`, buzzer `OFF` |

| Config key | Default | Deadband span |
| :--- | :--- | :--- |
| `PM25_MODERATE_ON` / `PM25_MODERATE_OFF` | `35.0` / `28.0` µg/m³ | `7.0` |
| `PM25_POOR_ON` / `PM25_POOR_OFF` | `75.0` / `65.0` µg/m³ | `10.0` |
| `HUMIDITY_MODERATE_ON` / `HUMIDITY_MODERATE_OFF` | `65.0` / `58.0` %RH | `7.0` |
| `HUMIDITY_POOR_ON` / `HUMIDITY_POOR_OFF` | `75.0` / `68.0` %RH | `7.0` |
| `TEMP_MODERATE_ON` / `TEMP_MODERATE_OFF` | `28.0` / `26.0` °C | `2.0` |
| `TEMP_POOR_ON` / `TEMP_POOR_OFF` | `32.0` / `30.0` °C | `2.0` |
| `OCCUPANCY_TIMEOUT_S` | `60` s | Eco trigger delay |
| `OVERRIDE_DEFAULT_DURATION_S` | `120` s | Override TTL |

**Transition semantics:** `GOOD → POOR` happens in one tick on a soldering spike. De-escalation is stepped: `POOR → MODERATE → GOOD`, never `POOR → GOOD` directly, so residual fumes keep being exhausted.

**Override matrix:**

| Mode | fan | relay | LED | buzzer | `source` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `auto` | FSM | FSM | `green`/`yellow`/`red` | FSM | `rules` |
| `force_on` | `100` | `ON` | `blue` | `OFF` | `manual_override` |
| `force_off` | `0` | `OFF` | `blue` | `OFF` | `manual_override` |
| `silence_buzzer` | FSM | FSM | true AQI colour | `OFF` | `manual_override` |

Every non-`auto` mode carries an `expires_at` deadline. `_expire_override_if_needed()` silently drops the override back to `auto` on the first evaluation after expiry, which is why an operator can never leave an active lab unventilated.

**Alerts generated:** `GOOD → MODERATE` (`warning`), any `→ POOR` (`critical`), `POOR → GOOD` (`info`), Eco activation (`info`), and a new sensor `fault` (`warning`, only on change).

### 5.4 Mosquitto security architecture — two listeners, one policy

AeroPulse runs **two independent listeners** that share the same authentication and authorization policy.

| Listener | Config file | Protocol | Exposed to | Used by |
| :--- | :--- | :--- | :--- | :--- |
| `8883` | `mosquitto/config/mosquitto.conf` | MQTT over **TLS 1.2/1.3** | host `8883` | FastAPI `backend` service, native `pi_node` |
| `9001` | `wokwi/mosquitto-wokwi.conf` | MQTT over **WebSockets** (plain `ws` inside the Docker network) | **not published on the host** — only reachable through `nginx` | Wokwi ESP32, via `wss://…/mqtt` |

`compose.wokwi.yaml` overlays the broker volume so `mosquitto-wokwi.conf` replaces `mosquitto.config` **inside the container only**. The tracked `mosquitto/config/mosquitto.conf` is untouched, so the physical deployment never sees a WebSockets port.

Shared policy, enforced on **both** listeners because `allow_anonymous`, `password_file`, and `acl_file` are global settings:

| Control | Value | Effect |
| :--- | :--- | :--- |
| `allow_anonymous false` | — | No unauthenticated client can connect on `8883` or `9001` |
| `password_file /mosquitto/config/passwd` | `PBKDF2-SHA512` (`$7$101$…`) written by `scripts/setup.py` | Non-default, randomly generated credentials, never committed |
| `acl_file /mosquitto/config/acl.conf` | Per-user least privilege | `pi_node` can only write `telemetry`/`status`/`ack` and read `cmd`/`sim/env` |
| `persistence false` | — | Ephemeral broker state; retained `/status` lives in memory |
| `log_dest stdout` | `error`, `warning`, `notice` | Structured Docker logs |

The ACL file is what makes the Wokwi bridge safe: even though port `9001` is reachable through a public tunnel, a Wokwi node authenticated as `pi_node` **still cannot publish to `/cmd` or `/sim/env`** — it can only read them.

### 5.5 Why Wokwi needs Nginx + a Cloudflare Quick Tunnel

This is the crux of the networking design.

**Constraint 1 — Wokwi's public gateway is a cloud egress proxy.** Wokwi provides a virtual access point called `Wokwi-GUEST` (open, no password, channel 6) with full internet access through the **Public Gateway** in the cloud. That gateway delivers *outgoing TCP and UDP* only. It does **not** support incoming connections, port forwarding, local-network access, or ICMP. Arbitrary custom high TCP ports (the kind `ngrok tcp`, Pinggy, or a raw `localhost:9001` expose) are therefore not a reliable path — and the gateway explicitly monitors traffic and may throttle unusual usage.

**Constraint 2 — browsers cannot open raw TCP sockets.** The simulator runs in a browser sandbox, so everything must ride an HTTP-family transport. That means **WebSockets over TLS on port 443**.

The stack resolves both constraints at once:

```mermaid
flowchart LR
    ESP["ESP32 sketch.ino<br/>startMqttClient(MQTT_WSS_URI)"]
    CF["cloudflared container<br/>outbound-only QUIC to Cloudflare edge"]
    LT["localtunnel on host<br/>npx --yes localtunnel --port 8088"]
    NG["nginx:alpine<br/>:80 inside Docker network"]
    MQ["mosquitto<br/>:9001 protocol websockets"]
    BE["FastAPI backend<br/>:8080"]
    HOST["Host browser<br/>http://localhost:8080"]

    ESP -->|"primary WSS 443"| CF
    ESP -.->|"fallback WS 80 if TLS drops"| LT
    CF -->|"plain HTTP to nginx:80"| NG
    LT -->|"host 127.0.0.1:8088"| NG
    NG -->|"location /mqtt upgrade to 9001"| MQ
    NG -->|"location /ws/ upgrade to 8080"| BE
    NG -->|"location / proxy to 8080"| BE
    NG -->|"127.0.0.1:8088 mapped port"| HOST
    HOST -->|"http://localhost:8080 direct"| BE
```

| Component | Role | Why it is required |
| :--- | :--- | :--- |
| `nginx:alpine` | Path router + WebSocket upgrade terminator | Mosquitto's `:9001` has no TLS and no path routing. Nginx terminates the plain HTTP that `cloudflared` forwards, then upgrades `/mqtt` → `mosquitto:9001`. It also proxies `/ws/` and `/` → `backend:8080` so the **dashboard itself** is reachable through the same tunnel. |
| `cloudflare/cloudflared` | Public HTTPS/WSS ingress | `cloudflared tunnel --url http://nginx:80` opens an **outbound-only** QUIC connection and prints `https://<subdomain>.trycloudflare.com`. Cloudflare already holds a wildcard certificate for `*.trycloudflare.com`, so standard **TLS on 443** works with **no interstitial warning page**, no account, no DNS, and no open inbound port. |
| Nginx `map $http_upgrade $connection_upgrade` | Correct `Connection` header | WebSocket upgrades fail with `400`/`426` without an explicit `Upgrade` + `Connection` pair; the `map` sends `close` when there is no upgrade, and `upgrade` when there is. |
| `proxy_buffering off` + `proxy_read_timeout 3600s` | Long-lived streams | MQTT keepalive traffic must not be buffered or idle-closed; Nginx's default 60 s read timeout would kill a quiet MQTT session. |
| `127.0.0.1:8088:80` | Loopback-only debug port | Lets you verify Nginx locally (`curl http://127.0.0.1:8088/api/health`) before trusting the tunnel, without exposing another public port. |

### 5.6 The `wss://` URI, `startMqttClient()`, and TLS verification

AeroPulse's ESP32 node uses the ESP-IDF MQTT client (`esp_mqtt_client_config_t`) rather than the legacy `PubSubClient`, because `esp-mqtt` natively supports the `wss` scheme. A single function builds the client for whichever URI it is handed:

```cpp
static void startMqttClient(const char* brokerUri);
```

`setup()` calls `startMqttClient(MQTT_WSS_URI)`. The function derives `isTlsUri` from the `wss://` / `mqtts://` prefix and only attaches certificate verification when that is true, so the same code path serves both the primary TLS endpoint and the plain-`ws` fallback.

Verified facts from the Espressif `mqtt_client.h` and ESP-MQTT guide:

- `esp_mqtt_client_config_t::broker.address.uri` accepts `mqtt`, `mqtts`, `ws`, and `wss` schemes in the form `scheme://hostname:port/path`. `uri` takes precedence over `hostname`/`transport`/`port`.
- `MQTT_TRANSPORT_OVER_WSS` maps to `wss` and defaults to port `443`; `ws` defaults to port `80`. The WebSocket **path** comes from `broker.address.path` (or the path segment of `uri`) — this is how `/mqtt` reaches Nginx's `location /mqtt`.
- `broker.verification` decides identity checking. If neither `certificate` nor `crt_bundle_attach` is set, the broker is **not verified** — which is the documented ESP-IDF default and would let any certificate through. AeroPulse does **not** ship that default: `startMqttClient()` attaches `esp_crt_bundle_attach` whenever `MQTT_ROOT_CA` is `nullptr` **and** the URI is TLS, so the Cloudflare chain is validated against the ESP x509 bundle. Setting `MQTT_ROOT_CA` to a PEM pins the chain instead. `wokwi/secrets.h.example` ships `MQTT_ROOT_CA = nullptr`, i.e. bundle mode.
- `skip_cert_common_name_check` and a custom `common_name` exist but weaken TLS — treat them as debugging-only, never as the shipped configuration.
- `credentials.username` / `credentials.authentication.password` carry `MQTT_USER`/`MQTT_PASS` from `wokwi/secrets.h`.
- The client is configured with a generous network timeout so a slow emulated handshake is not mistaken for a hard failure:
  - ESP-IDF `>= 5.0`: `cfg.network.timeout_ms = 20000;`
  - older cores: `cfg.network_timeout_ms = 20000;`

The takeaway: `wss://<subdomain>.trycloudflare.com/mqtt` is a first-class, supported ESP-IDF transport, not a workaround.

### 5.7 Dual-URI fallback when the emulated TLS handshake drops

Wokwi emulates the ESP32 CPU, not the real silicon, and the emulated `mbedTLS` stack can lose the TLS handshake to Cloudflare's edge. The live failure signature is:

```text
[MQTT] Transport/TLS error
[MQTT] err_type=... tls_esp=... sock_errno=...
mbedtls_ssl_handshake returned -0x7280
```

`-0x7280` is `MBEDTLS_ERR_SSL_CONN_EOF`: the peer or the emulated transport closed the connection mid-handshake. It is intermittent and environmental, not a configuration error, and it does not indicate bad credentials — the broker was never reached. Since `esp-mqtt` would keep retrying the same failing TLS endpoint, `sketch.ino` switches transport instead, with a small deliberate fallback ladder.

**How it works**

1. `mqttEventHandler()` receives `MQTT_EVENT_ERROR`. If `!usingFallbackWs` **and** `strlen(MQTT_FALLBACK_WS_URI) > 0`, it sets the volatile flag `switchToFallbackWs = true`. An empty fallback string disables the feature entirely.
2. On the next `loop()` tick — never from the esp-mqtt task — the flag is consumed: the primary client is torn down with `esp_mqtt_client_stop(mqttClient)` then `esp_mqtt_client_destroy(mqttClient)`, the handle is nulled, and `startMqttClient(MQTT_FALLBACK_WS_URI)` brings up the plain-`ws` client.
3. `usingFallbackWs` latches `true` for the rest of the session, so a failing fallback cannot trigger an endless restart loop. A power cycle or re-run retries the primary first.

Serial output at the switch:

```text
[MQTT] Primary WSS failed in simulator -> switching to fallback WS tunnel
```

```mermaid
flowchart LR
    ESP["ESP32 sketch.ino<br/>startMqttClient(MQTT_WSS_URI)"]
    ERR{"MQTT_EVENT_ERROR<br/>and fallback configured?"}
    CF["cloudflared<br/>trycloudflare.com:443"]
    LT["npx --yes localtunnel --port 8088<br/>sub.loca.lt"]
    NG["nginx:alpine<br/>host 127.0.0.1:8088 to :80"]
    MQ["mosquitto<br/>:9001 websockets"]

    ESP -->|"primary wss"| CF
    CF --> NG
    ESP -->|"handshake -0x7280"| ERR
    ERR -->|"fallback"| LT
    LT --> NG
    NG -->|"location /mqtt"| MQ
```

**Primary vs fallback**

| Property | `MQTT_WSS_URI` (primary) | `MQTT_FALLBACK_WS_URI` (fallback) |
| :--- | :--- | :--- |
| Scheme / port | `wss://` on `443` | `ws://` on `80` |
| Tunnel | Cloudflare Quick Tunnel (`cloudflared`) | `localtunnel` (`npx --yes localtunnel --port 8088`) |
| Hostname shape | `<subdomain>.trycloudflare.com` | `<subdomain>.loca.lt` |
| TLS | Yes, verified via ESP x509 bundle | **No** — plain WebSocket on that hop |
| Trigger | Always attempted first | Only after `MQTT_EVENT_ERROR` on the primary |
| Broker auth | `pi_node` + `MQTT_PI_PASS` | **Identical** `pi_node` + `MQTT_PI_PASS` |
| Topics / ACLs | Frozen AeroPulse topics | **Identical** — same Mosquitto, same `acl_file` |
| Backend impact | none | none — the backend cannot tell which URI was used |

**Why `--port 8088`:** 8088 is the loopback-only port that `compose.wokwi.yaml` publishes for Nginx (`127.0.0.1:8088:80`). LocalTunnel therefore reaches the exact same Nginx `location /mqtt` that the Cloudflare tunnel reaches, and the request continues to `mosquitto:9001` unchanged. No extra container, port, or Mosquitto listener is required.

```bash
# host machine, alongside the running compose stack
npx --yes localtunnel --port 8088
```

The command prints a public hostname; the fallback URI is that hostname with the `/mqtt` path:

```text
MQTT_FALLBACK_WS_URI = "ws://<subdomain>.loca.lt/mqtt"
```

> ⚠️ **Fallback is a simulation-debugging path, not a production transport.** `ws://` is unencrypted, so `MQTT_PI_PASS` and telemetry cross that port-80 hop in the clear. Mosquitto still enforces `allow_anonymous false`, the PBKDF2 password file, and the least-privilege ACLs, so authorization is unchanged — only confidentiality on that leg is lost. Use it for a transient Wokwi session, and rotate credentials with `python3 scripts/setup.py --rotate` if that exposure matters. The primary `wss://` path remains the default and the one to demonstrate for R9.

---

## 6. Step-by-Step Runbook

### Step 0 — Prerequisites

- Python `3.10+`, Docker Engine with Compose v2.
- A Wokwi account (free tier is enough for `Wokwi-GUEST` plus the public gateway).
- No Cloudflare account is needed for a Quick Tunnel.

### Step 1 — Bootstrap local secrets, certs, and broker credentials

```bash
cd /path/to/aeropulse
python3 scripts/setup.py
```

This writes a gitignored `.env` with strong random `MQTT_PI_PASS` / `MQTT_BACKEND_PASS`, generates `certs/ca.crt`, `certs/ca.key`, `certs/server.crt`, `certs/server.key`, and writes `mosquitto/config/passwd` in PBKDF2-SHA512 (`$7$101$`) format. Run it only once; use `python3 scripts/setup.py --rotate` to deliberately rotate credentials.

### Step 2 — Stop the simulated Pi node

The Wokwi ESP32 replaces the containerised simulated Pi. Running both would fight over the same `pi-01` topics.

```bash
docker compose -f compose.yaml stop pi-node
```

### Step 3 — Start Mosquitto + Backend + Nginx + Tunnel

```bash
docker compose -f compose.yaml -f compose.wokwi.yaml up -d --force-recreate mosquitto backend nginx tunnel
```

`--force-recreate` is required for `mosquitto`, because its config volume changed and Docker will not re-mount it in place.

Verify each container is healthy:

```bash
docker compose -f compose.yaml -f compose.wokwi.yaml ps
curl -s http://localhost:8080/api/health
curl -s http://127.0.0.1:8088/api/health
```

Both `curl` calls should return JSON with `"status": "ok"`. The second proves Nginx's `location /` proxy works before you involve the tunnel.

### Step 4 — Extract the tunnel URL

```bash
docker compose -f compose.yaml -f compose.wokwi.yaml logs tunnel | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -n 1
```

Copy that hostname. The Quick Tunnel hostname is **random and changes every time the `tunnel` container restarts**. Convert it to a WSS URI:

```text
wss://<subdomain>.trycloudflare.com/mqtt
```

The same hostname also serves the dashboard at `https://<subdomain>.trycloudflare.com/` and the WebSocket at `wss://<subdomain>.trycloudflare.com/ws/live`.

### Step 5 — Configure `wokwi/secrets.h`

```bash
cp wokwi/secrets.h.example wokwi/secrets.h
```

Then fill in the values that must never be committed:

| Macro | How to obtain it | Example shape |
| :--- | :--- | :--- |
| `MQTT_WSS_URI` | Step 4 (Cloudflare Quick Tunnel) | `wss://<subdomain>.trycloudflare.com/mqtt` |
| `MQTT_FALLBACK_WS_URI` | Optional — leave `""` to disable, or see [§5.7](#57-dual-uri-fallback-when-the-emulated-tls-handshake-drops) | `ws://<subdomain>.loca.lt/mqtt` |
| `MQTT_PASS` | `grep '^MQTT_PI_PASS=' .env` | `<MQTT_PI_PASS>` |
| `MQTT_ROOT_CA` | Leave `nullptr` to use the platform bundle | `nullptr` |

`WIFI_SSID` stays `"Wokwi-GUEST"`, `WIFI_PASS` stays `""`, `MQTT_USER` stays `"pi_node"`, `DEVICE_ID` stays `"pi-01"`.

`MQTT_FALLBACK_WS_URI` is optional. Set it to `""` to ship only the `wss://` path; `startMqttClient()` then never switches, and an emulated handshake drop simply surfaces as a reconnect. To enable the fallback, start LocalTunnel against the already-published Nginx loopback port on the host:

```bash
npx --yes localtunnel --port 8088
```

Then set `MQTT_FALLBACK_WS_URI` to `ws://<subdomain>.loca.lt/mqtt`. Full behaviour, trigger conditions, and the plaintext caveat are in [§5.7](#57-dual-uri-fallback-when-the-emulated-tls-handshake-drops).

> `wokwi/secrets.h` is listed in `.gitignore`. Only `wokwi/secrets.h.example` is tracked. Never paste a real `MQTT_PI_PASS` into a Markdown file, an issue, or a screenshot.

### Step 6 — Open and run the simulation

1. Go to `wokwi.com`, **New Project → ESP32** (DevKitC V4), or open the existing AeroPulse project.
2. Add the five libraries from `wokwi/libraries.txt` via the **Library Manager** tab:

   | Library | Used for |
   | :--- | :--- |
   | `DHT sensor library` | DHT22 temperature/humidity |
   | `Adafruit Unified Sensor` | DHT sensor dependency |
   | `ArduinoJson` | Telemetry / command payload serialisation |
   | `ESP32Servo` | Servo damper on `GPIO13` |
   | `LiquidCrystal I2C` | LCD1602 telemetry display on `0x27` |

3. Paste `wokwi/sketch.ino` into `sketch.ino` and `wokwi/diagram.json` into `diagram.json`.
4. Add `secrets.h` as a project tab (or via the **Secrets** panel) with the contents from Step 5.
5. Press **Run**. The serial monitor should show Wi-Fi association to `Wokwi-GUEST`, a `CONNACK` for `pi_node`, and then a telemetry line every `2.0 s`.

If instead you see `mbedtls_ssl_handshake returned -0x7280` followed by `[MQTT] Primary WSS failed in simulator -> switching to fallback WS tunnel`, the dual-URI fallback engaged — see [§5.7](#57-dual-uri-fallback-when-the-emulated-tls-handshake-drops). The closed loop still closes; only the transport changed.

### Step 7 — Verify the closed loop

Open `http://localhost:8080` (or `http://127.0.0.1:8088`, or the tunnel URL) and confirm:

| Check | Expected |
| :--- | :--- |
| Header badge | Node **online**, `hw_mode: "wokwi"` |
| KPI tiles | `pm25`, `temp_c`, `humidity`, `occupied` updating every `2.0 s` |
| Tab 2 MQTT inspector | `rx … /telemetry` every tick, `rx … /status` on connect, `tx … /cmd` on transitions, `rx … /ack` right after each `/cmd` |
| `GET /api/health` | `"mqtt_connected": true`, `"msg_count"` climbing, `"avg_latency_ms"` non-zero after the first `/ack` |
| `GET /api/export/csv` | One CSV row per telemetry frame, 15 columns, header included |
| Turn the potentiometer | `dust_v` rises, `pm25` rises per the formula, AQI escalates at `35`/`75` |

### Step 8 — Tear down

```bash
docker compose -f compose.yaml -f compose.wokwi.yaml down
```

Stop the Wokwi simulation in the browser. The Quick Tunnel dies with the `tunnel` container.

---

## 7. Scenario Test Matrix

Every preset is published to `lab/airquality/pi-01/sim/env` and consumed **both** by `SimAdapter._apply_preset_locked()` on the Python node and by `processPendingSimEnv()` in `wokwi/sketch.ino`. The ESP32 carries its own copy of the room physics (`stepSimPhysics()`), mirroring the Python model tick-for-tick:

| Physics term | Value (both editions) |
| :--- | :--- |
| Passive settling | `5 %` of excess PM2.5 per `2.0 s` tick |
| Fan clearance | `13 %` of excess per tick at `100 %` fan |
| Relay exhaust bonus | `+4 %` of excess per tick |
| Clearance cap | `85 %` per tick |
| Temp / humidity approach | `min(0.6, 0.22 × ticks)` toward target, minus `1.8 °C` / `6.5 %RH` per unit of ventilation |
| Ambient PM2.5 floor | `12.0 µg/m³` |
| Current estimate | `480 mA` base + `45 mA` sensors + `220 mA × fan%` + `70 mA` relay + `25 mA` buzzer + `15 mA` RGB |

So on the Wokwi edition a preset **does** drive the node — but the ESP32 also implements a **hybrid hand-back**: it anchors the potentiometer raw value and the DHT reading when the preset arrives, and if you then turn the knob (`> 150` raw counts), change the DHT (`≥ 0.5 °C` or `≥ 1.5 %RH`), or trigger the PIR, it logs `[HYBRID] Wokwi hardware moved -> switched back to live Wokwi sensors` and resumes reading the parts. That makes both dashboards and hands-on part interaction usable in one session.

| Scenario | How to trigger | Expected telemetry | Expected behaviour |
| :--- | :--- | :--- | :--- |
| **`normal`** | `POST /api/sim/preset {"preset":"normal"}`, or leave the pot low | `pm25 ≈ 14`, `temp_c ≈ 23.5`, `humidity ≈ 46`, `occupied=true`; `simRoom.active` reset to `false` | `GOOD`, fan `0`, relay `OFF`, LED `green`, buzzer `OFF`; control returns to the physical parts |
| **`soldering_spike`** | `POST /api/sim/preset {"preset":"soldering_spike"}`, or sweep the pot to `≥ 0.975 V` (`pm25 ≥ 75`) | starts at `pm25 ≈ 112` with `8.0`/tick injection and `1.5`/tick decay | One-tick escalation to `POOR`, fan `100`, relay `ON`, LED `red`, buzzer pulsing while occupied; decays back through `MODERATE` |
| **`humid_crowded`** | `POST /api/sim/preset {"preset":"humid_crowded"}`, or set the DHT22 `humidity` to `≥ 75` | `pm25 ≈ 48`, `temp_c ≈ 29.5`, `humidity ≈ 75.5` | `POOR` (humidity `≥ 75`, temp `≥ 28`) with stepped de-escalation; hysteresis prevents chatter |
| **`empty_eco`** | `POST /api/sim/preset {"preset":"empty_eco"}` | `pm25 ≈ 52`, `occupied=false`, Eco timer pre-aged | `MODERATE`, and after `60 s` no motion → fan `35`, relay `OFF`, LED `yellow`, `info` Eco alert |
| **`sensor_fault`** | `POST /api/sim/preset {"preset":"sensor_fault"}` | `fault = "dht11_checksum"` (the ESP32 also self-reports `fault = "dht22_read"` if the DHT read fails) | `warning` alert "Sensor Fault Detected", ventilation stays safe, node does not crash |
| **Local button** | Press the `GPIO32` pushbutton, or `POST /api/sim/button` | `/sim/env {button_press: true}`, then `/cmd` with `mode` `force_on` | LED `blue`, fan `100`, relay `ON`, buzzer muted; press again → `auto`; auto-reverts after `120 s` |
| **Offline failsafe** | `docker compose -f compose.yaml stop mosquitto` | Node stops publishing; `/status` LWT flips `online: false` | After `15 s` the node runs local hysteresis with `mode: "failsafe"`; on broker restart it republishes `online: true` and yields to `/cmd` |
| **Pure part-driven** | Turn the pot, edit the DHT attributes, wave at the PIR | `dust_v = (potRaw / 4095) × 3.3 V`, then the same calibration formula | Full local behaviour with no backend involvement; validates the ESP32 leg in isolation |

**Restoring liveness after a preset** needs no restart: publish `normal`, nudge the potentiometer, or set `pm25_injection: 0` with a `humidity_target` below `65`.

---

## 8. Troubleshooting

| Symptom | Likely cause | Fix |
| :--- | :--- | :--- |
| ESP32 hangs at "connecting to WiFi" | Wrong SSID or a custom `wokwi-wifi-ap` part present | Use exactly `"Wokwi-GUEST"` / `""`; adding a custom AP part **removes** the default network |
| Serial shows `MQTT connect failed, rc=-2` / DNS failure | Tunnel URL stale, or `https://` pasted instead of `wss://` | Re-extract the URL (Step 4); the scheme must be `wss` and the path must be `/mqtt` |
| TLS handshake fails with a pinned CA | `MQTT_ROOT_CA` does not match `*.trycloudflare.com` | Set `MQTT_ROOT_CA` to `nullptr` so `esp_crt_bundle_attach` verifies the Cloudflare chain |
| `mbedtls_ssl_handshake returned -0x7280` (`MBEDTLS_ERR_SSL_CONN_EOF`) | Emulated TLS stack lost the handshake to Cloudflare's edge; not a credential or config error | Expected on Wokwi's emulated CPU. Leave `MQTT_FALLBACK_WS_URI` set and the sketch switches to `ws://` automatically; see [§5.7](#57-dual-uri-fallback-when-the-emulated-tls-handshake-drops) |
| Serial shows `[MQTT] Primary WSS failed ... switching to fallback WS tunnel` | Working as designed — the fallback ladder engaged | Verify the session is still closed-loop (`/telemetry`, `/cmd`, `/ack` in the inspector). Restart the simulation to retry the primary `wss://` path |
| Fallback URI set but the switch never happens | `MQTT_FALLBACK_WS_URI` is empty, or the client already latched `usingFallbackWs` | Check the macro is non-empty in `secrets.h`; remember the switch is one-way until the board is restarted |
| Fallback connects, `ws://` never upgrades | LocalTunnel not running, or pointed at the wrong port | Run `npx --yes localtunnel --port 8088` on the host; `8088` is Nginx's published loopback port, and the path must be `/mqtt` |
| `101` upgrade then immediate disconnect | Nginx missing `Upgrade`/`Connection` headers, or MQTT subprotocol mismatch | Keep the provided `wokwi/nginx.conf` `map` block; confirm the path is `/mqtt` |
| Connects, then dies every ~60 s | Nginx default read timeout | The provided config sets `proxy_read_timeout 3600s`; do not lower it below the MQTT keepalive |
| `Connection refused` on `:9001` from the host | `9001` is intentionally **not** published | Route through `nginx` (`/mqtt`) or `http://127.0.0.1:8088`; never publish `9001` directly |
| `5: not authorized` from Mosquitto | Wrong `MQTT_PASS`, or `passwd` regenerated after `.env` changed | Re-read `MQTT_PI_PASS` from `.env`; re-run `python3 scripts/setup.py --rotate` only if you intend to rotate both sides |
| Telemetry arrives but dashboard shows no charts | Backend could not reach the broker on `8883` | `docker compose logs backend`; confirm `certs/ca.crt` is mounted and `APP` started after `mosquitto` was healthy |
| Relay indicator looks inverted | Wokwi's default `npn` relay model is active-low | Set `"transistor": "pnp"` on the `wokwi-relay-module` part |
| LCD stays blank | Address mismatch or wrong `pins` mode | Use `"pins": "i2c"` with `i2cAddress "0x27"`; `0x3F` backpacks need an explicit change |
| Servo twitches / jitters | ESP32Servo timer collision with another PWM channel | Keep servo on `GPIO13`; do not move it onto a channel already used by the fan LED, buzzer, or RGB |
| Analog reading is garbage or frozen | Analog input accidentally on an ADC2 pin | Move it to `GPIO32`–`GPIO39` (ADC1). ADC2 is unusable while Wi-Fi is active |
| `/ack` never appears | Node subscribed to `/cmd` before its ACL allows it, or the sketch skipped the ack publish | Confirm `acl.conf` grants `pi_node` `read` on `/cmd`; confirm the ack publish is not inside a branch that can be skipped |
| Tunnel URL changes after restart | Quick Tunnels are ephemeral | Expected. Re-run Step 4 and update `secrets.h`, or use a named Cloudflare Tunnel for a stable hostname |

---

## 9. Switching Back to the Physical Raspberry Pi

The overlay is additive, so reverting is a matter of going back to the base compose file and flipping the HAL mode.

### 9.1 On the broker host

```bash
docker compose -f compose.yaml -f compose.wokwi.yaml down
python3 scripts/setup.py            # only if credentials were rotated
docker compose -f compose.yaml up -d --build mosquitto backend
```

Confirm the native TLS listener is back and healthy:

```bash
docker compose -f compose.yaml ps
curl -s http://localhost:8080/api/health
```

### 9.2 On the Raspberry Pi

```bash
cd ~/aeropulse
source .venv/bin/activate
pip install -r pi_node/requirements.txt -r pi_node/requirements-rpi.txt
```

Set the physical mode in `.env`:

```dotenv
HARDWARE_MODE=rpi
DEVICE_ID=pi-01
MQTT_HOST=<HOST_LAN_IP>
MQTT_PORT=8883
MQTT_CA_CERT=/home/pi/aeropulse/certs/ca.crt
MQTT_PI_USER=pi_node
MQTT_PI_PASS=<MQTT_PI_PASS>
RPI_ADC_BUS=auto
DUST_V0=0.6
RELAY_ACTIVE_HIGH=true
DUST_LED_ACTIVE_HIGH=true
```

Copy `certs/ca.crt` from the broker host (`scp certs/ca.crt pi@<PI_IP>:~/aeropulse/certs/ca.crt`), then run:

```bash
set -a && source .env && set +a
python3 -m pi_node.main
```

`create_adapter("rpi")` instantiates `RPiAdapter`, which lazily imports `gpiozero`, `spidev`, `smbus2`, `adafruit_dht`, and `board`. If SPI/I2C are disabled, `_init_adc("auto")` tries SPI then I2C and raises a clear error telling you to run `sudo raspi-config`.

### 9.3 What changes, and what does not

| Item | Wokwi edition | Physical edition |
| :--- | :--- | :--- |
| Broker TLS listener | `8883` still on (used by backend) | `8883` (used by backend **and** `pi_node`) |
| WebSockets listener `9001` | on, internal | **absent** (base config) |
| Nginx + tunnel | running | stopped |
| Backend | unchanged | unchanged |
| Topic contracts | identical | identical |
| Calibration | identical formula, `0–3.3 V` input | identical formula, `0–5 V` HAT ADC input |
| `hw_mode` reported on `/status` | `"wokwi"` | `"rpi"` |

If you want the browser dashboard only, `docker compose -f compose.yaml up -d --build mosquitto backend` is sufficient — the overlay's `nginx`/`tunnel` services are the only Wokwi-specific containers.

---

## 10. Verification Checklist

Run through this list before demonstrating the Wokwi edition.

- [ ] `python3 scripts/setup.py` completed; `.env` and `certs/` exist and are **not** staged in git.
- [ ] `docker compose -f compose.yaml stop pi-node` executed.
- [ ] `docker compose -f compose.yaml -f compose.wokwi.yaml up -d --force-recreate mosquitto backend nginx tunnel` reports all services running.
- [ ] `curl -s http://localhost:8080/api/health` → `"status": "ok"`.
- [ ] `curl -s http://127.0.0.1:8088/api/health` → `"status": "ok"` (Nginx path works).
- [ ] Tunnel hostname extracted and converted to `wss://<subdomain>.trycloudflare.com/mqtt`.
- [ ] `wokwi/secrets.h` has `Wokwi-GUEST`, the live WSS URI, `pi_node`, `<MQTT_PI_PASS>`, `pi-01`; the file is gitignored.
- [ ] `MQTT_FALLBACK_WS_URI` is either `""` (primary-only) or a live `ws://<subdomain>.loca.lt/mqtt` from `npx --yes localtunnel --port 8088`.
- [ ] If the serial log shows `-0x7280`, the node reaches `CONNACK` again over the fallback and the dashboard shows no gap in `/telemetry`.
- [ ] Wokwi serial monitor shows `CONNACK` and one telemetry line every `2.0 s`.
- [ ] Tab 2 MQTT inspector shows `/telemetry` (rx), `/status` (rx), `/cmd` (tx), `/ack` (rx).
- [ ] `GET /api/health` shows `"mqtt_connected": true` and a non-zero `avg_latency_ms`.
- [ ] Potentiometer sweep produces a rising `dust_v` and `pm25` consistent with `(dust_v − 0.6) / 0.005`.
- [ ] AQI escalates `GOOD → MODERATE` at `35` and `→ POOR` at `75`; de-escalation steps down through `MODERATE`.
- [ ] Pushbutton toggles `force_on` ⇄ `auto`; the override reverts on its own after `120 s`.
- [ ] PIR inactivity for `60 s` in `MODERATE` drops fan to `35 %` and relay `OFF` (Eco).
- [ ] `docker compose stop mosquitto` → after `15 s` telemetry reports `mode: "failsafe"`; restart restores `auto`.
- [ ] `GET /api/export/csv` downloads a 15-column CSV.
- [ ] No real password, key, certificate body, or personal email appears in any Markdown file.

---

## 11. Verified Wokwi / Espressif / Mosquitto / Cloudflare Findings

These are the upstream facts this guide is built on, gathered from the official documentation.

### 11.1 Wokwi part reference (exact pin names and attributes)

| Part | Verified pins | Verified attributes |
| :--- | :--- | :--- |
| `wokwi-potentiometer` | `GND`, `SIG`, `VCC` | `value` `0–1023`. Wokwi notes analog simulation is simplified — `VCC`/`GND` do not change the result today, but should be wired anyway. |
| `wokwi-dht22` | `VCC`, `SDA`, `NC`, `GND` | `temperature` default `"24"`, `humidity` default `"40"` |
| `wokwi-pir-motion-sensor` | `GND`, `OUT`, `VCC` | `delayTime` default `"5"` s hold, `inhibitTime` default `"1.2"` s, `retrigger: "0"` disables retriggering |
| `wokwi-pushbutton` | `1.l`, `1.r`, `2.l`, `2.r` | `1.l`/`1.r` are the same contact (always connected); `2.*` is the other contact. Standard wiring is one contact → GPIO with `INPUT_PULLUP`, other contact → `GND`. |
| `wokwi-servo` | `PWM`, `V+`, `GND` | `horn` `single`/`double`/`cross`, `hornColor`. Hard stops at `0°` and `180°`. |
| `wokwi-relay-module` | `VCC`, `GND`, `IN`, `NC`, `COM`, `NO` | `transistor` `"npn"` (default) or `"pnp"` (inverts logic). Default model: `IN` high/disconnected → `COM`–`NC`; `IN` low → `COM`–`NO`. |
| `wokwi-buzzer` | `1` (negative/black), `2` (positive/red) | `volume` `"0.01"`–`"1.0"`, `mode` `"smooth"` (good for `tone()`) or `"accurate"` |
| `wokwi-rgb-led` | `R`, `G`, `B`, `COM` | `common` `"anode"` (default) or `"cathode"` |
| `wokwi-lcd1602` | I2C: `GND`, `VCC`, `SDA`, `SCL` | `pins: "i2c"`, `i2cAddress` default `"0x27"`, `color`, `background`, `variant` `A00`/`A02`. Emulates a PCF8574T expander. |
| `board-esp32-devkit-c-v4` | `3V3`, `5V`, `GND.1…n`, `34`, `35`, `32`, `18`, `13`, `23`, `14`, `25`, `26`, `27`, `21`, `22`, `4`, `17`, `TX`, `RX` | Full ESP32 peripheral simulation: I2C (master only, no 10-bit addressing), LEDC PWM shared by `analogWrite()`, Servo, and Buzzer |

`diagram.json` format facts: `parts[]` requires `id` and `type` (plus optional `left`, `top`, `attrs`, `rotate`, `hide`); `connections[]` entries are `[ "partId:pinName", "partId:pinName", "wireColor", ["h…","v…"] ]` with an optional routing hint array. IDs must be unique. `wokwi-cli lint` validates unknown parts, invalid pins, and duplicates.

### 11.2 ESP32 ADC and GPIO constraints (Espressif)

- 34 physical GPIOs: `0–19`, `21–23`, `25–27`, `32–39`.
- `ADC1` = 8 channels on `GPIO32–39`; `ADC2` = 10 channels on `GPIO0`, `GPIO2`, `GPIO4`, `GPIO12–15`, `GPIO25–27`.
- Espressif states plainly: *"ADC2 pins cannot be used when Wi-Fi is used"* — if reads fail under Wi-Fi, move to an ADC1 pin.
- `GPIO34–39` are input-only (`GPI`), with no software pull-up/pull-down.
- `GPIO6–11` (and `16–17` on WROVER) are `SPI0/1` flash/PSRAM — do not repurpose.
- `GPIO1`/`GPIO3` are `TXD`/`RXD`; `GPIO12–15` are JTAG; strapping pins include `0`, `2`, `12`, `15`.
- Channel mapping used here: `ADC1_CH4`=`GPIO32`, `ADC1_CH5`=`GPIO33`, `ADC1_CH6`=`GPIO34`, `ADC1_CH7`=`GPIO35`, `ADC1_CH0..3`=`GPIO36–39`.

### 11.3 ESP-IDF MQTT over `wss` and certificate verification

- `esp_mqtt_transport_t` enumerates `MQTT_TRANSPORT_OVER_TCP` (`mqtt`), `MQTT_TRANSPORT_OVER_SSL` (`mqtts`), `MQTT_TRANSPORT_OVER_WS` (`ws`), and `MQTT_TRANSPORT_OVER_WSS` (`wss`).
- `broker.address.uri` is a complete URI `scheme://hostname:port/path`; `uri` takes precedence over `hostname`/`transport`/`port`; `broker.address.path` sets the WebSocket path.
- Documented examples include `wss://mqtt.eclipseprojects.io:443/mqtt`; the `wss` transport defaults to port `443`.
- `broker.verification` controls identity: leave it unset and the broker is **not** verified; set `certificate` (PEM or DER + `certificate_len`) or `crt_bundle_attach` to verify. `skip_cert_common_name_check` reduces security and enables MITM.
- The `wss` transport is built as `esp_transport_ws_init(ssl)` over the TLS transport, so WebSocket Secure reuses the same `esp-tls` verification path.
- *Observed on Wokwi's emulated ESP32 (live, not an upstream doc claim):* the emulated `mbedTLS` stack intermittently aborts the Cloudflare handshake with `-0x7280` = `MBEDTLS_ERR_SSL_CONN_EOF`. The error is raised before any MQTT `CONNECT`, so it says nothing about the credentials. The dual-URI fallback in [§5.7](#57-dual-uri-fallback-when-the-emulated-tls-handshake-drops) exists solely for this emulator artifact; on real hardware the primary `wss://` path holds.

### 11.4 Mosquitto WebSockets listener and Nginx proxying

- `listener 9001` + `protocol websockets` creates the WebSockets listener; `protocol` accepts `mqtt` (default), `websockets`, or `http_api`.
- With the libwebsockets backend, a WebSockets listener supports a reduced TLS set only (`cafile`, `certfile`, `keyfile`, `ciphers`, `ciphers_tls1.3`), and `capath` is unsupported — a second reason to terminate TLS at Nginx rather than on `9001`.
- `websockets_origin` can pin allowed `Origin` headers; if unset, any origin is accepted.
- Global `allow_anonymous`, `password_file`, and `acl_file` apply to every listener, so `:9001` inherits the same PBKDF2 auth and topic ACLs as `:8883`.
- Nginx `Upgrade`/`Connection` are hop-by-hop headers and are **not** forwarded automatically; a reverse proxy must set `proxy_set_header Upgrade $http_upgrade` and `proxy_set_header Connection $connection_upgrade` (or `"upgrade"`) explicitly, with `proxy_http_version 1.1`.
- Default Nginx behavior closes a proxied connection after 60 s of server inactivity, so long-lived MQTT sessions need `proxy_read_timeout` well above the client keepalive. `proxy_buffering off` avoids latency and memory growth on streamed frames.
- Mosquitto itself ignores the WebSocket path (it is transport-only); the **path** exists purely for the proxy's `location` matching, so `/mqtt` on the client must equal `location /mqtt` in Nginx.

### 11.5 Wokwi networking and Cloudflare Quick Tunnels

- Wokwi exposes a virtual open access point named `Wokwi-GUEST` (no password, channel 6, BSSID `42:13:37:55:aa:01`). Passing the channel to `WiFi.begin(ssid, pass, 6)` skips scanning and saves roughly 4 s.
- Wokwi simulates a full stack (802.11 → IP → TCP/UDP → DNS/HTTP/MQTT/CoAP) and provides **internet access** through a gateway, because browsers cannot open raw sockets.
- The **Public Gateway** (default, all users) supports **outgoing** TCP and UDP, remote/cloud, monitored, and explicitly **no incoming connections, no port forwarding, no local-network access, and no ICMP**. The **Private Gateway** (paid) runs locally, is faster, private, and supports incoming connections and port forwarding via `host.wokwi.internal`.
- Practical consequence: a Wokwi node cannot dial a LAN `192.168.x.x:8883`, and an inbound-looking custom high TCP port is not a dependable path; outbound `wss://` on `443` through a public HTTPS host is the reliable one.
- Cloudflare **Quick Tunnels** create a temporary `*.trycloudflare.com` URL with **no account and no domain**, using `cloudflared tunnel --url http://localhost:8080`. The connector makes an **outbound-only** connection; Cloudflare terminates HTTPS at the edge and forwards plain HTTP to the origin. The hostname **changes on every restart** and the tunnel lives only as long as the process.
- Documented Quick Tunnel limits: no uptime guarantee, up to **200 in-flight requests** (excess returns `429`), **no SSE** support, and email-based access control is interactive-only. **WebSockets are supported** out of the box — which is exactly what MQTT-over-WSS needs.
- Because Cloudflare holds the certificate for `*.trycloudflare.com`, browsers and TLS clients see a valid certificate chain on port `443` with **no interstitial warning page**, unlike ad-hoc tunnels that print a "click to continue" gateway page.

---

*Maintained by `@AIU-SOFTWAVE/aeropulse-core`. For the Raspberry Pi original, see [`docs/WIRING_GUIDE.md`](./WIRING_GUIDE.md) and [`docs/REAL_WORLD_DEPLOYMENT.md`](./REAL_WORLD_DEPLOYMENT.md). For the quick start, see [`wokwi/README.md`](../wokwi/README.md).*
