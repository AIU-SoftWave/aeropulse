# AeroPulse — Autonomous Lab Air Quality & Ventilation IoT Platform

[![CI Hygiene](https://github.com/AIU-SOFTWAVE/aeropulse/actions/workflows/ci-hygiene.yml/badge.svg)](https://github.com/AIU-SOFTWAVE/aeropulse/actions/workflows/ci-hygiene.yml)

**AeroPulse** is a full-stack, closed-loop (`sense → think → act`) Indoor & Laboratory Air Quality IoT platform built by **`@AIU-SOFTWAVE/aeropulse-core`**. It pairs a **Raspberry Pi (`IoT Smart Server Plus` HAT)** edge sensor/actuator node with an encrypted **MQTT over TLS** broker, a **FastAPI + SQLite** time-series backend, an autonomous **3-level AQI Rules Engine** (with hysteresis and PIR occupancy-aware Eco mode), and a **3-Tab Browser Suite** featuring a real-time **Visual Kit Simulator**, **Live Monitoring Dashboard**, and **Interactive Wiring Guide**.

## Team (`@AIU-SOFTWAVE/aeropulse-core`)

| Handle | Ownership Domain |
| :--- | :--- |
| `@AbooSalh` | Team Lead · Architecture, Backend, Rules Engine & TLS Security |
| `@yomnaElmenawy` | Frontend · Visual Kit Simulator, Live Dashboard & Interactive Wiring UI |
| `@Slim-Hady` | Edge Firmware · Raspberry Pi HAL (`SimAdapter` ↔ `RPiAdapter`), MQTT & `systemd` |
| `@mostafaelbhary` | Hardware & QA · HAT Wiring, Physical Bring-Up, CI Tests, Security & Energy Eval |
| `@Mostafa-abozead` | Infrastructure & Security · Mosquitto TLS/ACLs, `compose.yaml` Stack, Python CI & R9 Security Audit |

## Quick Start (Visual Simulation — 3 Steps)

> Prerequisites: **Python 3.10+** and **Docker Desktop / Docker Engine** with Compose v2.

```bash
# 1. Generate local .env (random credentials), TLS certs, and Mosquitto passwd
python3 scripts/setup.py

# 2. Build and start Mosquitto (TLS :8883), FastAPI Backend (:8080), and simulated Pi Node
docker compose -f compose.yaml up --build

# 3. Open the 3-Tab Visual Kit Simulator, Live Dashboard & Wiring Guide
#    http://localhost:8080
```

## Staged Guided-Project Roadmap (Milestones M1–M6)

AeroPulse is organized as a **22-issue Guided Project** on the **`AeroPulse — IoT Delivery Board`**:
- **M1:** Requirements (`R1–R10`), 4-Layer Architecture, MQTT/Wireless Spec & HAT Wiring Map
- **M2:** Mosquitto TLS+ACLs, Docker `compose.yaml`, FastAPI + SQLite, AQI Rules Engine & Pi HAL Firmware
- **M3:** 3-Tab Visual Kit Simulator (closed-loop room physics), Live Dashboard & Interactive Wiring UI
- **M4:** Physical Raspberry Pi Hardware Bring-Up (`HARDWARE_MODE=rpi`) over Wi-Fi Hotspot
- **M5:** Automated CI, TLS/ACL Security Audit, Real Energy Measurements & Latency/Accuracy Evaluation
- **M6:** `systemd` Edge Deployment, Health/LWT Monitoring, IEEE Report & Live Demo

See [CONTRIBUTING.md](./CONTRIBUTING.md) and [AGENTS.md](./AGENTS.md) to get started on any issue.
