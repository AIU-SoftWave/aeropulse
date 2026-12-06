# Mosquitto MQTTS Broker (`R5`, `R6`, `R9`)

This folder sets up the **Eclipse Mosquitto MQTT broker** inside Docker on **port `8883` (MQTTS)** — the central post office where the Raspberry Pi sends air-quality readings and receives fan/buzzer commands.

## Why We Built It This Way
- **`R5` (Structured Topics):** Routes JSON messages on `aiu/lab/air/data`, `telemetry`, and `control`.
- **`R6` (Persistence):** Keeps queued messages and config across restarts via `mosquitto_data`.
- **`R9` (Security):** Disables plain port `1883` and anonymous access (`allow_anonymous false`), requiring **TLS 1.2+ encryption** (`ca.crt` + `server.crt`) and a hashed username/password (`passwd`).

## Quick Start
```bash
# 1. Create .env, self-signed CA + server cert, and Mosquitto passwd
./mosquitto/generate-certs.sh

# 2. Start the broker and verify TLS + auth checks
docker compose up -d
./mosquitto/verify-tls.sh
```

## Tomorrow's Lab Wi-Fi (Raspberry Pi)
When switching from `localhost` to lab Wi-Fi, re-run with your laptop's IP so the server cert SAN includes it, then restart Mosquitto and copy `certs/ca.crt` to the Pi:
```bash
BROKER_IP=<laptop-ip> ./mosquitto/generate-certs.sh && docker compose restart mosquitto
```

## Short TA Q&A
- **Why port `8883` instead of `1883`?** `1883` sends passwords and sensor data in plaintext; `8883` wraps MQTT in TLS so lab traffic cannot be sniffed.
- **Why self-signed CA + SANs?** Our offline/lab setup has no public domain, so our own `AIU-Lab-CA` signs `localhost` + the broker's LAN IP so clients verify the server cleanly without skipping TLS checks.
