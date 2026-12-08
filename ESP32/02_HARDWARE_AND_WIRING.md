# 2. Hardware List & Step-by-Step Wiring Guide (ESP32)

This guide shows you **every part you need** and **every wire to connect** on a standard **ESP32 DevKit (ESP32-WROOM-32, 30-pin or 38-pin)**.

---

## 1. Safety Rules (Read Before Wiring!)

1. **Always unplug USB and external power** before adding, removing, or moving any wire.
2. **ESP32 GPIO pins are strictly 3.3V logic (NOT 5V tolerant):**
   - Never feed a `5V` signal directly into an ESP32 GPIO input pin.
   - Power `DHT11/DHT22` and the push button from **`3V3`**.
   - Check the **PIR sensor** `OUT` pin (most HC-SR501 modules output `3.3V` even when powered by `5V` — verify with a multimeter first).
   - For the **Sharp GP2Y1010** dust sensor, `V0` can reach `~3.5V–3.6V` at extreme dust levels. Use a simple **voltage divider** (e.g., `10kΩ` + `20kΩ` or `1kΩ` + `2kΩ`) if you want full protection on `GPIO34`, or stay within `0–3.3V`.
3. **Never power a DC Motor Fan directly from an ESP32 GPIO pin!**
   - An ESP32 pin can only supply `~12–20 mA`, while a DC fan draws `150–300 mA`.
   - Always drive the DC fan through a **MOSFET module (e.g., IRLZ44N / IRF520)** or **L298N / L9110S motor driver** powered from `5V`, with the ESP32 `GPIO18` connected only to the driver's PWM/input pin.
4. **Never connect 220V AC mains** to a breadboard relay module. Only switch safe low-voltage DC (`<= 12V–24V`) loads on the relay terminals.
5. **Common Ground (`GND`):** If you use an external `5V` supply for the fan/relay, connect its `GND` to the ESP32's `GND`.

---

## 2. Bill of Materials (Parts You Need)

| # | Component | Qty | Notes |
| :---: | :--- | :---: | :--- |
| 1 | **ESP32 DevKit** (`ESP32-WROOM-32`, 30-pin or 38-pin) | 1 | USB cable for power & flashing |
| 2 | **Sharp GP2Y1010AU0F** Optical Dust Sensor | 1 | Includes `150 Ω` resistor + `220 µF` capacitor (usually on the breakout board) |
| 3 | **DHT11** or **DHT22** Temp & Humidity Sensor | 1 | Module with built-in pull-up resistor preferred |
| 4 | **PIR Motion Sensor** (HC-SR501 or AM312) | 1 | Detects room occupancy |
| 5 | **Tactile Push Button** | 1 | Local manual override switch |
| 6 | **5V DC Fan + Motor Driver** (L298N / L9110S / MOSFET) | 1 | Controlled by PWM on `GPIO18` |
| 7 | **5V Single-Channel Relay Module** (`SRD-05VDC-SL-C`) | 1 | Auxiliary exhaust dry-contact switch |
| 8 | **Active or Passive Buzzer** (`3.3V–5V`) | 1 | Audible alarm for `POOR` AQI |
| 9 | **Common-Cathode RGB LED** + `3 × 220 Ω` resistors | 1 | Status indicator (`green`/`yellow`/`red`/`blue`) |
| 10 | *(Optional)* **I2C LCD 16×2** (`PCF8574`, addr `0x27`) | 1 | Shows live readings on the board |
| 11 | Breadboard + Male-to-Female / Male-to-Male Jumper Wires | 1 set | — |

---

## 3. Complete ESP32 Pin Map (Conflict-Free)

Why we chose these exact pins:
- **ADC1 only (`GPIO34`)** for analog dust reading — on ESP32, **ADC2 pins cannot be used while Wi-Fi is active**.
- **Avoids Flash pins (`GPIO6–11`)** — touching them crashes the ESP32.
- **Avoids Boot Strapping pins (`GPIO0`, `GPIO2`, `GPIO12`, `GPIO15`)** — prevents boot failures.
- **Avoids Serial USB pins (`GPIO1 TX`, `GPIO3 RX`)** — keeps Serial Monitor clean.

| AeroPulse Module | ESP32 GPIO | Pin Direction | Power | Notes |
| :--- | :---: | :---: | :---: | :--- |
| **Sharp GP2Y1010 Dust `V0`** | **`GPIO34`** | Analog In (ADC1) | `5V` (`VCC`) | Reads dust voltage (`0.0–3.3V`) |
| **Sharp GP2Y1010 Dust `LED`** | **`GPIO17`** | Digital Out | — | `280 µs` IR LED pulse before reading `GPIO34` |
| **DHT11 / DHT22 Data** | **`GPIO4`** | Digital I/O | `3V3` | Temperature (°C) & Humidity (%RH) |
| **PIR Motion `OUT`** | **`GPIO35`** | Digital In | `5V` | Input-only pin; `HIGH` = motion detected |
| **Override Push Button** | **`GPIO32`** | Digital In (`INPUT_PULLUP`) | `GND` | Other leg of button goes to `GND` |
| **DC Fan PWM (Driver IN)** | **`GPIO18`** | PWM Out | `5V` (to driver) | Controls fan speed `0%–100%` |
| **5V Relay `IN`** | **`GPIO23`** | Digital Out | `5V` | Switches exhaust relay ON/OFF |
| **Buzzer `+` (Signal)** | **`GPIO14`** | PWM / Tone Out | `GND` | Beeps in occupied `POOR` state |
| **RGB LED Red (`R`)** | **`GPIO25`** | Digital Out | via `220 Ω` | Common cathode (`COM`) → `GND` |
| **RGB LED Green (`G`)** | **`GPIO26`** | Digital Out | via `220 Ω` | Common cathode (`COM`) → `GND` |
| **RGB LED Blue (`B`)** | **`GPIO27`** | Digital Out | via `220 Ω` | Common cathode (`COM`) → `GND` |
| *(Optional)* **I2C LCD `SDA`** | **`GPIO21`** | I2C Data | `5V` | Default ESP32 I2C SDA |
| *(Optional)* **I2C LCD `SCL`** | **`GPIO22`** | I2C Clock | `5V` | Default ESP32 I2C SCL |

---

## 4. Wiring Diagram

```mermaid
flowchart LR
    subgraph SENSORS["Inputs / Sensors"]
        DUST["Sharp GP2Y1010 Dust<br/>VCC=5V, GND=GND"]
        DHT["DHT11 / DHT22<br/>VCC=3V3, GND=GND"]
        PIR["PIR Motion Sensor<br/>VCC=5V, GND=GND"]
        BTN["Push Button<br/>Other pin -> GND"]
    end

    subgraph MCU["ESP32 DevKit (3.3V Logic)"]
        P34["GPIO34 (ADC1)"]
        P17["GPIO17 (Out)"]
        P4["GPIO4 (Data)"]
        P35["GPIO35 (In)"]
        P32["GPIO32 (Pull-Up)"]
        P18["GPIO18 (PWM)"]
        P23["GPIO23 (Out)"]
        P14["GPIO14 (Tone)"]
        PRGB["GPIO25 / 26 / 27"]
        PI2C["GPIO21 SDA / GPIO22 SCL"]
    end

    subgraph ACTUATORS["Outputs / Actuators"]
        FAN["MOSFET / L298N Driver -> 5V DC Fan"]
        REL["5V Relay Module (VCC=5V)"]
        BUZ["Buzzer (- -> GND)"]
        RGB["RGB LED (3x 220 Ohm, COM -> GND)"]
        LCD["Optional I2C LCD 16x2 (0x27)"]
    end

    DUST -- "V0 (0-3.3V)" --> P34
    P17 -- "LED Pulse" --> DUST
    DHT <--> P4
    PIR -- "OUT (3.3V)" --> P35
    BTN --> P32

    P18 --> FAN
    P23 --> REL
    P14 --> BUZ
    PRGB --> RGB
    PI2C <--> LCD
```

---

## 5. Recommended 1-Module-at-a-Time Wiring Order

Do **not** wire everything at once. Add one module at a time (with USB unplugged each time):

1. **ESP32 alone:** Plug in USB, verify it shows up as a serial port (`/dev/ttyUSB0` on Linux or `COMx` on Windows).
2. **RGB LED (`GPIO25/26/27`):** Wire with three `220 Ω` resistors and `COM → GND`.
3. **DHT11/DHT22 (`GPIO4`):** Wire `VCC → 3V3`, `GND → GND`, `DATA → GPIO4`.
4. **PIR (`GPIO35`) & Push Button (`GPIO32`):** Wire PIR `OUT → GPIO35`, button between `GPIO32` and `GND`.
5. **Sharp GP2Y1010 (`GPIO34` + `GPIO17`):** Wire `V0 → GPIO34`, `LED → GPIO17`, `VCC → 5V`, `GND → GND`.
6. **Buzzer (`GPIO14`), Relay (`GPIO23`), and DC Fan Driver (`GPIO18`):** Wire last and test each actuator from the dashboard.
