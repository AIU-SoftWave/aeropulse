# 3. ESP32 Firmware Setup & Flashing Guide

This guide explains how to install the software tools on your computer, configure your Wi-Fi and MQTT TLS settings, flash the ESP32, and calibrate the Sharp GP2Y1010 dust sensor.

---

## Step 1 — Install Arduino IDE & ESP32 Board Support

1. Download and install **Arduino IDE 2.x** from [arduino.cc](https://www.arduino.cc/en/software).
2. Open Arduino IDE → **File → Preferences**.
3. In **Additional Boards Manager URLs**, add:
   ```text
   https://raw.githubusercontent.com/espressif/arduino-esp32/gh-pages/package_esp32_index.json
   ```
4. Open **Tools → Board → Boards Manager**, search for **`esp32`** (by **Espressif Systems**), and click **Install**.
5. Select your board:
   - **Tools → Board → esp32 → ESP32 Dev Module**
   - **Tools → Port →** pick your ESP32 USB port (`COM3`/`COM4` on Windows, `/dev/ttyUSB0` or `/dev/ttyACM0` on Linux).
   *(On Linux, if you get "Permission denied" on `/dev/ttyUSB0`, run `sudo usermod -aG dialout $USER` and log out/in once.)*

---

## Step 2 — Install Required Libraries

Open **Sketch → Include Library → Manage Libraries** and install:

| Library Name | Author | Used For |
| :--- | :--- | :--- |
| **`DHT sensor library`** | Adafruit | Reading DHT11 / DHT22 temperature & humidity |
| **`Adafruit Unified Sensor`** | Adafruit | Required dependency for DHT library |
| **`ArduinoJson`** | Benoit Blanchon | Building and parsing MQTT JSON messages |
| **`ESP32Servo`** | Kevin Harrington | Optional servo damper indicator |
| **`LiquidCrystal I2C`** | Frank de Brabander | Optional 16×2 I2C LCD display (`0x27`) |

*(Note: `WiFi.h`, `Wire.h`, `time.h`, and `mqtt_client.h` are already built into the ESP32 board package — you do not need to install them.)*

---

## Step 3 — Prepare the Sketch & `secrets.h`

1. Create a folder named `aeropulse_esp32` and copy `wokwi/sketch.ino` into `aeropulse_esp32/aeropulse_esp32.ino`.
2. In the same folder, create **`secrets.h`** (NEVER commit this file to Git!):

```cpp
#pragma once

// 1. Your Wi-Fi or Laptop Mobile Hotspot (must be 2.4 GHz — ESP32 does not support 5 GHz!)
#define WIFI_SSID "YOUR_WIFI_NAME"
#define WIFI_PASS "YOUR_WIFI_PASSWORD"

// 2. Your Laptop's LAN / Hotspot IP running Docker Mosquitto (:8883 TLS)
//    Run `hostname -I` on Linux or `ipconfig` on Windows to find this IP.
#define MQTT_WSS_URI "mqtts://192.168.137.1:8883"
#define MQTT_FALLBACK_WS_URI ""

// 3. Frozen Mosquitto device credentials (copy MQTT_PI_PASS from your laptop's .env file)
#define MQTT_USER "pi_node"
#define MQTT_PASS "CHANGE_ME_FROM_DOT_ENV"
#define DEVICE_ID "pi-01"

// 4. Paste the full contents of `certs/ca.crt` from your laptop below
static const char* MQTT_ROOT_CA =
"-----BEGIN CERTIFICATE-----\n"
"PASTE_YOUR_CA_CRT_LINES_HERE\n"
"-----END CERTIFICATE-----\n";
```

### Two Small Edits for Physical Hardware in `aeropulse_esp32.ino`
1. **If you are using a real `DHT11`** instead of `DHT22`:
   Find `DHT dht(PIN_DHT, DHT22);` and change `DHT22` to `DHT11`.
2. **If your 5V Relay is Active-LOW** (turns ON when the signal is `LOW`):
   Find `digitalWrite(PIN_RELAY, st.relay ? HIGH : LOW);` and swap `HIGH` / `LOW`.
3. **Wi-Fi connect line:**
   Change `WiFi.begin(WIFI_SSID, WIFI_PASS, 6);` → `WiFi.begin(WIFI_SSID, WIFI_PASS);` (channel `6` is only needed for Wokwi's virtual Wi-Fi).

---

## Step 4 — Upload Firmware & Check Serial Monitor

1. Click the **Upload (`→`)** button in Arduino IDE.
   *(If your ESP32 says `Connecting........_____`, hold down the **BOOT** button on the ESP32 for 2 seconds when `Connecting...` appears, then release.)*
2. Open **Tools → Serial Monitor** and set baud rate to **`115200`**.
3. You should see:
   ```text
   === AeroPulse Wokwi ESP32 Booting ===
   [WIFI] Connecting to YOUR_WIFI_NAME...
   [WIFI] Connected! IP=192.168.137.42
   [NTP] Synced UTC: 2026-12-08T15:30:00.123Z
   [MQTT] Connected over WSS and subscribed to /cmd and /sim/env
   [TEL] pm25=12.4 dust_v=0.662 T=24.1 H=48.0 occ=1 aqi=GOOD fan=0% mode=auto
   ```

---

## Step 5 — Calibrate Your Sharp GP2Y1010 Dust Sensor (`DUST_V0`)

Every Sharp GP2Y1010 sensor has a slightly different clean-air resting voltage (`V0`, usually between `0.50 V` and `0.75 V`).

The AeroPulse calibration formula is:

$$\text{PM2.5} = \text{clamp}\!\left(\frac{\text{dust\_v} - V_0}{0.005},\; 0.0,\; 500.0\right)$$

**How to calibrate in 1 minute:**
1. Run the ESP32 in **clean room air** (no smoke or dust near the sensor).
2. Watch `dust_v` in Serial Monitor for 10 seconds (for example, suppose it reads `0.680`).
3. Set `DUST_V0` in the sketch to `0.62f` (about `0.06 V` below your clean-air reading) so clean air reports a realistic **`~10–15 µg/m³`** (`GOOD`).
4. Gently blow safe test smoke (extinguished match/incense) near the sensor hole — `dust_v` should rise above `1.0 V` (`PM2.5 > 75 µg/m³` → `POOR`).
