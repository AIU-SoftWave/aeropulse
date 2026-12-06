# Backend & Closed-Loop Rules (`R5`, `R6`, `R8`)

This folder runs the **Node.js + Express backend** (`port 3000`) — the brain that listens for Raspberry Pi sensor readings over MQTTS, saves history in SQLite, and automatically controls the fan, buzzer, and RGB LED.

## Why We Built It This Way
- **`R5` (MQTTS Topics):** Subscribes (QoS 1) to `aiu/lab/air/data` and `aiu/lab/air/telemetry` over TLS (`mqtts://8883` using `certs/ca.crt`), and publishes control commands to `aiu/lab/air/control`.
- **`R6` (SQLite History):** Uses Node 22's built-in `node:sqlite` (`backend/data/telemetry.db`) so readings survive restarts with zero native C++ compiler dependencies.
- **`R8` (Closed-Loop Rules):** Evaluates `dust > 500` or `temp > 30` (from `.env`) or active manual overrides, then sends `{ command, relay, buzzer, led, reason, ts }` back to the Pi.

## REST Endpoints (`http://localhost:3000`)
- `GET /api/health` — Returns broker connection state, topics, and active thresholds.
- `GET /api/data` — Returns the latest reading, last 60 readings (oldest-to-newest), current state, and override mode.
- `POST /api/control` — Accepts `{ "command": "ON" | "OFF" | "AUTO" }` to force actuators or return to automatic rules.

## Quick Start
```bash
cd backend
npm install
npm start
```

## Short TA Q&A
- **Why `node:sqlite` instead of `sqlite3`?** Node 22 includes SQLite natively, avoiding Python/C++ build errors on lab machines.
- **How does manual override work?** Posting `ON` or `OFF` locks the actuators until `AUTO` is posted, which immediately re-evaluates the latest reading.
