# 5. Live Testing Checklist & Troubleshooting

Use this checklist to verify your physical **ESP32 + Docker Backend** setup end to end, and use the troubleshooting table if anything goes wrong.

---

## 1. End-to-End Hardware Test Checklist

Open **`http://localhost:8080`** on your laptop while watching the ESP32 Serial Monitor (`115200` baud).

- [ ] **1. Live Connection:** Dashboard header badge turns green (**`WS Live · Pi Online`**), `msg_count` increases every `2.0 s`, and `GET /api/health` shows `"mqtt_connected": true, "pi_online": true`.
- [ ] **2. Clean Air Baseline (`GOOD`):** In normal lab air, `pm25 < 35`, RGB LED is **Green**, Fan is `0%`, Relay is `OFF`, Buzzer is `OFF`.
- [ ] **3. Dust Spike Escalation (`GOOD → MODERATE → POOR`):**
  - Hold a safe smoke source (extinguished match/incense) near the Sharp GP2Y1010 aperture.
  - Confirm `pm25` climbs above `75 µg/m³` → Backend sends `/cmd` → RGB turns **Red**, Fan jumps to `100%`, Relay clicks **ON**, Buzzer pulses (when occupied), and `/ack` appears in Tab 2 MQTT console with `latency_ms`.
- [ ] **4. Hysteresis Recovery:** Remove the smoke source → confirm Fan stays at `100%` until `pm25 <= 65`, drops to `60%` (`MODERATE`, **Yellow**), and only returns to `0%` (`GOOD`, **Green**) once `pm25 <= 28`.
- [ ] **5. Manual Override from Dashboard:** Click **Force ON** in Tab 2 (or `POST /api/override` with `{"mode":"force_on","duration_s":30}`) → RGB turns **Blue**, Fan `100%`, Relay `ON`; auto-returns to `auto` when timer expires.
- [ ] **6. Local Push Button (`GPIO32`):** Press the physical button on the breadboard → RGB turns **Blue** (`force_on` for `120 s`); press again → returns to `auto`.
- [ ] **7. Offline Local Failsafe (15 s):**
  - Stop Mosquitto on your laptop: `docker compose -f compose.yaml stop mosquitto`.
  - Dashboard receives LWT (`offline`), and after `15 s` Serial Monitor logs `[FAILSAFE] MQTT offline > 15s -> autonomous local control` (`mode=failsafe`).
  - Restart Mosquitto (`docker compose -f compose.yaml start mosquitto`) → ESP32 reconnects automatically and returns to `mode=auto`.
- [ ] **8. CSV Data Export:** Click **Export CSV** in Tab 2 (or visit `http://localhost:8080/api/export/csv`) and confirm telemetry rows are saved.

---

## 2. Common Problems & Quick Fixes

| Problem | Likely Cause | Fix |
| :--- | :--- | :--- |
| **ESP32 won't connect to Wi-Fi** | Wi-Fi is `5 GHz` only (ESP32 only supports `2.4 GHz`) or wrong password | Enable `2.4 GHz` band on your router/mobile hotspot and double-check `WIFI_SSID` / `WIFI_PASS` in `secrets.h` |
| **NTP sync hangs forever** | Hotspot/router has no internet access | Connect hotspot to internet (needed for `pool.ntp.org`), or point `configTime()` to a local NTP server |
| **TLS handshake fails (`ESP_ERR_MBEDTLS_*`)** | Laptop IP is missing from `certs/server.crt` SANs, or `ca.crt` in `secrets.h` doesn't match | Re-run `python3 scripts/setup.py --host-ip <LAPTOP_IP>`, restart Mosquitto with `--force-recreate`, and paste the new `certs/ca.crt` into `secrets.h` |
| **MQTT connects then disconnects / `Not authorized`** | Wrong `MQTT_PASS` or `pi-node` container is still running | Copy exact `MQTT_PI_PASS` from `.env`, and run `docker compose -f compose.yaml stop pi-node` |
| **ESP32 cannot reach laptop IP on `:8883`** | Laptop firewall blocks port `8883` | Allow TCP `8883` and `8080` in `ufw` (Linux) or Windows Defender Firewall |
| **Dust reading is always `0.0` or erratic** | Sensor wired to an ADC2 pin instead of ADC1, or `DUST_V0` too high | Confirm Sharp `V0` is wired to **`GPIO34`** (ADC1) and calibrate `DUST_V0` in clean air |
| **DHT reads `NaN` (`fault: dht22_read`)** | Wrong sensor type (`DHT11` vs `DHT22`) or loose wire on `GPIO4` | Check `DHT dht(PIN_DHT, DHT11);` vs `DHT22` and verify `3V3`, `GND`, and `GPIO4` |
| **Relay is ON when it should be OFF** | Active-LOW relay module | Invert `HIGH`/`LOW` on `PIN_RELAY` in `sketch.ino` |
| **ESP32 resets/brownouts when Fan turns ON** | Fan drawing too much current from ESP32 USB `5V` pin | Power the DC fan driver from a dedicated `5V / 2A` supply and share `GND` with the ESP32 |
| **Upload fails (`Failed to connect to ESP32`)** | Board not entering bootloader or wrong port | Hold **BOOT** button while `Connecting...` prints, and verify USB cable is a data cable (not charge-only) |
