# AeroPulse — Hanback `IoT Smart Server Plus` HAT Wiring Guide

> **Product:** **AeroPulse** — Autonomous Lab Air Quality Sensing & Closed-Loop Ventilation IoT Platform  
> **Repository:** `AIU-SoftWave/aeropulse` · **Milestone:** `M1` · **Issue:** `#4`  
> **Owner:** `@mostafaelbhary` · **Team:** `@AIU-SoftWave/aeropulse-core` (`@AbooSalh`, `@Mostafa-abozead`, `@yomnaElmenawy`, `@Slim-Hady`, `@mostafaelbhary`)  
> **Course Traceability:** CSE 464 `R1` (Sensing + Digital Bus), `R2` (Actuation), IEEE Report Section 3 (Hardware & Wiring Diagram)  
> **Aligned Contracts:** [`AGENTS.md`](../AGENTS.md) · [`docs/REQUIREMENTS.md`](./REQUIREMENTS.md) · [`.agents/rules/iot-hardware-safety.md`](../.agents/rules/iot-hardware-safety.md) · [`.agents/skills/rpi-hardware-bringup/SKILL.md`](../.agents/skills/rpi-hardware-bringup/SKILL.md)

---

## 1. Board Overview & Verified Silkscreen Layout (`IoT Smart Server Plus` HAT)

The **Hanback Electronics `IoT Smart Server Plus` HAT** stacks directly onto the Raspberry Pi 40-pin header and breaks out regulated power rails, BCM GPIO signals, dedicated digital bus headers, and an onboard 8-channel Analog-to-Digital Converter (ADC). Every label in this guide matches the **physical board silkscreen**.

### 1.1 Physical Subsystems & Silkscreen Headers

| HAT Subsystem | Silkscreen Labels | Electrical & Functional Description |
| :--- | :--- | :--- |
| **Power Input & Protection** | `5V DC` barrel jack, `F1`, `SW1` (`ON` arrow), `LED2` (`PWR`) | Main `5V` DC barrel supply protected by resettable polyfuse `F1`. Slide switch `SW1` controls HAT rail power (slide toward the `ON` arrow only after wiring is verified). Green/red `PWR` LED (`LED2`) confirms live rail power. |
| **40-Pin BCM GPIO Breakout** | `D00`–`D27`, `3V3`, `5V`, `GND` | Direct breakout of the Raspberry Pi 40-pin header using Broadcom (`BCM`) numbering (`D00`–`D27`). **All GPIO signal pins operate at `3.3V` logic.** |
| **Center Power Distribution Strips** | `5V`, `GND` | Dedicated center-board `5V` and `GND` pin rails for powering high-draw `5V` modules (DC Motor fan, 5V Relay, PIR) without cluttering the GPIO header. |
| **Bottom Digital Bus Headers** | `I2C` (`3V3`, `GND`, `SCL`, `SDA`) · `SPI` (`3V3`, `GND`, `SCLK`, `MISO`, `MOSI`) | Dedicated `3.3V` bus headers wired to `D02`/`D03` (`I2C1`) and `D07`–`D11` (`SPI0`). The `I2C` header remains **free for future NDIR $\text{CO}_2$ / VOC expansion**. |
| **8-Channel Analog ADC Header** | `A0`–`A7` arranged in `V`, `G`, `S` rows | 3-row analog header (`V` = `5V` VCC, `G` = `GND`, `S` = analog signal input). Read digitally by the Raspberry Pi over the HAT's onboard ADC (`MCP3208` on SPI `/dev/spidev0.0` or `ADS7828` on I2C `0x48`), selected via `RPI_ADC_BUS=auto` in `.env` (satisfies CSE 464 `R1` digital-bus sensing). |

### 1.2 HAT & 8-Module System Wiring Diagram

```mermaid
flowchart LR
    subgraph PWR["Power & Protection"]
        JACK["5V DC Barrel Jack"] --> FUSE["Polyfuse F1"] --> SW1["SW1 Slide Switch (ON Arrow)"] --> PWRLED["LED2 (PWR)"]
        SW1 --> RAILS["Center 5V / 3V3 / GND Rails"]
    end

    subgraph RESERVED["Reserved HAT Bus Domains (DO NOT Assign GPIO Modules)"]
        EEPROM["HAT ID EEPROM: D00 (ID_SD), D01 (ID_SC)"]
        I2CBUS["I2C1 Header: D02 (SDA), D03 (SCL) - Free CO2/VOC Expansion"]
        SPIBUS["SPI0 Header & Internal ADC: D07-D11 (CE1, CE0, MISO, MOSI, SCLK)"]
        UARTBUS["UART0 Console: D14 (TXD), D15 (RXD)"]
    end

    subgraph ADC["8-Channel HAT ADC (A0-A7: V / G / S Rows)"]
        A0["A0 (V=5V, G=GND, S=Signal)"]
        ADCBUS["Onboard ADC: MCP3208 (SPI0) / ADS7828 (I2C1) via RPI_ADC_BUS=auto"]
        A0 --> ADCBUS
    end

    subgraph SENSORS["Perception Sensors & Local Input"]
        DUST["1. Sharp GP2Y1010 Dust: VCC, GND, V0, LED"]
        DHT["2. DHT11 (J21): VCC, GND, DHT11"]
        PIR["3. PIR (J6): VCC, GND, PIR"]
        BTN["4. Push Button (SWITCH): VCC, GND, SW"]
    end

    subgraph GPIO["40-Pin BCM GPIO Breakout (Conflict-Free Pins)"]
        P_D17["D17 (LED Pulse Out)"]
        P_D04["D04 (Single-Wire)"]
        P_D27["D27 (Digital In)"]
        P_D22["D22 (Pull-Up In)"]
        P_D18_23["D18 (HW PWM) + D23 (DIR)"]
        P_D24["D24 (Digital Out)"]
        P_D12["D12 (PWM Out)"]
        P_RGB["D05 (R), D06 (G), D13 (B)"]
    end

    subgraph ACTUATORS["Ventilation & Alert Actuators"]
        MOTOR["5. DC Motor (MOTOR): VCC, GND, DC_A, DC_B"]
        RELAY["6. 5V Relay (SRD-05VDC-SL-C): VCC, GND, RELAY + NO/COM/NC"]
        BUZZER["7. BUZZER: VCC, GND, BUZZER"]
        RGB["8. RGB LED (LD1): GND, B, G, R"]
    end

    DUST -- "V0 -> S, VCC -> V, GND -> G" --> A0
    P_D17 -- "LED 280 us Pulse" --> DUST
    DHT <-->|"DHT11 (3V3)"| P_D04
    PIR -- "PIR (5V VCC, 3.3V-safe Out)" --> P_D27
    BTN -- "SW (3V3)" --> P_D22

    P_D18_23 -- "DC_A -> D18, DC_B -> D23 (5V)" --> MOTOR
    P_D24 -- "RELAY (5V)" --> RELAY
    P_D12 -- "BUZZER (3V3)" --> BUZZER
    P_RGB -- "R/G/B (Common GND)" --> RGB
    ADCBUS -. "Digital Bus Read" .-> SPIBUS
    ADCBUS -. "Optional I2C ADC" .-> I2CBUS
```

---

## 2. Reserved & Forbidden Pins (Bus Collision Prevention)

The Raspberry Pi 40-pin header allocates dedicated hardware pins for HAT identification, I2C, SPI, and UART. Assigning general GPIO sensors or actuators to these pins causes bus contention, failed ADC reads, or boot/console lockups.

| BCM Pins | Hardware Function | HAT Subsystem / Role | Assignment Policy |
| :--- | :--- | :--- | :--- |
| **`D00`, `D01`** | `ID_SD` / `ID_SC` (HAT ID EEPROM) | Hardware HAT auto-probe at boot | **FORBIDDEN** — Never assign to any sensor or actuator. |
| **`D02`, `D03`** | `I2C1` (`SDA` / `SCL`) | Bottom `I2C` header (`3V3, GND, SCL, SDA`) & optional `ADS7828` (`0x48`) ADC | **RESERVED** — Keep free for onboard/expansion I2C devices (e.g., future NDIR $\text{CO}_2$ / VOC sensor). |
| **`D07`–`D11`** | `SPI0` (`D07` `CE1`, `D08` `CE0`, `D09` `MISO`, `D10` `MOSI`, `D11` `SCLK`) | Bottom `SPI` header & onboard `MCP3208` (`/dev/spidev0.0`) ADC for `A0–A7` | **RESERVED** — Required by the `A0` dust sensor ADC channel; never assign as general GPIO. |
| **`D14`, `D15`** | `UART0` (`TXD` / `RXD`) | Serial debug console | **FORBIDDEN** — Keep free to avoid boot/serial interference. |

---

## 3. Conflict-Free 8-Module Pin-by-Pin Wiring Map

All 8 AeroPulse kit modules connect to verified, collision-free BCM pins matching [`AGENTS.md`](../AGENTS.md) and [`docs/REQUIREMENTS.md`](./REQUIREMENTS.md).

### 3.1 Module Wiring Table (Exact Kit Silkscreen Pin Labels)

| # | Kit Module (Silkscreen Name) | Module Silkscreen Pins | HAT Destination Pins | Power Rail | Signal / Bus Type | Hardware & Firmware Notes |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Sharp `GP2Y1010` Optical Dust Sensor** | `VCC`, `GND`, `V0`, `LED` | `V0` → `A0` (`S` row)<br>`LED` → `D17`<br>`VCC` → `A0` `V` (`5V`)<br>`GND` → `A0` `G` (`GND`) | `5V` (sensor `VCC`) | Analog ADC (`A0` via SPI/I2C) + Digital Out (`D17`, `280 µs` pulse) | Verify `V0` output remains within HAT ADC input range (`0–3.3V` / divider-safe); clean-air baseline `DUST_V0 = 0.6 V` configurable in `pi_node/config.py` (`FR-01`). |
| **2** | **`DHT11` (`J21`) Temp & Humidity** | `VCC`, `GND`, `DHT11` | `VCC` → `3V3`<br>`GND` → `GND`<br>`DHT11` → `D04` | `3V3` | Single-Wire Digital Bidirectional | Keep polling interval `>= 2.0 s` (`NFR-01`) to respect `DHT11` hardware recovery timing; checksum errors trigger fault tolerance (`FR-03`). |
| **3** | **`PIR` (`J6`) Motion Sensor** | `VCC`, `GND`, `PIR` | `VCC` → `5V`<br>`GND` → `GND`<br>`PIR` → `D27` | `5V` | Digital Input (`3.3V`-safe HIGH on motion) | Module runs on `5V` power rail while its `PIR` signal pin typically outputs `~3.3V` HIGH; **verify signal voltage with a multimeter before direct GPIO connection**. |
| **4** | **Push Button (`SWITCH`)** | `VCC`, `GND`, `SW` | `VCC` → `3V3`<br>`GND` → `GND`<br>`SW` → `D22` | `3V3` | Digital Input (Pull-Up) | Toggles local manual override (`force_on` / `auto`) or silences `POOR` buzzer (`FR-06`). |
| **5** | **DC Motor (`MOTOR`)** | `VCC`, `GND`, `DC_A`, `DC_B` | `VCC` → `5V`<br>`GND` → `GND`<br>`DC_A` → `D18`<br>`DC_B` → `D23` | `5V` | Hardware PWM (`D18`) + Digital DIR (`D23`) | Built-in H-bridge driver on kit module; firmware drives `0%` (`GOOD`), `35%` (`MODERATE` Eco), `60%` (`MODERATE` Occupied), `100%` (`POOR` / `force_on`). |
| **6** | **5V Relay (`SRD-05VDC-SL-C`)** | `VCC`, `GND`, `RELAY` (+ `NO`, `COM`, `NC` screw terminal) | `VCC` → `5V`<br>`GND` → `GND`<br>`RELAY` → `D24` | `5V` | Digital Output | Confirm active-HIGH vs active-LOW trigger polarity during M4 (`RELAY_ACTIVE_HIGH` in `.env`); **dry-contact / low-voltage DC indicator loads only**. |
| **7** | **`BUZZER`** | `VCC`, `GND`, `BUZZER` | `VCC` → `3V3`<br>`GND` → `GND`<br>`BUZZER` → `D12` | `3V3` | PWM Output (`D12`) | Sounds pulsing alarm only during occupied `POOR` AQI; muted automatically when lab is unoccupied or via `silence_buzzer`. |
| **8** | **`RGB LED` (`LD1`)** | `GND`, `B`, `G`, `R` | `GND` → `GND`<br>`R` → `D05`<br>`G` → `D06`<br>`B` → `D13` | Common `GND` | 3× Digital / PWM Outputs | Traffic-light status: `green` (`GOOD`), `yellow` (`MODERATE`), `red` (`POOR`), `blue` (`force_on` / `force_off` override). |

### 3.2 Complete `D00–D27` & `A0–A7` Pin-Utilization Audit (Zero Collisions)

Every Broadcom GPIO pin (`D00–D27`) and analog ADC channel (`A0–A7`) on the HAT is accounted for below, proving **zero overlaps**:

| Pin | Status | Assigned Module / Reserved Bus | Signal Direction / Role | Collision Check |
| :--- | :--- | :--- | :--- | :--- |
| **`D00`** | Reserved | HAT ID EEPROM (`ID_SD`) | System EEPROM | Clear |
| **`D01`** | Reserved | HAT ID EEPROM (`ID_SC`) | System EEPROM | Clear |
| **`D02`** | Reserved | Hardware `I2C1` (`SDA`) | HAT `I2C` header / optional `ADS7828` ADC / future $\text{CO}_2$ | Clear |
| **`D03`** | Reserved | Hardware `I2C1` (`SCL`) | HAT `I2C` header / optional `ADS7828` ADC / future $\text{CO}_2$ | Clear |
| **`D04`** | **Used** | **`DHT11`** (`J21`) → `DHT11` pin | Single-wire Temp & Humidity (`3V3`) | **Unique** |
| **`D05`** | **Used** | **`RGB LED`** (`LD1`) → `R` pin | Red LED channel output | **Unique** |
| **`D06`** | **Used** | **`RGB LED`** (`LD1`) → `G` pin | Green LED channel output | **Unique** |
| **`D07`** | Reserved | Hardware `SPI0` (`CE1`) | HAT `SPI` header | Clear |
| **`D08`** | Reserved | Hardware `SPI0` (`CE0`) | HAT `SPI` header / `MCP3208` chip select | Clear |
| **`D09`** | Reserved | Hardware `SPI0` (`MISO`) | HAT `SPI` header / `MCP3208` data in | Clear |
| **`D10`** | Reserved | Hardware `SPI0` (`MOSI`) | HAT `SPI` header / `MCP3208` data out | Clear |
| **`D11`** | Reserved | Hardware `SPI0` (`SCLK`) | HAT `SPI` header / `MCP3208` clock | Clear |
| **`D12`** | **Used** | **`BUZZER`** → `BUZZER` pin | Audible PWM alarm output (`3V3`) | **Unique** |
| **`D13`** | **Used** | **`RGB LED`** (`LD1`) → `B` pin | Blue LED channel output | **Unique** |
| **`D14`** | Reserved | Hardware `UART0` (`TXD`) | Serial console | Clear |
| **`D15`** | Reserved | Hardware `UART0` (`RXD`) | Serial console | Clear |
| **`D16`** | Free | *Unassigned* | Spare GPIO | Clear |
| **`D17`** | **Used** | **Sharp `GP2Y1010`** → `LED` pin | `280 µs` IR LED excitation pulse | **Unique** |
| **`D18`** | **Used** | **DC Motor (`MOTOR`)** → `DC_A` pin | Hardware PWM speed control (`PWM0`) | **Unique** |
| **`D19`** | Free | *Unassigned* | Spare GPIO | Clear |
| **`D20`** | Free | *Unassigned* | Spare GPIO | Clear |
| **`D21`** | Free | *Unassigned* | Spare GPIO | Clear |
| **`D22`** | **Used** | **Push Button (`SWITCH`)** → `SW` pin | Local override input (pull-up, `3V3`) | **Unique** |
| **`D23`** | **Used** | **DC Motor (`MOTOR`)** → `DC_B` pin | Motor direction control (`DIR`) | **Unique** |
| **`D24`** | **Used** | **5V Relay (`SRD-05VDC-SL-C`)** → `RELAY` pin | Exhaust relay digital control | **Unique** |
| **`D25`** | Free | *Unassigned* | Spare GPIO | Clear |
| **`D26`** | Free | *Unassigned* | Spare GPIO | Clear |
| **`D27`** | **Used** | **`PIR` (`J6`)** → `PIR` pin | Motion occupancy digital input | **Unique** |
| **`A0`** | **Used** | **Sharp `GP2Y1010`** → `V0` (`S`), `VCC` (`V`), `GND` (`G`) | Analog dust voltage (`0–5V` sensor, ADC channel `0`) | **Unique** |
| **`A1`–`A7`** | Free | *Unassigned* | Spare HAT ADC channels (7 available) | Clear |

> **Power & Ground Header Pins:** `3V3`, `5V`, and `GND` pins on the 40-pin header and center power strips may be shared across modules within the HAT's `5V DC` polyfuse `F1` current budget.

---

## 4. Sharp `GP2Y1010` `280 µs` LED Pulse Timing & Calibration

The Sharp `GP2Y1010` optical dust sensor uses an internal infrared LED that **must be pulsed** rather than left continuously powered. Reading the analog output (`V0` on `A0`) at exactly **`280 µs`** inside a **`320 µs`** pulse window every **`10 ms` (`10,000 µs`)** yields stable particulate scattering measurements and prevents overheating the IR emitter.

### 4.1 `10 ms` (`10,000 µs`) Measurement Cycle Timing Diagram

```mermaid
sequenceDiagram
    autonumber
    participant FW as pi_node (RPiAdapter)
    participant D17 as GPIO D17 (GP2Y1010 LED)
    participant ADC as HAT ADC A0 (GP2Y1010 V0)

    Note over FW,ADC: 10 ms (10,000 us) Sharp GP2Y1010 Optical Sampling Cycle
    FW->>D17: t = 0 us — Drive LED pin active (IR LED ON)
    Note over FW,D17: Wait samplingTime = 280 us for optical pulse stabilization
    FW->>ADC: t = 280 us — Sample A0 (V0) via SPI MCP3208 / I2C ADS7828
    ADC-->>FW: Return raw ADC reading -> V_out (Volts)
    Note over FW,D17: Hold deltaTime = 40 us (total ON pulse = 320 us)
    FW->>D17: t = 320 us — Drive LED pin inactive (IR LED OFF)
    Note over FW,ADC: Sleep recovery sleepTime = 9,680 us (completes 10,000 us cycle)
    FW->>FW: Average sample window -> Calibrate V_out to PM2.5 (ug/m3)
```

### 4.2 Physical Unit Calibration Formula (`R1`, `FR-01`)

Per [`docs/REQUIREMENTS.md`](./REQUIREMENTS.md) (`FR-01`) and [`.agents/rules/iot-hardware-safety.md`](../.agents/rules/iot-hardware-safety.md), AeroPulse never publishes raw uncalibrated ADC integers as primary telemetry. `pi_node` averages valid `A0` voltage samples (`dust_v`, in Volts) and converts voltage to particulate mass concentration ($\mu\text{g/m}^3$):

$$\text{PM2.5} = \text{clamp}\!\left(\frac{V_{\text{out}} - V_0}{0.005},\; 0,\; 500\right)\;\mu\text{g/m}^3, \qquad V_0 = 0.6\text{ V}$$

- **`DUST_V0 = 0.6 V`:** Clean-air zero-dust baseline voltage (configurable in `pi_node/config.py` and calibrated against ambient clean lab air during M4).
- **`0.005 V / (µg/m³)` (`0.5 V` per `100 µg/m³`):** Sharp `GP2Y1010` linear transfer slope in the `0–500 µg/m³` operating range.
- **Fault Guard (`FR-03`):** If `V_out` is `NaN`, stuck at rail extremes (`<= 0.02 V` or `>= 4.95 V` indicating disconnected wire/ADC fault), or the ADC bus raises an I/O error, `pi_node` sets `fault` in telemetry, preserves safe ventilation, and alerts the dashboard without crashing.

---

## 5. Mandatory Electrical Safety Warnings

Follow every safety rule below during physical bench assembly and lab demonstrations (aligned with [`.agents/rules/iot-hardware-safety.md`](../.agents/rules/iot-hardware-safety.md)):

1. **STRICT `3.3V` GPIO LOGIC — NOT `5V` TOLERANT:**
   Raspberry Pi BCM GPIO pins (`D00–D27`) are strictly **`3.3V` CMOS logic** and are **NOT `5V` tolerant**. Feeding a `5V` signal directly into any GPIO input pin (`D04`, `D22`, `D27`, etc.) can permanently destroy the Raspberry Pi SoC. Always confirm module signal pins output `<= 3.3V` (or use HAT voltage conditioning/dividers) before connecting to GPIO inputs.
2. **POWER-OFF WIRING RULE (`SW1` OFF + UNPLUGGED):**
   Before inserting, removing, or relocating **any** jumper wire:
   - Slide `SW1` on the `IoT Smart Server Plus` HAT to **OFF** (opposite the `ON` arrow).
   - Unplug the `5V DC` barrel jack and Raspberry Pi USB power supply.
   - Double-check `VCC` (`5V` vs `3V3`) and `GND` polarity on both ends before sliding `SW1` back to **ON** and confirming `LED2` (`PWR`) lights normally. (If `LED2` dims or polyfuse `F1` warms up, switch `SW1` **OFF** immediately to check for a short.)
3. **NO `220V` AC MAINS ON `SRD-05VDC-SL-C` RELAY:**
   Although the `SRD-05VDC-SL-C` relay body carries high-voltage markings, exposed lab kit boards lack certified mains isolation enclosures. During student lab testing and demo evaluation, the relay screw terminals (`NO`, `COM`, `NC`) must **ONLY** switch safe **dry-contact or low-voltage DC (`<= 12V`–`24V`) loads** (such as a low-voltage indicator LED or DC exhaust fan). **NEVER wire `220V` AC mains** to the kit relay.
4. **KEEP `I2C` (`D02/D03`) FREE FOR FUTURE EXPANSION:**
   Do not repurpose the bottom `I2C` header (`3V3, GND, SCL, SDA` on `D02/D03`) for digital GPIO modules. Keeping `I2C1` clean preserves plug-and-play support for a future NDIR $\text{CO}_2$ (e.g., SCD40) or VOC gas sensor (`docs/REQUIREMENTS.md` Section 1.4).

---

## 6. Stage M4 Beginner-Friendly 1-Module-at-a-Time Bring-Up Checklist

Do **not** wire all 8 modules at once. Follow this incremental bring-up sequence from [`.agents/skills/rpi-hardware-bringup/SKILL.md`](../.agents/skills/rpi-hardware-bringup/SKILL.md) so any wiring or polarity issue is isolated immediately:

- [ ] **Step 0 — Pre-Wiring Safety & OS Bus Setup:**
  - Verify `SW1` is **OFF** and the `5V DC` barrel supply is unplugged.
  - Boot the Raspberry Pi, enable `SPI` and `I2C` via `sudo raspi-config` → *Interface Options*, and reboot if prompted.
- [ ] **Step 1 — Bare HAT Bus & ADC Detection (Issue `#13`):**
  - Mount the `IoT Smart Server Plus` HAT cleanly on the 40-pin header with no external modules attached.
  - Power on (`SW1` → **ON**, verify `LED2` `PWR`) and run:
    ```bash
    python3 scripts/check_rpi_hardware.py
    ```
  - Record whether the HAT's 8-channel ADC responds on SPI (`/dev/spidev0.0`, `MCP3208`) or I2C (`0x48`, `ADS7828`) and set `RPI_ADC_BUS` (`spi`, `i2c`, or `auto`) in `.env`.
- [ ] **Step 2 — `DHT11` (`J21` on `D04`):**
  - `SW1` **OFF** → wire `VCC → 3V3`, `GND → GND`, `DHT11 → D04` → `SW1` **ON**.
  - Run `python3 scripts/check_rpi_hardware.py --test dht11` and verify plausible room `temp_c` (°C) and `humidity` (%RH) every `2.0 s`.
- [ ] **Step 3 — `PIR` Motion Sensor (`J6` on `D27`):**
  - `SW1` **OFF** → wire `VCC → 5V`, `GND → GND` first; verify `PIR` signal pin rests at `0V` and triggers at `~3.3V` (not `5V`) with a multimeter, then connect `PIR → D27` → `SW1` **ON**.
  - Run `python3 scripts/check_rpi_hardware.py --test pir` and wave a hand in front of the dome to confirm `occupied` transitions `false → true`.
- [ ] **Step 4 — Push Button (`SWITCH` on `D22`):**
  - `SW1` **OFF** → wire `VCC → 3V3`, `GND → GND`, `SW → D22` → `SW1` **ON**.
  - Run `python3 scripts/check_rpi_hardware.py --test switch` and confirm press events register cleanly without bounce glitches.
- [ ] **Step 5 — Sharp `GP2Y1010` Dust Sensor (`A0` + `D17`) & `DUST_V0` Baseline:**
  - `SW1` **OFF** → wire `V0 → A0 (S)`, `VCC → A0 (V, 5V)`, `GND → A0 (G, GND)`, `LED → D17` → `SW1` **ON**.
  - Run `python3 scripts/check_rpi_hardware.py --test dust` in clean lab air, verify the `280 µs` pulse reading returns stable voltage `V_out` (`~0.5–0.7 V`), and record clean-air `DUST_V0` (default `0.6 V`) in `.env` / `pi_node/config.py`.
- [ ] **Step 6 — `RGB LED` (`LD1` on `D05`, `D06`, `D13`):**
  - `SW1` **OFF** → wire `GND → GND`, `R → D05`, `G → D06`, `B → D13` → `SW1` **ON**.
  - Run `python3 scripts/check_rpi_hardware.py --test rgb` and confirm pure `green`, `yellow`, `red`, and `blue` colors match the R/G/B channel mapping.
- [ ] **Step 7 — `BUZZER` (`D12`):**
  - `SW1` **OFF** → wire `VCC → 3V3`, `GND → GND`, `BUZZER → D12` → `SW1` **ON**.
  - Run `python3 scripts/check_rpi_hardware.py --test buzzer` and confirm a short audible tone pulses cleanly and stops on exit.
- [ ] **Step 8 — 5V Relay (`SRD-05VDC-SL-C` on `D24`) & Polarity Check:**
  - `SW1` **OFF** → wire `VCC → 5V`, `GND → GND`, `RELAY → D24` (leave `NO`/`COM`/`NC` unloaded or connected only to a low-voltage DC indicator) → `SW1` **ON**.
  - Run `python3 scripts/check_rpi_hardware.py --test relay` and confirm whether energizing the coil requires active-HIGH (`true`) or active-LOW (`false`); set `RELAY_ACTIVE_HIGH` in `.env` accordingly.
- [ ] **Step 9 — DC Motor Fan (`MOTOR` on `D18` PWM + `D23` DIR):**
  - `SW1` **OFF** → wire `VCC → 5V`, `GND → GND`, `DC_A → D18`, `DC_B → D23`, ensure blades are clear of cables → `SW1` **ON**.
  - Run `python3 scripts/check_rpi_hardware.py --test motor` and verify smooth speed stepping across `0% → 35% → 60% → 100% → 0%`.
- [ ] **Step 10 — Final Pre-Run Audit:**
  - Confirm no loose jumper strands, no pin collisions with `D00–D03`, `D07–D11`, `D14–D15`, and proceed to `HARDWARE_MODE=rpi` bring-up (`Issue #16`) in [`.agents/skills/rpi-hardware-bringup/SKILL.md`](../.agents/skills/rpi-hardware-bringup/SKILL.md).
