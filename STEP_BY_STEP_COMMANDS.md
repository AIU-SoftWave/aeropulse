# AeroPulse (`wokoi/`) — Complete Step-by-Step Commands & Detailed Walkthrough

This file gives you **every command in exact order**, explains **what each command does**, and tells you **exactly where to click** in Wokwi and on the Web Dashboard.

---

## Step 1 — Go Into the `wokoi/` Folder

```bash
cd /home/mohamedhady/coding/aeropulse/wokoi
```
*(If you sent `wokoi/` to a friend, they just `cd` into wherever they unzipped `wokoi/`.)*

---

## Step 2 — Create `data/` Folder With Write Permissions (Prevents SQLite Error)

```bash
mkdir -p data && chmod 777 data
```
- **Why?** The FastAPI backend container runs as a non-root user (`aeropulse`) for security. If Docker auto-creates `data/` as `root`, SQLite will fail with `unable to open database file`. Creating `data/` first fixes that permanently.

---

## Step 3 — Generate Local Passwords & TLS Security Certificates (Run Once)

```bash
python3 scripts/setup.py
```
- **What this does:**
  1. Creates `.env` with strong random passwords for `pi_node` (ESP32) and `backend_service` (FastAPI).
  2. Generates `certs/ca.crt`, `certs/ca.key`, `certs/server.crt`, and `certs/server.key` (TLS 1.2/1.3).
  3. Writes `mosquitto/config/passwd` (PBKDF2-SHA512 hashed passwords).
- **Success looks like:** `[setup] AeroPulse local security provisioning complete.`

---

## Step 4 — Start All 4 Docker Containers (Mosquitto + Backend + Nginx + Tunnel)

```bash
docker compose -f compose.yaml up -d --build
```
- **What each container does:**
  - **`wokoi-mosquitto-1`** (`:8883` TLS + `:9001` internal WebSockets) — Encrypted MQTT broker that passes messages between Wokwi and the Backend.
  - **`wokoi-backend-1`** (`:8080`) — FastAPI server + SQLite database + AQI Rules Engine (`GOOD` / `MODERATE` / `POOR`) + 3-Tab Web Dashboard.
  - **`wokoi-nginx-1`** (`127.0.0.1:8088`) — Reverse proxy routing `/mqtt` → Mosquitto and `/` + `/ws/` → Backend.
  - **`wokoi-tunnel-1`** (`cloudflared`) — Exposes Nginx publicly over HTTPS/WSS (`443`).
- **If you see `port is already allocated` on `8080` or `8883`:** An older AeroPulse stack is still running. Stop it first:
  ```bash
  cd .. && docker compose -f compose.yaml -f compose.wokwi.yaml down && cd wokoi
  docker compose -f compose.yaml up -d --build
  ```

### Verify the Server Is Healthy
```bash
curl -s http://localhost:8080/api/health
curl -s http://127.0.0.1:8088/api/health
```
- **Success looks like:** Both print `{"status":"ok", ..., "mqtt_connected":true, ...}`.

---

## Step 5 — Start the Wokwi WebSocket Tunnel (Open a 2nd Terminal)

```bash
npx --yes localtunnel --port 8088
```
- **Why?** Wokwi's simulated ESP32 CPU can time out during Cloudflare's ECDSA TLS handshake (`-0x7280`). Running `localtunnel` against your local Nginx (`8088`) gives Wokwi a fast port-80 WebSocket route while still enforcing Mosquitto's username, password, and ACLs.
- **Output looks like:** `your url is: https://happy-cats-jump.loca.lt`
- **Keep this terminal open** while you run Wokwi.

*(Optional — you can also read your Cloudflare HTTPS tunnel URL with:)*
```bash
docker compose -f compose.yaml logs tunnel | grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' | tail -n 1
```

---

## Step 6 — Create `esp32_wokwi/secrets.h`

1. **Print your `pi_node` MQTT password from `.env`:**
   ```bash
   grep '^MQTT_PI_PASS=' .env
   ```
2. **Copy the template file:**
   ```bash
   cp esp32_wokwi/secrets.h.example esp32_wokwi/secrets.h
   ```
3. **Edit `esp32_wokwi/secrets.h`** and fill in:
   - `MQTT_WSS_URI` → `"wss://<your-cloudflare-subdomain>.trycloudflare.com/mqtt"`
   - `MQTT_FALLBACK_WS_URI` → `"ws://<your-localtunnel-name>.loca.lt/mqtt"`
   - `MQTT_PASS` → exact `MQTT_PI_PASS` value from `.env`
   - Leave `WIFI_SSID` = `"Wokwi-GUEST"`, `WIFI_PASS` = `""`, `MQTT_USER` = `"pi_node"`, `DEVICE_ID` = `"pi-01"`, `MQTT_ROOT_CA` = `nullptr`.

---

## Step 7 — Load & Run the Circuit on Wokwi (Click-by-Click)

1. Open **[https://wokwi.com/projects/new/esp32](https://wokwi.com/projects/new/esp32)** in your browser.
2. **Upload `libraries.txt` and `secrets.h`:**
   - Click the small **`▼`** menu button to the right of the `Library Manager` tab.
   - Click **`Upload file(s)...`** and select both `wokoi/esp32_wokwi/libraries.txt` and `wokoi/esp32_wokwi/secrets.h`.
3. **Load the wiring (`diagram.json`):**
   - Click the **`diagram.json`** tab → select all (`Ctrl+A`) → paste `wokoi/esp32_wokwi/diagram.json`.
   - All sensors, wires, LEDs, servo, relay, buzzer, and LCD immediately appear on the right side.
4. **Load the firmware (`sketch.ino`):**
   - Click the **`sketch.ino`** tab → select all (`Ctrl+A`) → paste `wokoi/esp32_wokwi/sketch.ino`.
5. **Click the Green Play Button (`▶` "Start the simulation"):**
   - Wait ~30–60 s for Wokwi to compile and boot.
   - Watch the black **Serial Monitor** at the bottom-right:
     - `[WIFI] Connected! IP=10.10.0.2`
     - `[NTP] Synced UTC: ...`
     - `[MQTT] Connected...`
     - `[TEL] pm25=12.4 dust_v=0.662 T=23.5 H=46.0 occ=0 aqi=GOOD fan=0% mode=auto`

---

## Step 8 — Open the Live Web Dashboard & Test Everything

Open **[http://localhost:8080](http://localhost:8080)** in another browser tab.
Confirm the top-right header shows **`WS Live · Pi Online`** (green dot).

### What You Can Click in Wokwi
| Component on Wokwi | How to Use It | What Happens |
| :--- | :--- | :--- |
| **Blue Knob (Potentiometer)** | Drag clockwise | Raises dust voltage → `PM2.5` climbs → RGB turns **Yellow** (`≥ 35`) then **Red** (`≥ 75`), Fan LED + Servo jump to `60%`/`100%`, Relay turns ON, Buzzer beeps |
| **White `DHT22` Box** | Click → drag Temp / Humidity sliders | Escalates to `MODERATE` (`≥ 28°C` / `65%`) or `POOR` (`≥ 32°C` / `75%`) |
| **White `PIR` Dome** | Click → **"Simulate motion"** | Sets `occupied = true`; if empty ≥ 60 s during `MODERATE`, activates **Eco Mode** (`35%` fan, Relay OFF) |
| **Blue `D22 Override` Button** | Click once | Forces Fan `100%`, Relay ON, RGB **Blue** (`force_on` for 120 s); click again to return to `auto` |

### What You Can Click on the Web Dashboard (`http://localhost:8080`)
- **Tab 1 (Visual Kit Simulator):** Click **Soldering Dust Spike**, **Humid Crowded Lab**, **Empty Lab (Eco Mode)**, or **Normal Lab** and watch Wokwi react live!
- **Tab 2 (Live Dashboard & Control):** View live charts, click **Force ON / Force OFF / Silence Buzzer / Auto**, watch raw MQTT JSON packets in the **MQTT Console**, and click **Export CSV**.
- **Tab 3 (Wiring & Milestones):** Interactive pin reference.

---

## Useful Everyday Commands Cheatsheet

```bash
# Check container status
docker ps --filter "name=wokoi"

# View live logs from Mosquitto and Backend
docker compose -f compose.yaml logs -f mosquitto backend

# Trigger a Soldering Dust Spike from terminal
curl -s -X POST http://localhost:8080/api/sim/preset \
  -H "Content-Type: application/json" -d '{"preset":"soldering_spike"}'

# Reset back to Normal Lab from terminal
curl -s -X POST http://localhost:8080/api/sim/preset \
  -H "Content-Type: application/json" -d '{"preset":"normal"}'

# Force fan ON for 30 seconds
curl -s -X POST http://localhost:8080/api/override \
  -H "Content-Type: application/json" -d '{"mode":"force_on","duration_s":30}'

# Test 15-second Offline Failsafe (stop broker, wait 15s, then restart)
docker compose -f compose.yaml stop mosquitto
docker compose -f compose.yaml start mosquitto

# Download all telemetry history as CSV
curl -s -o telemetry.csv http://localhost:8080/api/export/csv

# Stop everything cleanly when finished
docker compose -f compose.yaml down
```
