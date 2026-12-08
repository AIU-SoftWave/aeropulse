# 4. Docker, Mosquitto & Backend Explained (Simple English)

You do **not** need to install Python packages, Mosquitto, or databases manually on your laptop. **Docker Compose** runs the entire server stack in isolated containers with one command.

---

## 1. What Each Docker Container Does

Open `compose.yaml` in the repository root. It defines 3 services:

| Service | Image / Folder | Port | What It Does |
| :--- | :--- | :---: | :--- |
| **`mosquitto`** | `eclipse-mosquitto:2.0.20` | `8883` | Encrypted MQTT message broker (TLS 1.2/1.3 only, username/password + ACLs) |
| **`backend`** | `./backend` (FastAPI + Python 3.12) | `8080` | Receives ESP32 telemetry, saves to SQLite, runs the AQI Rules Engine, sends `/cmd`, and serves the 3-Tab Web Dashboard |
| **`pi-node`** | `./pi_node` | — | Virtual simulated Raspberry Pi. **STOP THIS** when using your physical ESP32 so they don't fight over `DEVICE_ID=pi-01`! |

---

## 2. How to Start the Server on Your Laptop

Connect your laptop and ESP32 to the **same 2.4 GHz Wi-Fi or mobile hotspot**.

### Step A — Find your laptop's IP address
- **Linux / macOS:** `hostname -I` (e.g. `192.168.137.1`)
- **Windows:** `ipconfig` (look for `IPv4 Address` under your Wi-Fi / Hotspot adapter)

### Step B — Generate Secrets & TLS Certificates (With Your Laptop IP!)
```bash
python3 scripts/setup.py --host-ip <LAPTOP_IP>
```
**What `scripts/setup.py` creates automatically (all gitignored so secrets never leak):**
1. **`.env`** — random strong passwords for `MQTT_PI_PASS` (`pi_node`) and `MQTT_BACKEND_PASS` (`backend_service`).
2. **`certs/ca.crt` & `certs/ca.key`** — AeroPulse Root Certificate Authority (valid 825 days). Copy `certs/ca.crt` into your ESP32 `secrets.h`.
3. **`certs/server.crt` & `certs/server.key`** — Mosquitto server certificate with `DNS:mosquitto`, `DNS:localhost`, `IP:127.0.0.1`, **and** `IP:<LAPTOP_IP>` (this is why `--host-ip` is required!).
4. **`mosquitto/config/passwd`** — PBKDF2-SHA512 hashed password file for Mosquitto.

### Step C — Start Mosquitto & Backend (Without `pi-node`)
```bash
docker compose -f compose.yaml stop pi-node
docker compose -f compose.yaml up -d --build --force-recreate mosquitto backend
```

*(If your laptop has a firewall like `ufw` on Ubuntu or Windows Defender Firewall, allow incoming TCP on ports **`8883`** and **`8080`** on your local network.)*

### Step D — Verify Backend Health
```bash
curl -s http://localhost:8080/api/health
```
Expected response:
```json
{
  "status": "ok",
  "device_id": "pi-01",
  "mqtt_connected": true,
  "broker_connected": true,
  "pi_online": true,
  "hw_mode": "wokwi"
}
```

---

## 3. Inside the Backend (`backend/`)

| File | What It Does |
| :--- | :--- |
| `backend/app.py` | FastAPI web server, MQTT TLS client (`backend_service`), REST endpoints, and live WebSocket hub (`/ws/live`) |
| `backend/rules_engine.py` | 3-level AQI state machine (`GOOD`, `MODERATE`, `POOR`) with hysteresis, 60 s PIR Eco mode, and 120 s manual overrides |
| `backend/database.py` | SQLite WAL database (`data/aeropulse.db`) storing `telemetry`, `actuator_events`, and `alerts`, plus CSV export |
| `backend/static/` | The 3-tab browser UI (`index.html`, `app.js`, `dashboard.js`, `wiring.js`, `styles.css`) |

### Backend REST & WebSocket Endpoints (`http://localhost:8080`)

| Endpoint | Method | Purpose |
| :--- | :---: | :--- |
| `/` | `GET` | Opens the 3-Tab AeroPulse Web Dashboard |
| `/api/health` | `GET` | Broker status, ESP32 online state, message count, average latency |
| `/api/state` | `GET` | Latest telemetry, AQI state, override status, recent alerts, last 40 MQTT frames |
| `/api/history?limit=120` | `GET` | Recent time-series readings from SQLite for charts |
| `/api/export/csv` | `GET` | Downloads all stored telemetry as `aeropulse_telemetry.csv` |
| `/api/override` | `POST` | Manual override (`{"mode":"force_on","duration_s":120}` — modes: `auto`, `force_on`, `force_off`, `silence_buzzer`) |
| `/ws/live` | `WS` | Pushes live `telemetry`, `alert`, `mqtt_frame`, and `status` updates to the browser |

---

## 4. How Mosquitto Security Works (`mosquitto/config/`)

- **`mosquitto.conf`:** Listens **only** on TLS port `8883` (`tls_version tlsv1.2`), disables plaintext `1883`, and sets `allow_anonymous false`.
- **`acl.conf` (Least Privilege):**
  - `pi_node` (your ESP32) can **write** `telemetry`, `status`, `ack` and **read** `cmd`, `sim/env`.
  - `backend_service` (FastAPI) can **read** `telemetry`, `status`, `ack` and **write** `cmd`, `sim/env`.

---

## 5. Useful Docker Commands

```bash
# View live logs from Mosquitto and Backend
docker compose -f compose.yaml logs -f mosquitto backend

# Restart after changing .env or certs
docker compose -f compose.yaml up -d --force-recreate mosquitto backend

# Stop everything
docker compose -f compose.yaml down
```
