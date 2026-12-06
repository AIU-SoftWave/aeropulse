# AeroPulse — Software & System Requirements Specification (SRS)

> **Product:** **AeroPulse** — Autonomous Lab Air Quality Sensing & Closed-Loop Ventilation IoT Platform  
> **Repository:** `AIU-SoftWave/aeropulse` · **Milestone:** `M1` · **Closes:** `#1`  
> **Team:** `@AIU-SoftWave/aeropulse-core` (`@AbooSalh`, `@Mostafa-abozead`, `@yomnaElmenawy`, `@Slim-Hady`, `@mostafaelbhary`)  
> **Course Context:** CSE 464 — Internet of Things (4-Layer IoT Reference Architecture `sense → think → act`)

---

## 1. Introduction

### 1.1 Problem Statement
University **Electronics, Embedded Systems, and Soldering / Maker Laboratories** routinely experience rapid, localized air-quality degradation during active lab sessions:
1. **Fine Particulate Fumes (`PM2.5`):** Rosin-core soldering flux smoke, hot-air rework aerosols, and 3D-printer particulates spike sharply around benches and pose respiratory risks when exhaust ventilation is left off.
2. **Thermal & Humidity Buildup:** Crowded lab sessions (25–40 students plus running power supplies, oscilloscopes, and soldering irons) raise indoor temperature and relative humidity, accelerating fatigue and risking condensation on sensitive test equipment.
3. **Manual & Wasteful Ventilation:** Traditional lab exhaust fans are operated manually — either forgotten **OFF** during hazardous soldering spikes or left **ON** at full power in empty labs overnight, wasting electricity and wearing out motors.

**AeroPulse** solves these problems with a closed-loop, autonomous IoT edge platform built on the **Hanback Electronics `IoT Smart Server Plus` (Raspberry Pi)** hardware kit. It continuously senses calibrated particulate matter (`PM2.5`), temperature, relative humidity, and human occupancy; transmits telemetry securely over **Wi-Fi + MQTT over TLS 1.2/1.3** to a local edge backend; stores time-series history; visualizes live conditions; and automatically regulates ventilation speed, exhaust relay switching, visual traffic-light indicators, and audible alerts.

### 1.2 Target Users & Stakeholders
| Stakeholder | Role & Primary Needs |
| :--- | :--- |
| **Lab Students** | Immediate at-a-glance air safety status (RGB LED traffic light + audible alarm during dangerous fume spikes) and a local push-button override to force exhaust ventilation on demand. |
| **Lab Instructors & Teaching Assistants** | Real-time browser dashboard displaying live air quality, historical session trends, occupancy-aware status, and remote manual override controls (e.g., force ventilation or silence alarm during demonstrations). |
| **Lab Facilities / Safety Staff** | Automated energy-saving Eco ventilation when rooms are unoccupied, persistent time-series logs, and downloadable CSV reports for safety and equipment audits. |
| **Engineering / Project Team** | Modular Hardware Abstraction Layer (`SimAdapter` ↔ `RPiAdapter`) enabling full visual simulation and automated CI testing before physical hardware bring-up. |

### 1.3 Project Goals
1. **End-to-End Closed Loop:** Implement all four IoT architectural layers (`Perception → Network → Data → Application`) with autonomous `sense → think → act` control and bidirectional manual overrides.
2. **Hardware Fidelity with Zero Throwaway Code:** Deliver an interactive browser-based **Visual Kit Simulator** (with closed-loop room physics) that runs the exact same structured Python firmware later deployed to the physical Raspberry Pi (`HARDWARE_MODE=sim` → `HARDWARE_MODE=rpi`).
3. **Defense-in-Depth IoT Security:** Enforce TLS 1.2/1.3 transport encryption, non-default per-service authentication, least-privilege MQTT topic ACLs, and automated secret scanning.
4. **Empirical Engineering Rigor:** Capture real measured end-to-end latency, packet delivery ratio, sensor calibration behavior, TLS audit results, and active/idle power measurements for Section 7–9 of the IEEE conference report.

### 1.4 Scope, Assumptions & Explicit Non-Goals
- **In Scope:**
  - Single-room autonomous monitoring and ventilation node (`DEVICE_ID=pi-01`) using components included in the Hanback `IoT Smart Server Plus` suitcase kit.
  - Local laptop/edge backend via Docker Compose (`Eclipse Mosquitto` TLS broker, `FastAPI` + `SQLite` time-series storage, Rules Engine, and 3-tab Web UI) running offline over a local Wi-Fi hotspot or LAN.
  - Both simulated mode (`HARDWARE_MODE=sim`) and physical Raspberry Pi mode (`HARDWARE_MODE=rpi`).
- **Assumptions:**
  - The Raspberry Pi sensor node is primarily wall-powered (5V DC) in the lab; battery-life calculations (`R10`) model a **10,000 mAh (5V) USB power bank** acting as an emergency backup / portable deployment UPS.
  - The Sharp `GP2Y1010` optical dust sensor is sampled via the HAT's built-in 8-channel ADC (`A0` over SPI or I2C), satisfying the digital-bus sensor requirement (`R1`) without external breakout purchases.
- **Explicit Non-Goals (Future Work):**
  - **Dedicated NDIR $\text{CO}_2$ / VOC Gas Sensing:** The base Hanback kit provides optical particulate (`PM2.5`) and `DHT11` temp/humidity sensing rather than an NDIR $\text{CO}_2$ sensor (e.g., SCD40) or VOC metal-oxide sensor (e.g., SGP30/MQ-135). Adding an I2C $\text{CO}_2$/VOC sensor on the free HAT `SDA/SCL` header is documented as Future Work.
  - **Multi-Room Cloud Fleet Orchestration:** Multi-tenant cloud SaaS hosting, mobile push notifications, and building-wide HVAC BACnet integration are out of scope for the current release.
  - **Mains AC Wiring:** The 5V Relay (`SRD-05VDC-SL-C`) demonstrates safe low-voltage/dry-contact exhaust fan switching; direct 220V AC mains installation requires certified electrical enclosures and is excluded from student lab testing.

---

## 2. System Boundary & Kit Hardware Inventory

AeroPulse uses **8 modules** from the Hanback `IoT Smart Server Plus` suitcase kit connected to conflict-free pins on the Raspberry Pi HAT (avoiding reserved SPI `D07–D11`, I2C `D02–D03`, UART `D14–D15`, and EEPROM `D00–D01`):

| Category | Kit Module | HAT Interface | Physical Unit / Action |
| :--- | :--- | :--- | :--- |
| **Sensor 1** | Sharp `GP2Y1010` Optical Dust Sensor | ADC `A0` (SPI/I2C) + `D17` (`LED` 280 µs pulse) | Dust voltage (`V`) → Calibrated `PM2.5` ($\mu\text{g/m}^3$) |
| **Sensor 2** | `DHT11` Digital Temp & Humidity | `3V3`, `GND`, `D04` (Single-Wire) | Temperature (°C) & Relative Humidity (%RH) |
| **Sensor 3** | `PIR` Motion Sensor | `5V`, `GND`, `D27` (Digital In) | Lab occupancy (`true` / `false`) |
| **Local Input** | Push Button (`SWITCH`) | `3V3`, `GND`, `D22` (Pull-Up In) | Local manual fan override / alarm silence |
| **Actuator 1** | DC Motor (Ventilation Fan) | `5V`, `GND`, `D18` (HW PWM), `D23` (DIR) | Variable ventilation speed (`0%`, `35%`, `60%`, `100%`) |
| **Actuator 2** | 5V Relay (`SRD-05VDC-SL-C`) | `5V`, `GND`, `D24` (Digital Out) | Exhaust unit / air purifier power switch (`ON`/`OFF`) |
| **Actuator 3** | Active/Passive Buzzer | `3V3`, `GND`, `D12` (PWM Out) | Audible pulsing alarm on `POOR` AQI (when occupied) |
| **Actuator 4** | RGB LED | `GND`, `D05` (R), `D06` (G), `D13` (B) | Visual AQI status (`green`, `yellow`, `red`, `blue` override) |

---

## 3. Functional Requirements (`FR-01` – `FR-12`)

### 3.1 Perception & Edge Firmware (`pi_node`)
- **`FR-01` — Multi-Sensor Acquisition & Calibration:** Every `2.0 s`, the Pi node shall read the Sharp `GP2Y1010` optical dust sensor via the HAT ADC (`A0`, triggered by a `280 µs` LED pulse on `D17`), the `DHT11` sensor (`D04`), the `PIR` occupancy sensor (`D27`), and the local Push Button (`D22`). Raw ADC voltage ($V_{\text{out}}$) shall be converted to calibrated $\text{PM2.5}$ in $\mu\text{g/m}^3$ using $\text{PM2.5} = \text{clamp}\!\left(\frac{V_{\text{out}} - V_0}{0.005},\; 0,\; 500\right)$ with clean-air baseline $V_0 = 0.6\text{ V}$ (configurable in `pi_node/config.py`).
- **`FR-02` — Swappable Hardware Abstraction Layer (HAL):** All sensor reads and actuator writes shall pass through `BaseHardwareAdapter`, allowing seamless switching between `SimAdapter` (`HARDWARE_MODE=sim`, featuring closed-loop room dust/humidity decay physics and current estimation) and `RPiAdapter` (`HARDWARE_MODE=rpi`) without modifying firmware business logic.
- **`FR-03` — Sensor Fault Tolerance:** If a sensor returns an invalid reading or checksum error (e.g., `DHT11` read timeout or ADC out-of-range voltage), the node shall retain the last valid value or mark the `fault` field in telemetry, emit a dashboard warning alert, and continue running without crashing.

### 3.2 Closed-Loop AQI Rules Engine (`backend`)
- **`FR-04` — 3-Level AQI State Machine with Hysteresis:** The backend Rules Engine shall classify lab air quality into `GOOD`, `MODERATE`, or `POOR` using US EPA-aligned lab defaults (all configurable via `.env`) with explicit hysteresis deadbands to prevent actuator chatter:

| AQI State | Entry Condition (ANY triggers escalation) | Exit Condition (ALL required to de-escalate) | RGB LED | Occupied Actuation | Unoccupied Eco Actuation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`GOOD`** | Default clean air | — | `green` | Fan `0%`, Relay `OFF`, Buzzer `OFF` | Fan `0%`, Relay `OFF`, Buzzer `OFF` |
| **`MODERATE`** | `PM2.5 ≥ 35 µg/m³` OR `Humidity ≥ 65%` OR `Temp ≥ 28°C` | `PM2.5 ≤ 28 µg/m³` AND `Humidity ≤ 58%` AND `Temp ≤ 26°C` | `yellow` | Fan `60%`, Relay `ON`, Buzzer `OFF` | Fan `35%`, Relay `OFF`, Buzzer `OFF` *(Eco)* |
| **`POOR`** | `PM2.5 ≥ 75 µg/m³` OR `Humidity ≥ 75%` OR `Temp ≥ 32°C` | `PM2.5 ≤ 65 µg/m³` AND `Humidity ≤ 68%` AND `Temp ≤ 30°C` | `red` | Fan `100%`, Relay `ON`, Buzzer `ON` (pulsing) | Fan `100%`, Relay `ON`, Buzzer `OFF` (dashboard alert remains active) |

- **`FR-05` — PIR Occupancy-Aware Eco Mode:** When `PIR` reports no motion continuously for `OCCUPANCY_TIMEOUT_S` (default `60 s`) while in `MODERATE` AQI, the Rules Engine shall step fan speed down from `60%` to `35%`, turn the secondary `Relay` OFF, and log an energy-saving Eco event. Critical `POOR` air quality shall still ventilate at `100%` to protect lab equipment and clear fumes before the next class arrives.
- **`FR-06` — Bidirectional Manual Overrides with Auto-Expiry:** Users shall be able to override automation from either the **Dashboard** (`POST /api/override`) or the physical/virtual **Push Button (`D22`)**:
  - `force_on`: Fan `100%`, Relay `ON`, RGB LED `blue`, Buzzer `OFF`.
  - `force_off`: Fan `0%`, Relay `OFF`, RGB LED `blue`, Buzzer `OFF`.
  - `silence_buzzer`: Keeps automatic fan/relay ventilation active while muting the audible buzzer.
  - `auto`: Immediately returns control to the Rules Engine.
  - Every non-`auto` override shall automatically expire back to `auto` after `OVERRIDE_DEFAULT_DURATION_S` (default `120 s`) so the lab can never be left permanently unventilated.
- **`FR-07` — Offline Local Safety Failsafe:** If the Pi node loses connection to the MQTT broker for more than `15 s`, `pi_node/main.py` shall switch to a local autonomous failsafe loop using the same `PM2.5`/humidity safety thresholds until broker connectivity is restored.

### 3.3 Communication, Persistence & Monitoring
- **`FR-08` — Structured MQTT Protocol with LWT & Latency ACK:** The Pi node shall publish telemetry to `lab/airquality/pi-01/telemetry` (QoS 1), register a retained Last Will & Testament (`online: false`) on `lab/airquality/pi-01/status`, subscribe to downlink commands on `lab/airquality/pi-01/cmd`, and publish execution acknowledgments containing measured `latency_ms` on `lab/airquality/pi-01/ack`.
- **`FR-09` — Time-Series Storage & CSV Export:** The backend shall persist every telemetry packet, actuator command event (with ACK latency), and generated alert into an indexed SQLite database (`WAL` mode) and expose `GET /api/history` and `GET /api/export/csv` for analysis and IEEE report plotting.
- **`FR-10` — Live Device Health Monitoring:** The backend shall expose `GET /api/health` reporting MQTT broker status, Pi `online`/`offline` LWT status, active `HARDWARE_MODE`, uptime, message count, and rolling average command latency (`ms`).

### 3.4 Application UI & Visual Kit Simulator (`backend/static`)
- **`FR-11` — 3-Tab Browser Interface:** The backend shall serve a responsive web UI at `http://localhost:8080` updated in real time over `WS /ws/live` containing:
  1. **Tab 1 — Visual Kit Simulator:** Interactive visual representation of the `IoT Smart Server Plus` HAT and all 8 modules (animated fan spin speed, glowing RGB LED, relay indicator, pulsing buzzer with audio toggle, clickable push button), environment sliders, and 5 one-click demo presets (`Normal Lab`, `Soldering Dust Spike`, `Humid Crowded Lab`, `Empty Lab Eco Mode`, `Sensor Fault`).
  2. **Tab 2 — Live Monitoring Dashboard:** KPI cards, real-time & historical charts (`PM2.5`/Fan and Temp/Humidity), device health strip, remote override controls, alert history, live MQTT JSON frame inspector, and CSV export button.
  3. **Tab 3 — Interactive Wiring & Stage Guide:** Clickable SVG pin-by-pin wiring diagram of the HAT with safety callouts and an `M1–M6` milestone progress tracker.
- **`FR-12` — One-Command Local Deployment:** All core services (`mosquitto`, `backend`, `pi-node`) shall start cleanly via `python3 scripts/setup.py` followed by `docker compose -f compose.yaml up --build`, and physical Pi deployment shall support `systemd` auto-start (`scripts/install_pi_service.sh`).

---

## 4. Non-Functional Requirements (`NFR-01` – `NFR-08`)

| ID | Category | Measurable Target | Verification Method |
| :--- | :--- | :--- | :--- |
| **`NFR-01`** | **Sampling Cadence** | Fixed `2.0 s ± 150 ms` sensing and telemetry publish cycle (respecting `DHT11` 1–2s hardware minimum). | Telemetry timestamp delta analysis from `/api/export/csv` (`#20`). |
| **`NFR-02`** | **Closed-Loop Latency** | End-to-end downlink command latency (`telemetry → rules → /cmd → /ack`) `< 500 ms` (p95) on local Wi-Fi hotspot / Docker LAN. | Measured `latency_ms` recorded in `actuator_events` & `/api/health` (`#20`). |
| **`NFR-03`** | **Delivery Reliability** | Packet Delivery Ratio (PDR) `≥ 99%` over a 10-minute Wi-Fi run using MQTT `QoS 1` with automatic client reconnect. | Packet count vs. expected count over 10-min run (`#20`). |
| **`NFR-04`** | **Fault Resilience** | Autonomous offline safety failsafe activates within `≤ 15 s` of broker loss; `systemd` restarts `pi_node` within `5 s` of process crash. | Broker pause test & Raspberry Pi reboot test (`#21`). |
| **`NFR-05`** | **Transport & Access Security** | Mandatory **TLS 1.2/1.3** on port `8883` (zero plaintext `1883` listener), `allow_anonymous false`, randomly generated non-default passwords, and least-privilege topic ACLs (`R9`). | Automated `scripts/verify_tls_security.py` audit (`#18`). |
| **`NFR-06`** | **Energy & UPS Estimation** | Track estimated current (`mA`) in simulation and measure real active, eco, and idle current (`mA`) on hardware; estimate backup runtime on a **10,000 mAh (5V) USB power bank** at 85% efficiency via $T_{\text{hrs}} = \frac{10000 \times 0.85}{I_{\text{avg}}}$ (`R10`). | Inline USB power meter / multimeter measurements (`#19`). |
| **`NFR-07`** | **Storage & Scalability** | Local SQLite DB retains `≥ 30 days` of `2.0 s` telemetry (`~1.3M` rows, `< 200 MB`) with indexed timestamp queries returning `< 100 ms`. | SQLite schema check & history query timing (`#7`, `#20`). |
| **`NFR-08`** | **Code & Repository Hygiene** | Zero committed secrets/keys/real `.env` files, zero personal emails, zero course PDFs; 100% pass on Gitleaks, ShellCheck, Hadolint, `compose.yaml` validation, `ruff`, and `pytest`. | Required CI checks `Hygiene & Secret Scan` & `Python Tests & Lint` (`#17`). |

---

## 5. CSE 464 Requirements Traceability Matrix (`R1` – `R10`)

| Req | Course Requirement Summary | AeroPulse Design Realization | Primary Files / Modules | Verification Method | GitHub Issue(s) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **R1** | ≥2 different sensors; ≥1 on digital bus (`I2C`/`SPI`/`UART`); calibrated physical units | Sharp `GP2Y1010` Dust ($\mu\text{g/m}^3$) via HAT **SPI/I2C ADC `A0`** + `DHT11` (°C, %RH) + `PIR` (occupancy) | `pi_node/config.py`, `pi_node/hal/` | Unit tests for calibration + `check_rpi_hardware.py` bus & sensor tests | `#4`, `#9`, `#13`, `#14` |
| **R2** | ≥1 actuator driven by the system (not only local button) | DC Motor Fan (HW PWM `D18/D23`), 5V Relay (`D24`), RGB LED (`D05/D06/D13`), Buzzer (`D12`) driven via MQTT `/cmd` | `pi_node/hal/`, `backend/rules_engine.py` | Remote override + automatic spike test in sim & physical hardware | `#9`, `#15`, `#16` |
| **R3** | Structured firmware (multi-function super loop with timing or RTOS) | Modular Python firmware with fixed `2.0 s` non-blocking loop, HAL interface, FSM failsafe, and error handling | `pi_node/main.py`, `pi_node/hal/base.py` | Code review, `ruff`, `pytest`, and disconnect failsafe test | `#2`, `#9`, `#17` |
| **R4** | Wireless link justified by range, data rate & power | **Wi-Fi (802.11n/ac)** from Raspberry Pi to local laptop hotspot; comparative trade-off table vs BLE/Zigbee/LoRa | `docs/ARCHITECTURE.md` | Trade-off table review + physical hotspot connectivity test | `#3`, `#16` |
| **R5** | Application protocol (`MQTT`/`CoAP`/`HTTP`) with documented topic/resource design | **MQTT v3.1.1** over TLS with 5 documented topics (`telemetry`, `status`/LWT, `cmd`, `ack`, `sim/env`), QoS 1 & JSON schemas | `docs/ARCHITECTURE.md`, `mosquitto/config/` | Live MQTT Inspector + protocol schema tests | `#3`, `#5`, `#7`, `#9` |
| **R6** | Data storage on cloud platform or local edge server | Local Dockerized edge backend (**FastAPI + SQLite WAL time-series DB**) + CSV export | `compose.yaml`, `backend/database.py`, `backend/app.py` | SQLite persistence tests + `/api/history` + `/api/export/csv` | `#6`, `#7` |
| **R7** | Dashboard showing live values (+ history) | 3-Tab Web UI (`http://localhost:8080`) with WebSocket live KPIs, Chart.js history graphs, alerts & Visual Kit Simulator | `backend/static/index.html`, `app.js`, `styles.css` | Browser QA across all 3 tabs (sim + live hardware) | `#10`, `#11`, `#12` |
| **R8** | ≥1 automatic rule turning sensor data into actuator command | 3-level AQI hysteresis FSM (`GOOD`/`MODERATE`/`POOR`) + PIR occupancy Eco mode + auto-expiring overrides | `backend/rules_engine.py` | Pytest FSM/hysteresis suite + live soldering-spike closed-loop demo | `#2`, `#8`, `#17` |
| **R9** | Encrypted transport (`TLS`/`DTLS`) on ≥1 hop + auth, no default passwords | Mosquitto **TLS 1.2/1.3 (`:8883`)**, CA-signed certs, random credentials in `.env`, `allow_anonymous false`, per-client ACLs | `mosquitto/config/`, `scripts/setup.py`, `scripts/verify_tls_security.py` | Automated audit proving plaintext/anon/ACL bypass fail | `#5`, `#18` |
| **R10** | Measure node's current in active & idle modes and estimate battery life | Live mA estimator in `SimAdapter` + real inline USB power-meter measurements (`Idle`, `Eco`, `Active`) & `10,000 mAh` UPS math | `pi_node/hal/sim_adapter.py`, `docs/EVALUATION_EVIDENCE.md` | Real hardware current table + duty-cycle calculation | `#9`, `#19` |

---

## 6. Team Ownership & Live Demo Responsibility (`@AIU-SoftWave/aeropulse-core`)

To ensure every member of the 5-person team owns concrete deliverables and can confidently answer any technical question during the 10-minute live demo + 5-minute Q&A:

| GitHub Handle | Primary Ownership Layer | Assigned Guided Issues | Live Demo & Q&A Focus |
| :--- | :--- | :--- | :--- |
| **`@AbooSalh`** | **Team Lead · Architecture, Backend & Rules Engine** | `#1`, `#2`, `#7`, `#8` | System architecture (4 layers), SQLite time-series backend, AQI hysteresis FSM & PIR Eco logic |
| **`@Mostafa-abozead`** | **Security, Infrastructure, Docker Compose & CI** | `#5`, `#6`, `#17`, `#18` | Mosquitto TLS 1.2/1.3 certs, `allow_anonymous false` & ACLs (`R9`), `compose.yaml`, GitHub Actions CI |
| **`@yomnaElmenawy`** | **Frontend · Visual Simulator, Dashboard & Final Report** | `#10`, `#11`, `#12`, `#22` | 3-tab Web UI, real-time WebSockets, Visual Kit Simulator room physics, IEEE conference report |
| **`@Slim-Hady`** | **Edge Firmware · MQTT Spec, Pi HAL & `systemd`** | `#3`, `#9`, `#14`, `#16`, `#21` | MQTT topics/LWT, `BaseHardwareAdapter` (`SimAdapter` ↔ `RPiAdapter`), GP2Y1010 calibration, `systemd` & failsafe |
| **`@mostafaelbhary`** | **Hardware & Evaluation · Wiring, Bring-Up & R10 Energy** | `#4`, `#13`, `#15`, `#19`, `#20` | `IoT Smart Server Plus` HAT pinout & SPI/I2C ADC bus, physical wiring safety, real mA energy (`R10`) & latency/accuracy evaluation |

---

## 7. Acceptance Criteria Sign-Off (Issue `#1`)
- [x] Problem statement, lab users, goals, and explicit out-of-scope boundaries documented for the University Electronics & Soldering Lab scenario.
- [x] Functional (`FR-01`–`FR-12`) and Non-Functional (`NFR-01`–`NFR-08`) requirements frozen with exact EPA-aligned hysteresis thresholds and measurable SLAs.
- [x] Complete CSE 464 `R1`–`R10` Traceability Matrix linking each requirement to files, tests, and issues `#1`–`#22`.
- [x] All 5 `@AIU-SoftWave/aeropulse-core` team members mapped to clear layers and demo responsibilities with zero personal emails or secrets.
