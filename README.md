# AeroPulse — Standalone Wokwi ESP32 Simulation Package

> **Branch note:** This branch is standalone — the repository root *is* the complete Wokwi ESP32 simulation stack (formerly the `wokoi/` folder on the main branch). No main-project folders (`pi_node/`, `docs/`, `tests/`) are included. `esp32_wokwi/diagram.json` is the `full-clean` layout (the rejected `full-clean2` and other layout variants are intentionally not included). Generated secrets/certs/data are gitignored — run `python3 scripts/setup.py` first.

This folder is a **complete, self-contained** copy of the **AeroPulse** Autonomous Lab Air Quality Sensing & Closed-Loop Ventilation IoT platform running on **Wokwi (ESP32 DevKitC V4)** connected live to a local **Eclipse Mosquitto MQTT broker**, **FastAPI + SQLite + AQI Rules Engine backend**, **3-Tab Web Dashboard**, **Nginx reverse proxy**, and **public tunnel**.

You can zip and send this single `wokoi/` folder to a teammate — it has **zero hardcoded passwords or certificates** and generates fresh credentials locally on first run.

---

## Documentation Included in This Folder

| File | What It Explains |
| :--- | :--- |
| [`README.md`](./README.md) | **Start here** — 5-minute setup & runbook to launch the full simulation |
| [`FULL_GUIDE.md`](./FULL_GUIDE.md) | Complete 1,000-line deep dive: 4-layer IoT architecture, 5 Mermaid diagrams, 23-row Raspberry Pi vs. Wokwi parity proof, ESP32 & RPi pin-by-pin wiring, Backend/SQLite/Rules Engine/Mosquitto/Nginx/Tunnel internals, scenario matrix, and troubleshooting |
| [`RPI_WIRING_GUIDE.md`](./RPI_WIRING_GUIDE.md) | Physical Hanback `IoT Smart Server Plus` HAT wiring guide & 3.3V safety checklist |
| [`REAL_WORLD_DEPLOYMENT.md`](./REAL_WORLD_DEPLOYMENT.md) | Step-by-step guide to deploy the exact same project on a physical Raspberry Pi |

---

## Folder Contents

```text
. (repository root)
├── README.md                    # Quick-start guide (this file)
├── FULL_GUIDE.md                # Full architecture, wiring, backend & tunnel guide
├── RPI_WIRING_GUIDE.md          # Physical Raspberry Pi HAT wiring guide
├── REAL_WORLD_DEPLOYMENT.md     # Physical Raspberry Pi deployment runbook
├── compose.yaml                 # Docker stack: Mosquitto + Backend + Nginx + Cloudflare Tunnel
├── .env.example                 # Environment & AQI threshold template
├── .gitignore                   # Protects generated .env, certs/, passwd, secrets.h, data/
├── scripts/
│   └── setup.py                 # Generates .env, TLS CA/server certs, and Mosquitto passwd
├── mosquitto/config/
│   ├── mosquitto.conf           # TLS :8883 (backend) + internal WS :9001 (Nginx/Wokwi)
│   └── acl.conf                 # Least-privilege MQTT topic ACLs
├── nginx/
│   └── nginx.conf               # Routes /mqtt -> mosquitto:9001, /ws/ & / -> backend:8080
├── backend/                     # FastAPI server, SQLite DB, AQI Rules Engine & 3-Tab Web UI
└── esp32_wokwi/                 # Ready-to-upload Wokwi ESP32 files
    ├── diagram.json             # Complete ESP32 DevKitC V4 circuit & wiring
    ├── sketch.ino               # Full AeroPulse edge firmware (MQTT, calibration, failsafe)
    ├── libraries.txt            # Required Arduino libraries for Wokwi
    └── secrets.h.example        # Credentials & tunnel URL template (copy to secrets.h)
```

---

## Prerequisites

- **Docker Engine** with Docker Compose v2 (`docker compose`)
- **Python 3.10+** + **OpenSSL** (used once by `scripts/setup.py`)
- **Node.js / `npx`** (optional, for the `localtunnel` port-80 WebSocket fallback if Wokwi's emulated ESP32 CPU times out on Cloudflare TLS)
- Any web browser to open [wokwi.com/projects/new/esp32](https://wokwi.com/projects/new/esp32) (free tier works — no paid Wokwi or Cloudflare account required)

---

## Quick Start (5 Minutes)

### Step 1 — Generate Local Secrets, TLS Certs & Mosquitto Password File

Inside the `wokoi/` folder:

```bash
python3 scripts/setup.py
```

This creates `.env` (with random `MQTT_PI_PASS` and `MQTT_BACKEND_PASS`), `certs/` (Root CA + server TLS cert), and `mosquitto/config/passwd`.

### Step 2 — Start Mosquitto, FastAPI Backend, Nginx & Cloudflare Tunnel

```bash
docker compose -f compose.yaml up -d --build
```

Verify both the backend and Nginx are healthy:

```bash
curl -s http://localhost:8080/api/health
curl -s http://127.0.0.1:8088/api/health
```

Both should return `"status": "ok"` and `"mqtt_connected": true`.

### Step 3 — Get Your Live Tunnel URL & `pi_node` Password

1. **Cloudflare Quick Tunnel URL (HTTPS / WSS):**
   ```bash
   docker compose -f compose.yaml logs tunnel | grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' | tail -n 1
   ```
   Your primary WSS URI is `wss://<subdomain>.trycloudflare.com/mqtt`.

2. **Optional Port-80 WebSocket Fallback (`localtunnel` — recommended for Wokwi):**
   Wokwi's emulated ESP32 CPU can occasionally time out on Cloudflare's ECDSA TLS handshake (`-0x7280`). Running `localtunnel` against the same local Nginx (`127.0.0.1:8088`) gives `sketch.ino` an automatic `ws://` fallback while keeping Mosquitto's `allow_anonymous false`, `passwd`, and `acl.conf` enforced:
   ```bash
   npx --yes localtunnel --port 8088
   ```
   Copy the printed host (e.g., `your-name.loca.lt`) → `ws://your-name.loca.lt/mqtt`.

3. **Device MQTT Password:**
   ```bash
   grep '^MQTT_PI_PASS=' .env
   ```

### Step 4 — Create `esp32_wokwi/secrets.h`

```bash
cp esp32_wokwi/secrets.h.example esp32_wokwi/secrets.h
```

Edit `esp32_wokwi/secrets.h` and fill in:
- `MQTT_WSS_URI` → `"wss://<subdomain>.trycloudflare.com/mqtt"`
- `MQTT_FALLBACK_WS_URI` → `"ws://<your-name>.loca.lt/mqtt"` (or `""` if not using `localtunnel`)
- `MQTT_PASS` → your `MQTT_PI_PASS` from `.env`
- Keep `WIFI_SSID` = `"Wokwi-GUEST"`, `WIFI_PASS` = `""`, `MQTT_USER` = `"pi_node"`, `DEVICE_ID` = `"pi-01"`, `MQTT_ROOT_CA` = `nullptr`.

### Step 5 — Load & Run in Wokwi

1. Open **[https://wokwi.com/projects/new/esp32](https://wokwi.com/projects/new/esp32)**.
2. Click the tab menu (`▼`) → **Upload file(s)...** and upload `esp32_wokwi/libraries.txt` and `esp32_wokwi/secrets.h`.
3. Replace the contents of Wokwi's **`diagram.json`** tab with `esp32_wokwi/diagram.json`.
4. Replace the contents of Wokwi's **`sketch.ino`** tab with `esp32_wokwi/sketch.ino`.
5. Click the green **Start the simulation** button.
   *(Tip: Do not click "Save" as a public Wokwi link while your real `.env` password is in `secrets.h`.)*

### Step 6 — Open the Live Dashboard & Test the Closed Loop

Open **[http://localhost:8080](http://localhost:8080)** (or `http://127.0.0.1:8088` via Nginx).

- **Confirm live link:** Header badge turns green (**`WS Live · Pi Online`**) and telemetry streams every `2.0 s`.
- **Test closed-loop actuation:** Click **Soldering Dust Spike** in Tab 1 (or turn the potentiometer knob in Wokwi above `1.0 V`) → AQI escalates `GOOD → POOR`, Fan PWM LED + Servo jump to `100%` (`180°`), 5V Relay clicks ON, RGB LED turns red, Buzzer pulses, and the LCD1602 updates live.
- **Test local override:** Press the blue **D22 Override** pushbutton (`GPIO32`) in Wokwi → RGB turns blue, Fan locks to `100%`, Relay ON (`force_on`).
- **Test offline failsafe:** Stop Mosquitto (`docker compose -f compose.yaml stop mosquitto`) → after `15 s` the ESP32 enters autonomous `mode: "failsafe"`.

---

## Stop Everything

```bash
docker compose -f compose.yaml down
```

For full pin-by-pin wiring tables, Raspberry Pi HAT parity, API reference, and troubleshooting, read [`FULL_GUIDE.md`](./FULL_GUIDE.md).
