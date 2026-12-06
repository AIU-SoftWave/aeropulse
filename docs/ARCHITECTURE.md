# AeroPulse — System Architecture & Closed-Loop Control Specification

> **Product:** **AeroPulse** — Autonomous Lab Air Quality Sensing & Closed-Loop Ventilation IoT Platform  
> **Repository:** `AIU-SoftWave/aeropulse`  
> **Milestone:** `M1: Requirements, Architecture & Wiring Design` · **Issue:** `#2` *(Part A: Sections 1–4; Part B in `#3` appends Sections 5–8)*  
> **Author:** `@AbooSalh` · **Team:** `@AIU-SoftWave/aeropulse-core` (`@AbooSalh`, `@Mostafa-abozead`, `@yomnaElmenawy`, `@Slim-Hady`, `@mostafaelbhary`)  
> **Course Traceability:** CSE 464 Figure 1 Reference Architecture · `R3` (Structured Firmware) · `R8` (Closed-Loop Control) · Report Sections 2 & 4  
> **Aligned With:** [`docs/REQUIREMENTS.md`](REQUIREMENTS.md) · [`AGENTS.md`](../AGENTS.md) · [`.env.example`](../.env.example)

---

## 1. System Overview & 4-Layer IoT Reference Architecture (`sense → think → act`)

AeroPulse implements the 4-layer IoT reference stack (**Perception → Network → Data & Rules → Application**) to monitor particulate matter (`PM2.5`), temperature, relative humidity, and human occupancy in a university electronics and soldering lab, and automatically regulate exhaust ventilation, relay switching, visual traffic-light indicators, and audible alerts.

```mermaid
flowchart TB
    subgraph PERCEPTION["1. Perception Layer (pi_node/)"]
        direction LR
        subgraph SENSORS["Sensors & Local Input"]
            S1["Sharp GP2Y1010 Dust<br/>A0 ADC + D17 280us Pulse"]
            S2["DHT11 Temp & Humidity<br/>D04 Single-Wire"]
            S3["PIR Motion Sensor<br/>D27 Digital Input"]
            S4["Push Button SWITCH<br/>D22 Pull-Up Input"]
        end

        subgraph EDGE["Edge Compute & Firmware"]
            MCU["Raspberry Pi + IoT Smart Server Plus HAT<br/>pi_node/main.py 2.0s Fixed Loop<br/>BaseHardwareAdapter: SimAdapter / RPiAdapter<br/>15s Offline Local Safety Failsafe"]
        end

        subgraph ACTUATORS["Actuators"]
            A1["DC Motor Fan<br/>D18 HW PWM + D23 DIR"]
            A2["5V Relay SRD-05VDC-SL-C<br/>D24 Digital Output"]
            A3["Buzzer<br/>D12 PWM Output"]
            A4["RGB LED<br/>D05 R / D06 G / D13 B"]
        end

        S1 --> MCU
        S2 --> MCU
        S3 --> MCU
        S4 --> MCU
        MCU -.-> A1
        MCU -.-> A2
        MCU -.-> A3
        MCU -.-> A4
    end

    subgraph NETWORK["2. Network Layer (mosquitto/ + Wi-Fi)"]
        WIFI["Wi-Fi 802.11n/ac 2.4/5 GHz<br/>Pi to Laptop Hotspot or Lab LAN"]
        TLS["MQTT v3.1.1 over TLS 1.2/1.3 Port 8883<br/>CA Cert ca.crt, allow_anonymous false<br/>Per-Client Credentials & Topic ACLs"]
        WIFI --- TLS
    end

    subgraph DATA["3. Data & Rules Layer (backend/)"]
        direction LR
        BROKER["Eclipse Mosquitto Broker :8883<br/>LWT Monitoring & ACL Enforcement"]
        API["FastAPI Server<br/>backend/app.py"]
        DB["SQLite WAL Time-Series DB<br/>backend/database.py<br/>telemetry, actuator_events, alerts"]
        RULES["3-Level AQI Rules Engine<br/>backend/rules_engine.py<br/>Hysteresis, PIR Eco 60s, Override 120s"]

        BROKER --> API
        API --> DB
        API --> RULES
        RULES -.-> API
        API -.-> BROKER
    end

    subgraph APP["4. Application Layer (backend/static/)"]
        direction LR
        T1["Tab 1: Visual Kit Simulator<br/>Interactive HAT + 8 Modules<br/>Room Physics & 5 Presets"]
        T2["Tab 2: Live Monitoring Dashboard<br/>KPIs, Chart.js, Alerts, MQTT Inspector<br/>Remote Overrides & CSV Export"]
        T3["Tab 3: Interactive Wiring & Stage Guide<br/>HAT Pin Map & M1-M6 Tracker"]
    end

    subgraph CROSS["Cross-Cutting Concerns"]
        SEC["Security R9<br/>TLS 1.2/1.3 only, No :1883<br/>Random Passwords, Topic ACLs<br/>Gitleaks CI Hygiene"]
        ENG["Energy R10<br/>Live current_ma SimAdapter<br/>USB Power Meter Idle/Eco/Active<br/>10,000 mAh 5V UPS 85% Eff:<br/>T_hrs = 10000 x 0.85 / I_avg"]
    end

    %% Uplink sense -> network -> data -> app (solid arrows)
    MCU -->|"Uplink: telemetry, status/LWT, ack (QoS 1)"| WIFI
    TLS -->|"Encrypted MQTT Frames"| BROKER
    API -->|"WS /ws/live + REST JSON / CSV"| T1
    API -->|"WS /ws/live + REST JSON / CSV"| T2
    API -->|"Static Assets & Guide State"| T3

    %% Downlink control -> rules -> cmd -> act (dashed arrows)
    T1 -.->|"POST /api/sim/env, preset, button"| API
    T2 -.->|"POST /api/override"| API
    BROKER -.->|"Downlink: /cmd & /sim/env (QoS 1)"| TLS
    WIFI -.->|"TLS MQTT Downlink"| MCU

    %% Cross-cutting bindings
    SEC -.->|"Enforced across"| NETWORK
    SEC -.->|"Auth & Secrets"| DATA
    ENG -.->|"Telemetry current_ma"| PERCEPTION
    ENG -.->|"Duty-Cycle Analysis"| APP
```

> **Arrow Convention:** Solid arrows (`-->`) denote **uplink** data flow (`sense → network → data → app`). Dashed arrows (`-.->`) denote **downlink** control flow (`override / sim input → rules → /cmd → act`) and cross-cutting governance bindings.

### 1.1 Architecture Layer Summary & CSE 464 Traceability

| Layer | Core Components | Primary Modules / Files | CSE 464 Req(s) |
| :--- | :--- | :--- | :--- |
| **1. Perception (`pi_node/`)** | Sharp `GP2Y1010` Dust (`A0` + `D17`), `DHT11` (`D04`), `PIR` (`D27`), Push Button (`D22`), Raspberry Pi + Hanback `IoT Smart Server Plus` HAT, `BaseHardwareAdapter` (`SimAdapter` / `RPiAdapter`), `15 s` Offline Failsafe, DC Motor Fan (`D18/D23`), 5V Relay (`D24`), Buzzer (`D12`), RGB LED (`D05/D06/D13`) | `pi_node/main.py`, `pi_node/config.py`, `pi_node/hal/base.py`, `pi_node/hal/sim_adapter.py`, `pi_node/hal/rpi_adapter.py` | `R1`, `R2`, `R3`, `R10` |
| **2. Network (`mosquitto/`)** | Wi-Fi (`802.11n/ac` 2.4/5 GHz) link, Eclipse Mosquitto TLS 1.2/1.3 listener (`:8883`), zero plaintext `:1883`, `allow_anonymous false`, per-service PBKDF2 passwords, least-privilege topic ACLs (`pi_node`, `backend_service`), Retained birth + LWT | `mosquitto/config/mosquitto.conf`, `mosquitto/config/acl.conf`, `scripts/setup.py` | `R4`, `R5`, `R9` |
| **3. Data & Rules (`backend/`)** | FastAPI REST + WebSocket server, SQLite `WAL` time-series DB (`telemetry`, `actuator_events`, `alerts`), 3-level AQI Rules Engine (`GOOD`/`MODERATE`/`POOR` with hysteresis, `60 s` PIR Eco mode, `120 s` auto-expiring overrides), CSV exporter | `backend/app.py`, `backend/database.py`, `backend/rules_engine.py`, `compose.yaml` | `R5`, `R6`, `R8` |
| **4. Application (`backend/static/`)** | 3-tab Web UI (`http://localhost:8080`): Visual Kit Simulator (room physics + 5 presets), Live Monitoring Dashboard (KPIs, Chart.js, alerts, MQTT inspector, remote overrides, CSV export), Interactive Wiring & Stage Guide | `backend/static/index.html`, `backend/static/app.js`, `backend/static/styles.css` | `R7`, `R10` |
| **Cross-Cutting (`Security` & `Energy`)** | TLS 1.2/1.3 verification, secret scanning (`Gitleaks`), live `current_ma` estimation (`SimAdapter`), inline USB power meter measurements (`Idle` / `Eco` / `Active`), `10,000 mAh` 5V UPS runtime model at `85%` (`0.85`) efficiency ($T_{\text{hrs}} = \frac{10000 \times 0.85}{I_{\text{avg}}}$) | `scripts/verify_tls_security.py`, `.github/workflows/ci-hygiene.yml`, `docs/EVALUATION_EVIDENCE.md` | `R9`, `R10` |

### 1.2 Hardware Abstraction Layer (HAL) Parity (`FR-02`)

Firmware business logic in `pi_node/main.py` interacts strictly with `BaseHardwareAdapter` (`pi_node/hal/base.py`) and never branches on `HARDWARE_MODE` directly:
- **`HARDWARE_MODE=sim` (`SimAdapter`):** Runs closed-loop room physics (particulate injection & ventilation decay, humidity/temperature drift, virtual PIR/button events, and per-actuator `current_ma` estimation) so the entire stack can be demonstrated and verified identically without physical hardware.
- **`HARDWARE_MODE=rpi` (`RPiAdapter`):** Interfaces directly with the Hanback `IoT Smart Server Plus` HAT (`A0` over SPI `MCP3208` or I2C `ADS7828` via `RPI_ADC_BUS=auto`, plus conflict-free GPIO/PWM pins).

---

## 2. End-to-End Closed-Loop Sequence Diagram

AeroPulse executes a deterministic **`2.0 s ± 150 ms`** sense-publish-decide-actuate cycle (`NFR-01`) with a target closed-loop downlink latency of **`< 500 ms` (p95)** on the local Wi-Fi hotspot or Docker bridge LAN (`NFR-02`).

In `pi_node`, the Sharp `GP2Y1010` optical dust sensor is sampled via a `280 µs` IR LED pulse (`D17`) on HAT ADC channel `A0` and calibrated from raw voltage $V_{\text{out}}$ to physical mass concentration ($\mu\text{g/m}^3$) using:

$$\text{PM2.5} = \text{clamp}\!\left(\frac{V_{\text{out}} - V_0}{0.005},\; 0,\; 500\right), \quad V_0 = 0.6\text{ V}$$

```mermaid
sequenceDiagram
    autonumber
    participant Sensors as Sensors / HAT ADC
    participant Pi as pi_node (HAL + Main Loop)
    participant Broker as Mosquitto (:8883 TLS)
    participant Backend as FastAPI + AQI Rules Engine
    participant DB as SQLite (WAL)
    participant UI as Browser UI (WS /ws/live)
    participant Actuators as HAT Actuators

    Note over Sensors,Actuators: Normal 2.0 s Closed-Loop Telemetry & Control Cycle (NFR-01 / NFR-02)

    Pi->>Sensors: Trigger D17 280 us LED pulse and read A0 ADC, DHT11 (D04), PIR (D27), SWITCH (D22)
    Sensors-->>Pi: Raw V_out, temp_c, humidity, occupied, button_state
    Pi->>Pi: Calibrate PM2.5 = clamp((V_out - 0.6) / 0.005, 0, 500) & compute current_ma

    Pi->>Broker: PUBLISH lab/airquality/pi-01/telemetry (QoS 1, TLS 1.2/1.3)
    Broker->>Backend: Deliver /telemetry JSON frame
    Backend->>DB: INSERT INTO telemetry (...)
    Backend->>Backend: AQIRulesEngine evaluates hysteresis, PIR 60s Eco timer & 120s override TTL
    Backend->>DB: INSERT INTO actuator_events & alerts (on transition / Eco / fault)

    Backend->>Broker: PUBLISH lab/airquality/pi-01/cmd (QoS 1, cmd_id, ts, mode, targets)
    Backend-->>UI: WS push {type: "telemetry" | "alert" | "mqtt_frame"}

    Broker-->>Pi: Deliver /cmd JSON payload
    Pi->>Actuators: HAL drives Fan PWM (D18/D23), Relay (D24), RGB LED (D05/D06/D13), Buzzer (D12)
    Actuators-->>Pi: Output state applied

    Pi->>Broker: PUBLISH lab/airquality/pi-01/ack (QoS 1: cmd_id, applied, latency_ms, ts)
    Broker->>Backend: Deliver /ack
    Backend->>DB: Update actuator_events latency_ms & rolling avg in /api/health

    alt Manual Override via Dashboard or Local SWITCH (D22)
        UI-->>Backend: POST /api/override {mode: force_on | force_off | silence_buzzer | auto}
        Note right of Pi: Or user presses physical/virtual SWITCH (D22)
        Backend->>Backend: Activate override with 120s auto-expiry timer
        Backend->>Broker: PUBLISH lab/airquality/pi-01/cmd (source: override | button, led: blue)
        Broker-->>Pi: Deliver override /cmd
        Pi->>Actuators: Apply override state & publish /ack
    end

    opt Offline Local Safety Failsafe (Broker Disconnected > 15 s)
        Pi--xBroker: MQTT keepalive / reconnect timeout exceeds 15 s
        Note over Pi,Actuators: pi_node/main.py enters autonomous local safety loop
        Pi->>Pi: Evaluate local PM2.5 / Humidity / Temp hysteresis thresholds
        Pi->>Actuators: Drive Fan, Relay, RGB LED, Buzzer locally (mode = failsafe)
        Broker-->>Pi: MQTT TLS connection restored
        Pi->>Broker: Re-publish retained /status (online: true) & resume yielding to /cmd
    end
```

### 2.1 Closed-Loop Timing & Latency Budget (`NFR-01`, `NFR-02`)
1. **Sensor Acquisition (`~25–50 ms`):** `GP2Y1010` `280 µs` pulse + `DHT11` single-wire read + `PIR`/`SWITCH` GPIO read.
2. **Uplink Telemetry (`< 50 ms` LAN):** `pi_node` publishes QoS 1 JSON over persistent TLS 1.2/1.3 TCP socket to Mosquitto (`:8883`).
3. **Persistence & Rules Evaluation (`< 15 ms`):** FastAPI writes `telemetry` to SQLite `WAL` and runs `AQIRulesEngine.evaluate()`.
4. **Downlink Command & Actuation (`< 100 ms`):** Mosquitto delivers `/cmd` (QoS 1) to `pi_node`, HAL updates PWM/GPIO outputs, and `pi_node` returns `/ack` with `latency_ms = (ack_ts - cmd_ts) * 1000`, keeping p95 closed-loop latency well below `500 ms`.

---

## 3. 3-Level AQI Finite State Machine (`GOOD`, `MODERATE`, `POOR`), Hysteresis & PIR Eco Mode

To prevent rapid actuator chatter when air quality hovers near a boundary (e.g., `PM2.5` oscillating around `35.0 µg/m³`), `backend/rules_engine.py` implements a **3-level Finite State Machine (FSM)** with explicit asymmetric **entry** (`ANY` threshold exceeded) and **exit** (`ALL` thresholds below recovery bound) hysteresis deadbands.

```mermaid
stateDiagram-v2
    [*] --> GOOD : Startup / Clean Air

    state GOOD {
        [*] --> GOOD_Idle
        GOOD_Idle : RGB LED = green
        GOOD_Idle : Fan 0% | Relay OFF | Buzzer OFF
    }

    state MODERATE {
        [*] --> MODERATE_Occupied
        MODERATE_Occupied : RGB LED = yellow
        MODERATE_Occupied : Fan 60% | Relay ON | Buzzer OFF
        MODERATE_Eco : RGB LED = yellow (Eco)
        MODERATE_Eco : Fan 35% | Relay OFF | Buzzer OFF

        MODERATE_Occupied --> MODERATE_Eco : No PIR motion >= 60 s
        MODERATE_Eco --> MODERATE_Occupied : PIR motion detected
    }

    state POOR {
        [*] --> POOR_Occupied
        POOR_Occupied : RGB LED = red
        POOR_Occupied : Fan 100% | Relay ON | Buzzer Pulsing
        POOR_Unoccupied : RGB LED = red
        POOR_Unoccupied : Fan 100% | Relay ON | Buzzer OFF (Alert Active)

        POOR_Occupied --> POOR_Unoccupied : No PIR motion >= 60 s
        POOR_Unoccupied --> POOR_Occupied : PIR motion detected
    }

    state Manual_Override {
        [*] --> Override_Active
        Override_Active : Modes - force_on / force_off / silence_buzzer
        Override_Active : RGB LED = blue (force_on or force_off)
        Override_Active : Auto-expires after 120 s
    }

    GOOD --> MODERATE : ANY PM2.5 >= 35.0, Hum >= 65.0, Temp >= 28.0
    MODERATE --> POOR : ANY PM2.5 >= 75.0, Hum >= 75.0, Temp >= 32.0
    GOOD --> POOR : Sudden Spike - ANY PM2.5 >= 75.0, Hum >= 75.0, Temp >= 32.0

    POOR --> MODERATE : Step-Down - ALL PM2.5 <= 65.0, Hum <= 68.0, Temp <= 30.0
    MODERATE --> GOOD : ALL PM2.5 <= 28.0, Hum <= 58.0, Temp <= 26.0

    GOOD --> Manual_Override : Dashboard / D22 Override
    MODERATE --> Manual_Override : Dashboard / D22 Override
    POOR --> Manual_Override : Dashboard / D22 Override
    Manual_Override --> GOOD : mode=auto or 120s TTL expiry (re-evaluate AQI)
```

### 3.1 Transition Semantics
- **Single-Sample Escalation (`GOOD → MODERATE`, `MODERATE → POOR`, and direct `GOOD → POOR`):** Crossing any `POOR` threshold during a sudden soldering-flux spike escalates **directly** from `GOOD` to `POOR` within a single `2.0 s` cycle so exhaust fans immediately reach `100%`.
- **Mandatory Step-Down De-escalation (`POOR → MODERATE → GOOD`):** When `POOR` conditions clear (`PM2.5 <= 65.0` AND `Humidity <= 68.0` AND `Temp <= 30.0`), the FSM steps down to `MODERATE` rather than jumping straight to `GOOD`. This maintains transitional ventilation (`60%` occupied / `35%` Eco) while residual fumes dissipate until all `MODERATE` exit bounds are satisfied.

### 3.2 Exact Hysteresis & Actuation Matrix (Aligned with `.env.example`)

| AQI State | Entry Condition (`ANY` triggers escalation) | Exit Condition (`ALL` required to step down) | RGB LED | Occupied Actuation | Unoccupied Eco Actuation (`>= 60 s` no PIR) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`GOOD`** | Default clean air | — | `green` | Fan `0%`, Relay `OFF`, Buzzer `OFF` | Fan `0%`, Relay `OFF`, Buzzer `OFF` |
| **`MODERATE`** | `PM2.5 >= 35.0 µg/m³` OR `Humidity >= 65.0 %RH` OR `Temp >= 28.0 °C` *(or step-down from `POOR`)* | `PM2.5 <= 28.0 µg/m³` AND `Humidity <= 58.0 %RH` AND `Temp <= 26.0 °C` *(→ `GOOD`)* | `yellow` | Fan `60%`, Relay `ON`, Buzzer `OFF` | Fan `35%`, Relay `OFF`, Buzzer `OFF` *(Eco Mode)* |
| **`POOR`** | `PM2.5 >= 75.0 µg/m³` OR `Humidity >= 75.0 %RH` OR `Temp >= 32.0 °C` *(from `GOOD` or `MODERATE`)* | `PM2.5 <= 65.0 µg/m³` AND `Humidity <= 68.0 %RH` AND `Temp <= 30.0 °C` *(→ `MODERATE`)* | `red` | Fan `100%`, Relay `ON`, Buzzer `ON` *(pulsing)* | Fan `100%`, Relay `ON`, Buzzer `OFF` *(dashboard alert remains active)* |

#### Frozen Environment Configuration Keys (`.env.example`)
| Parameter Key | Default Value | Role in FSM |
| :--- | :--- | :--- |
| `PM25_MODERATE_ON` / `PM25_MODERATE_OFF` | `35.0` / `28.0` `µg/m³` | Particulate hysteresis deadband (`7.0 µg/m³` span) |
| `PM25_POOR_ON` / `PM25_POOR_OFF` | `75.0` / `65.0` `µg/m³` | Critical particulate hysteresis deadband (`10.0 µg/m³` span) |
| `HUMIDITY_MODERATE_ON` / `HUMIDITY_MODERATE_OFF` | `65.0` / `58.0` `%RH` | Relative humidity moderate deadband (`7.0 %RH` span) |
| `HUMIDITY_POOR_ON` / `HUMIDITY_POOR_OFF` | `75.0` / `68.0` `%RH` | Relative humidity critical deadband (`7.0 %RH` span) |
| `TEMP_MODERATE_ON` / `TEMP_MODERATE_OFF` | `28.0` / `26.0` `°C` | Thermal moderate deadband (`2.0 °C` span) |
| `TEMP_POOR_ON` / `TEMP_POOR_OFF` | `32.0` / `30.0` `°C` | Thermal critical deadband (`2.0 °C` span) |
| `OCCUPANCY_TIMEOUT_S` | `60` `s` | Continuous no-PIR-motion window before Eco scaling |
| `OVERRIDE_DEFAULT_DURATION_S` | `120` `s` | Mandatory auto-expiry TTL for manual overrides |

### 3.3 PIR Occupancy-Aware Eco Mode (`OCCUPANCY_TIMEOUT_S = 60 s`)
- The Rules Engine tracks `last_motion_ts` whenever the `PIR` sensor (`D27`) reports `occupied = true`.
- Once `(now - last_motion_ts) >= 60 s` continuously:
  - In **`MODERATE`** AQI, the Rules Engine transitions from `MODERATE_Occupied` (`Fan 60%`, `Relay ON`) to `MODERATE_Eco` (`Fan 35%`, `Relay OFF`), cutting actuator current draw while preserving background air circulation and logging an Eco-mode alert event.
  - In **`POOR`** AQI, the Rules Engine keeps `Fan 100%` and `Relay ON` to protect lab equipment and purge hazardous soldering fumes before the next lab session, while silencing the local audible `Buzzer` (`OFF`) since nobody is in the room (the critical dashboard alert remains active).
  - In **`GOOD`** AQI, actuators remain idle (`Fan 0%`, `Relay OFF`, `Buzzer OFF`) regardless of occupancy.
- Any new `PIR` motion event (`occupied = true`) immediately restores `Occupied` actuation on the next `2.0 s` evaluation cycle.

---

## 4. Manual Overrides & Offline Local Safety Failsafe

### 4.1 Manual Override Specification (`FR-06`)

Authorized users can issue manual overrides either remotely from the Dashboard (`POST /api/override`) or locally via the physical/virtual Push Button (`SWITCH` on `D22`). Every non-`auto` override carries a countdown timer defaulting to **`OVERRIDE_DEFAULT_DURATION_S = 120 s`** so an operator can never accidentally leave an active lab unventilated.

| Override `mode` | Fan Speed | Relay (`D24`) | RGB LED (`D05/D06/D13`) | Buzzer (`D12`) | Trigger Sources | Auto-Expiry Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`auto`** | Controlled by AQI FSM | Controlled by AQI FSM | `green` / `yellow` / `red` | Controlled by AQI FSM | Dashboard (`POST /api/override`), `D22` toggle, or TTL expiry | N/A (default autonomous state) |
| **`force_on`** | `100%` | `ON` | **`blue`** | `OFF` | Dashboard (`POST /api/override`) or `D22` button press | Reverts automatically to `auto` after `120 s` |
| **`force_off`** | `0%` | `OFF` | **`blue`** | `OFF` | Dashboard (`POST /api/override`) | Reverts automatically to `auto` after `120 s` |
| **`silence_buzzer`** | Controlled by AQI FSM | Controlled by AQI FSM | `green` / `yellow` / `red` *(reflects true AQI)* | **`OFF`** *(muted)* | Dashboard (`POST /api/override`) or `D22` press during `POOR` alarm | Reverts automatically to `auto` after `120 s` |

- **Local Push Button (`D22`) Behavior:** Pressing `SWITCH` (`D22`) emits a `button_press` event; if the system is currently in an active `POOR` alarm with buzzer sounding, it triggers `silence_buzzer` (`120 s`) or toggles `force_on` (`120 s`) depending on current override state, and pressing again restores `auto`.

### 4.2 Offline Local Safety Failsafe (`FR-07`, `NFR-04`)

Because a Wi-Fi drop or laptop backend restart must never leave a soldering lab without ventilation during a fume spike, `pi_node/main.py` maintains a broker connectivity watchdog:

1. **Detection (`> 15 s` Disconnect):** While `pi_node` is disconnected from the Mosquitto TLS broker (or fails to receive `CONNACK`/keepalive) for more than **`15 s`**, `pi_node` enters **Autonomous Local Failsafe Mode** (`mode = "failsafe"`).
2. **Local Control Loop:** `pi_node/main.py` continues executing its `2.0 s` sensor loop and evaluates the exact same hysteresis thresholds (`PM2.5`, `Humidity`, `Temp`, and `60 s` local PIR timer) directly on the Raspberry Pi, driving `Fan`, `Relay`, `RGB LED`, and `Buzzer` via `BaseHardwareAdapter` without waiting for `/cmd`.
3. **Clean Recovery on Reconnect:** Once `paho-mqtt` reconnects to Mosquitto (`:8883`), `pi_node`:
   - Re-publishes its retained birth message on `lab/airquality/pi-01/status` (`online: true`),
   - Resumes publishing `2.0 s` calibrated frames on `lab/airquality/pi-01/telemetry` (reporting its recovery state), and
   - Yields actuator authority back to incoming backend `lab/airquality/pi-01/cmd` commands on the next closed-loop cycle.
