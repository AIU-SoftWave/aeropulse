#!/usr/bin/env python3
"""
AeroPulse Guided-Project GitHub Seeder (AIU-SOFTWAVE/aeropulse)

Idempotently creates:
  1. GitHub Organization Team (@AIU-SOFTWAVE/aeropulse-core) & 5 memberships
  2. Domain area:* labels
  3. 6 Milestones (M1-M6) on a 4-week sprint schedule
  4. 22 fully detailed, beginner-friendly Guided-Project Issues
  5. Native GitHub blocked_by issue dependencies (via link_issue_dependency.sh)
  6. GitHub Project V2 board attachment (AeroPulse — IoT Delivery Board)

Usage:
  python3 scripts/seed_guided_issues.py --owner AIU-SOFTWAVE --repo aeropulse [--dry-run]
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

TEAM_NAME = "AeroPulse Core"
TEAM_SLUG = "aeropulse-core"
TEAM_MEMBERS = [
    ("AbooSalh", "maintainer"),
    ("Mostafa-abozead", "member"),
    ("yomnaElmenawy", "member"),
    ("Slim-Hady", "member"),
    ("mostafaelbhary", "member"),
]

AREA_LABELS = [
    ("area:architecture", "1D4ED8", "System architecture, diagrams, MQTT & wireless design"),
    ("area:firmware", "7C3AED", "Raspberry Pi structured firmware & HAL adapters"),
    ("area:backend", "0284C7", "FastAPI server, SQLite time-series DB & AQI rules engine"),
    ("area:frontend", "DB2777", "Visual Kit Simulator, Live Dashboard & Wiring UI"),
    ("area:hardware", "B45309", "Hanback IoT Smart Server Plus HAT, sensors & actuators"),
    ("area:security", "991B1B", "TLS 1.2/1.3, Mosquitto auth, ACLs & hygiene audit"),
    ("area:evaluation", "047857", "Pytest CI, latency/accuracy evaluation, energy & IEEE report"),
    ("area:deployment", "4338CA", "Docker Compose, Raspberry Pi systemd & live monitoring"),
]

MILESTONES = [
    {
        "key": "M1",
        "title": "M1: Requirements, Architecture & Wiring Design",
        "due_on": "2026-12-09T23:59:59Z",
        "description": "Week 1: SRS mapped to CSE 464 R1-R10, 4-layer diagrams, MQTT/wireless specs, and conflict-free HAT pin wiring map.",
    },
    {
        "key": "M2",
        "title": "M2: Core IoT Stack, TLS Security & Pi Firmware",
        "due_on": "2026-12-11T23:59:59Z",
        "description": "Week 1: Mosquitto TLS+ACLs, Docker compose.yaml, FastAPI + SQLite DB, 3-level AQI Rules Engine, and Raspberry Pi HAL firmware.",
    },
    {
        "key": "M3",
        "title": "M3: Visual Kit Simulator, Dashboard & Wiring UI",
        "due_on": "2026-12-13T23:59:59Z",
        "description": "Week 1: 3-tab browser experience (Visual Kit Simulator with room physics, Live Monitoring Dashboard, Interactive HAT Wiring Guide).",
    },
    {
        "key": "M4",
        "title": "M4: Real Raspberry Pi Hardware Bring-Up",
        "due_on": "2026-12-20T23:59:59Z",
        "description": "Week 2: Detect SPI/I2C ADC bus on physical HAT, wire & test every sensor/actuator, and connect over Wi-Fi hotspot in HARDWARE_MODE=rpi.",
    },
    {
        "key": "M5",
        "title": "M5: Testing, Security Audit & Energy Evaluation",
        "due_on": "2026-12-27T23:59:59Z",
        "description": "Week 3: Automated Python CI, R9 TLS/ACL penetration audit, real active/idle mA energy measurements (R10), and latency/accuracy plots.",
    },
    {
        "key": "M6",
        "title": "M6: Deployment, Monitoring, IEEE Report & Demo",
        "due_on": "2027-01-03T23:59:59Z",
        "description": "Week 4: Raspberry Pi systemd auto-start, live health/LWT monitoring, 6-8 page IEEE conference paper, and 10-minute live demo rehearsal.",
    },
]

# 22 Guided-Project Issues (exact order guarantees stable issue numbers #1..#22 on a fresh repo)
GUIDED_ISSUES: list[dict[str, Any]] = [
    {
        "num": 1,
        "milestone": "M1",
        "title": "[M1] Define AeroPulse functional & non-functional requirements (CSE 464 R1-R10)",
        "assignee": "AbooSalh",
        "labels": ["type:docs", "priority:P0-blocker", "area:architecture"],
        "blocked_by": [],
        "branch": "docs/1-requirements-spec",
        "commit": "docs(requirements): define functional and CSE 464 R1-R10 SRS",
        "req": "All CSE 464 Requirements (R1–R10) & Report Section 1 (Introduction)",
        "concept": (
            "A Software Requirements Specification (SRS) is the team's contract. Before writing a single line of code, "
            "everyone agrees on what sensors we read, what physical units we report, what makes air quality GOOD vs POOR, "
            "and how we prove each grading requirement (R1–R10) during the Week 13 live demo."
        ),
        "steps": [
            "Create `docs/REQUIREMENTS.md` containing Problem Statement, Target Users (university lab students & instructors), and Goals.",
            "Map every single requirement **R1–R10** to AeroPulse's exact hardware/software design and measurable acceptance test.",
            "Document non-functional targets: telemetry interval (`2s`), closed-loop command latency (`< 500 ms` local LAN), offline local failsafe (`15s`), and zero hardcoded secrets.",
            "Define the 5 team roles (`@AbooSalh`, `@Mostafa-abozead`, `@yomnaElmenawy`, `@Slim-Hady`, `@mostafaelbhary`) so every teammate owns clear demo talking points.",
        ],
        "files": ["docs/REQUIREMENTS.md"],
        "verify": [
            "Confirm every requirement R1 through R10 appears in a traceability table with an explicit verification method.",
            "Run `check_hygiene.sh --dir . --forbid-glob \"CSE464_*.pdf\"` and verify zero findings.",
        ],
    },
    {
        "num": 2,
        "milestone": "M1",
        "title": "[M1] Design 4-layer IoT architecture, sequence diagram & 3-level AQI state machine",
        "assignee": "AbooSalh",
        "labels": ["type:docs", "priority:P0-blocker", "area:architecture"],
        "blocked_by": [1],
        "branch": "docs/2-architecture-and-fsm",
        "commit": "docs(architecture): add 4-layer diagram, sequence flow, and AQI FSM",
        "req": "Figure 1 Reference Architecture, R8 (Closed-Loop Control), Report Sections 2 & 4",
        "concept": (
            "IoT systems are organized into 4 layers: **Perception** (sensors/actuators), **Network** (Wi-Fi/TLS), "
            "**Data** (broker/database/rules), and **Application** (dashboard/alerts). A **Finite State Machine (FSM) with hysteresis** "
            "prevents a fan from rapidly flickering ON/OFF when dust hovers right at 35 µg/m³ — it turns ON at 35 µg/m³ and waits "
            "until dust drops to 28 µg/m³ before turning OFF."
        ),
        "steps": [
            "Create `docs/ARCHITECTURE.md` with a Mermaid **4-layer reference architecture diagram** showing uplink (solid) and downlink (dashed) paths.",
            "Add a Mermaid **Sequence Diagram** tracing `Sensor Read → Calibration → MQTT+TLS Telemetry → Rules Engine → SQLite → MQTT+TLS Command → Actuator → ACK`.",
            "Add a Mermaid **3-Level AQI State Machine (`GOOD` ↔ `MODERATE` ↔ `POOR`)** documenting exact hysteresis bands, PIR occupancy Eco scaling (`60%` occupied vs `35%` empty), and auto-expiring manual overrides.",
            "Document the offline local failsafe behavior when the Raspberry Pi loses Wi-Fi/MQTT connectivity for `> 15s`.",
        ],
        "files": ["docs/ARCHITECTURE.md"],
        "verify": [
            "Preview all Mermaid diagrams in GitHub Markdown / IDE to ensure zero syntax errors.",
            "Verify every block of the CSE 464 reference architecture (Sensors, MCU/Pi, Actuator, Wireless, Broker, Storage, Logic, Dashboard, Alerts/Control, Security, Energy) is present.",
        ],
    },
    {
        "num": 3,
        "milestone": "M1",
        "title": "[M1] Specify MQTT topic hierarchy, JSON schemas, QoS & Wi-Fi trade-off analysis",
        "assignee": "Slim-Hady",
        "labels": ["type:docs", "priority:P0-blocker", "area:architecture"],
        "blocked_by": [1],
        "branch": "docs/3-mqtt-wireless-spec",
        "commit": "docs(comms): specify MQTT topics, JSON schemas, and wireless trade-offs",
        "req": "R4 (Wireless Justification), R5 (Application Protocol & Topic Design), Report Section 5",
        "concept": (
            "**MQTT** is a publish/subscribe messaging protocol built for IoT. Devices publish small JSON packets to hierarchical "
            "topics like `lab/airquality/pi-01/telemetry` without knowing who is listening. **QoS 1** guarantees at-least-once delivery, "
            "and **Last Will & Testament (LWT)** makes the broker automatically alert the dashboard if the Raspberry Pi crashes or loses power."
        ),
        "steps": [
            "Add a **Wireless Trade-Off Table** in `docs/ARCHITECTURE.md` comparing **Wi-Fi (chosen)** vs BLE, Zigbee/Thread, and LoRa across range, data rate, power draw, infrastructure cost, and suitability for a powered lab Raspberry Pi.",
            "Document all 5 AeroPulse MQTT topics (`telemetry`, `status` + LWT, `cmd`, `ack`, `sim/env`) with direction, QoS, retain flags, and exact JSON payload examples.",
            "Document the Backend REST & WebSocket contract (`/api/health`, `/api/state`, `/api/history`, `/api/override`, `/api/sim/*`, `/api/export/csv`, `/ws/live`) so frontend and backend teammates can work in parallel.",
        ],
        "files": ["docs/ARCHITECTURE.md"],
        "verify": [
            "Check that topic names and JSON field keys match `AGENTS.md` 100%.",
            "Verify Wi-Fi justification cites range (~30–50m indoor), data rate (>50 Mbps), and wall-powered lab deployment.",
        ],
    },
    {
        "num": 4,
        "milestone": "M1",
        "title": "[M1] Design conflict-free pin-by-pin wiring map for IoT Smart Server Plus HAT",
        "assignee": "mostafaelbhary",
        "labels": ["type:docs", "priority:P0-blocker", "area:hardware"],
        "blocked_by": [1],
        "branch": "docs/4-hat-wiring-guide",
        "commit": "docs(hardware): add conflict-free IoT Smart Server Plus HAT wiring guide",
        "req": "R1 (Sensing + Digital Bus), R2 (Actuation), Report Section 3 (Hardware & Wiring Diagram)",
        "concept": (
            "The Raspberry Pi 40-pin header has special reserved pins: **SPI (`D07–D11`)**, **I2C (`D02–D03`)**, and **UART (`D14–D15`)**. "
            "Your Hanback `IoT Smart Server Plus` HAT uses SPI/I2C internally to talk to its 8-channel Analog ADC (`A0–A7`), which reads "
            "your analog Sharp Optical Dust Sensor. Assigning GPIO modules to free pins avoids bus collisions and protects the Pi."
        ),
        "steps": [
            "Create `docs/WIRING_GUIDE.md` with the exact silkscreen pinout of the `IoT Smart Server Plus` HAT.",
            "Document the conflict-free table mapping all 8 kit modules: Sharp GP2Y1010 Dust (`A0` + `D17`), DHT11 (`D04`), PIR (`D27`), Push Switch (`D22`), DC Motor Fan (`D18` PWM + `D23`), 5V Relay (`D24`), Buzzer (`D12`), RGB LED (`D05/D06/D13`).",
            "Include **3.3V vs 5V electrical safety warnings**, power-off wiring rules (`SW1` OFF before plugging wires), and the Sharp GP2Y1010 `280 µs` LED pulse timing diagram.",
            "Include a beginner-friendly 1-module-at-a-time bring-up checklist.",
        ],
        "files": ["docs/WIRING_GUIDE.md"],
        "verify": [
            "Confirm zero pins overlap with SPI (`D07–D11`), I2C (`D02–D03`), UART (`D14–D15`), or EEPROM (`D00–D01`).",
            "Verify every module pin name matches the physical silkscreen on the kit boards.",
        ],
    },
    {
        "num": 5,
        "milestone": "M2",
        "title": "[M2] Provision Mosquitto TLS 1.2/1.3 certs, non-default auth & least-privilege ACLs (R9)",
        "assignee": "Mostafa-abozead",
        "labels": ["type:infra", "priority:P0-blocker", "area:security"],
        "blocked_by": [3],
        "branch": "infra/5-mosquitto-tls-security",
        "commit": "infra(security): configure Mosquitto TLS 1.3, auth, ACLs, and setup script",
        "req": "R9 (Encrypted Transport TLS/DTLS, Authentication, No Default Passwords), Report Section 7",
        "concept": (
            "Plain MQTT on port `1883` sends sensor data and fan commands in cleartext so anyone on Wi-Fi can sniff or hijack the fan. "
            "We enforce **TLS on port `8883`** using a local Certificate Authority (`ca.crt`) + Broker certificate (`server.crt`), require "
            "random per-service passwords (`allow_anonymous false`), and enforce **Topic ACLs** so even if `pi_node` is compromised it cannot impersonate the backend."
        ),
        "steps": [
            "Create `mosquitto/config/mosquitto.conf` listening ONLY on TLS port `8883` (`tls_version tlsv1.2`, `allow_anonymous false`, `password_file`, `acl_file`).",
            "Create `mosquitto/config/acl.conf` granting `pi_node` write on `telemetry`/`status`/`ack` and read on `cmd`/`sim/env`, while `backend_service` has read on telemetry/status/ack and write on `cmd`/`sim/env`.",
            "Create `scripts/setup.py` to auto-generate `.env` with strong random passwords, OpenSSL CA + broker SAN certificates (`mosquitto`, `localhost`, `127.0.0.1`, optional `--host-ip`), and PBKDF2-SHA512 Mosquitto `passwd` file.",
            "Verify `.gitignore` excludes `.env`, `certs/`, and `mosquitto/config/passwd`.",
        ],
        "files": ["mosquitto/config/mosquitto.conf", "mosquitto/config/acl.conf", "scripts/setup.py"],
        "verify": [
            "Run `python3 scripts/setup.py` and confirm `.env`, `certs/ca.crt`, `certs/server.crt`, `certs/server.key`, and `mosquitto/config/passwd` are created.",
            "Run `git status` and confirm NONE of those generated secret files appear as untracked/staged.",
            "Run `check_hygiene.sh` and confirm Gitleaks reports zero secrets.",
        ],
    },
    {
        "num": 6,
        "milestone": "M2",
        "title": "[M2] Build Docker compose.yaml stack (mosquitto, backend, pi-node)",
        "assignee": "Mostafa-abozead",
        "labels": ["type:infra", "priority:P0-blocker", "area:deployment"],
        "blocked_by": [5],
        "branch": "infra/6-docker-compose-stack",
        "commit": "infra(docker): add compose.yaml orchestrating mosquitto, backend, and pi-node",
        "req": "R6 (Local Edge Backend), Reproducible Team Dev Environment",
        "concept": (
            "**Docker Compose** lets all 5 teammates start the exact same Mosquitto TLS broker, FastAPI backend, SQLite storage, "
            "and simulated Raspberry Pi node with a single command (`docker compose -f compose.yaml up --build`) regardless of whether they use Windows, macOS, or Linux. "
            "We name the file `compose.yaml` so our CI Hygiene workflow automatically validates it."
        ),
        "steps": [
            "Create `compose.yaml` with 3 services (`mosquitto`, `backend`, `pi-node`) on an isolated `aeropulse-net` bridge network.",
            "Mount `./certs` read-only (`:ro`) into all 3 services and `./data` into `backend` for persistent SQLite storage.",
            "Add container `healthcheck` directives so `backend` and `pi-node` wait until `mosquitto:8883` is ready.",
            "Expose port `8883` (so the physical Raspberry Pi can connect in Stage M4!) and port `8080` (Web UI & REST API).",
        ],
        "files": ["compose.yaml"],
        "verify": [
            "Run `docker compose --env-file .env.example -f compose.yaml config --quiet` and confirm exit code 0.",
            "Run `check_hygiene.sh --dir .` and confirm step `[5/5] Validating compose.yaml` passes.",
        ],
    },
    {
        "num": 7,
        "milestone": "M2",
        "title": "[M2] Build FastAPI backend, SQLite time-series DB, WebSockets & CSV export (R6)",
        "assignee": "AbooSalh",
        "labels": ["type:feature", "priority:P0-blocker", "area:backend"],
        "blocked_by": [3],
        "branch": "feat/7-backend-api-storage",
        "commit": "feat(backend): add FastAPI server, SQLite time-series DB, and WebSockets",
        "req": "R6 (Time-Series Storage & Edge Backend), Report Section 6 & Section 9 CSV Data",
        "concept": (
            "The **Backend** is the brain of AeroPulse. It connects to Mosquitto over TLS, saves every sensor packet into a "
            "timestamp-indexed **SQLite time-series database**, pushes real-time updates to open browsers over **WebSockets**, "
            "and lets you download clean **CSV files** for plotting accuracy and latency graphs in your IEEE report."
        ),
        "steps": [
            "Create `backend/database.py` with SQLite WAL mode and tables `telemetry`, `actuator_events`, and `alerts`, plus indexed timestamp queries and CSV export.",
            "Create `backend/app.py` (FastAPI) implementing all frozen REST & WebSocket endpoints from `AGENTS.md` (`/api/health`, `/api/state`, `/api/history`, `/api/override`, `/api/sim/*`, `/api/export/csv`, `/ws/live`).",
            "Connect `paho-mqtt` over TLS (`ca_certs`, `MQTT_BACKEND_USER`/`PASS`), subscribe to `telemetry`, `status`, and `ack`, and ring-buffer the last 40 raw MQTT JSON frames for the Dashboard MQTT Inspector.",
            "Create Hadolint-clean `backend/Dockerfile` (non-root user, `--no-cache-dir`, explicit `python:3.12-slim`) and `backend/requirements.txt`.",
        ],
        "files": ["backend/Dockerfile", "backend/requirements.txt", "backend/database.py", "backend/app.py"],
        "verify": [
            "Confirm `hadolint backend/Dockerfile` passes with zero warnings.",
            "Confirm `GET /api/health`, `GET /api/state`, `GET /api/history`, and `GET /api/export/csv` return valid responses.",
        ],
    },
    {
        "num": 8,
        "milestone": "M2",
        "title": "[M2] Implement closed-loop 3-level AQI Rules Engine with hysteresis & PIR Eco mode (R8)",
        "assignee": "AbooSalh",
        "labels": ["type:feature", "priority:P0-blocker", "area:backend"],
        "blocked_by": [2, 7],
        "branch": "feat/8-aqi-rules-engine",
        "commit": "feat(rules): implement 3-level AQI FSM with hysteresis and PIR eco mode",
        "req": "R8 (Closed-Loop Automatic Rule Turning Sensor Data into Actuator Commands)",
        "concept": (
            "Closed-loop control means the system doesn't just display numbers — it **acts automatically** to fix bad air. "
            "Using **hysteresis** prevents fan chatter near thresholds, **PIR occupancy awareness** drops moderate fan speed from "
            "`60%` to `35%` Eco mode when the lab is empty to save energy, and **auto-expiring manual overrides** ensure someone "
            "forgetting `Force Fan OFF` cannot leave the lab unsafe forever."
        ),
        "steps": [
            "Create `backend/rules_engine.py` implementing the `AQIRulesEngine` class with state transitions `GOOD ↔ MODERATE ↔ POOR` using configurable `.env` hysteresis thresholds.",
            "Implement actuator mapping: `GOOD` → Fan `0%`, Relay `OFF`, Green LED, Buzzer `OFF`; `MODERATE` → Fan `60%` (`35%` if unoccupied >60s), Relay `ON` (`OFF` in Eco), Yellow LED; `POOR` → Fan `100%`, Relay `ON`, Red LED, Buzzer pulsing when occupied.",
            "Implement manual override states (`auto`, `force_on`, `force_off`, `silence_buzzer`) with countdown auto-expiry back to `auto`.",
            "Emit structured alert events whenever AQI escalates, PIR eco-mode activates, or a sensor fault is reported.",
        ],
        "files": ["backend/rules_engine.py"],
        "verify": [
            "Run `python3 -m pytest tests/test_rules_and_calibration.py -v` and confirm all FSM, hysteresis, Eco, and override tests pass.",
        ],
    },
    {
        "num": 9,
        "milestone": "M2",
        "title": "[M2] Build structured pi_node firmware with swappable HAL (SimAdapter + RPiAdapter) (R1-R3)",
        "assignee": "Slim-Hady",
        "labels": ["type:feature", "priority:P0-blocker", "area:firmware"],
        "blocked_by": [2, 4, 5],
        "branch": "feat/9-pi-firmware-hal",
        "commit": "feat(firmware): add structured pi_node loop with SimAdapter and RPiAdapter HAL",
        "req": "R1 (Calibrated Sensing), R2 (Actuation), R3 (Structured Firmware), R10 (Power Estimate)",
        "concept": (
            "A **Hardware Abstraction Layer (HAL)** puts a clean Python interface (`BaseHardwareAdapter`) between your IoT logic and "
            "physical pins. In simulation (`HARDWARE_MODE=sim`), `SimAdapter` simulates Sharp GP2Y1010 voltage + **real room air physics** "
            "(spinning the fan actually cleans the simulated dust!). Next week on the physical Pi, you set `HARDWARE_MODE=rpi` and `RPiAdapter` "
            "reads the real HAT pins using the exact same firmware loop."
        ),
        "steps": [
            "Create `pi_node/config.py` with all conflict-free HAT pin constants and Sharp GP2Y1010 calibration math (`pm25 = max(0, (voltage - 0.6) / 0.005)`).",
            "Create `pi_node/hal/base.py`, `pi_node/hal/sim_adapter.py` (with closed-loop room dust/humidity decay physics, 5 demo presets, fault injection, and active/idle mA estimator), and `pi_node/hal/rpi_adapter.py` (supporting SPI MCP3208 / I2C ADS7828 ADC + GPIOZero + DHT11).",
            "Create `pi_node/main.py` structured super-loop: 2-second sensing cycle, MQTT+TLS with LWT, immediate downlink `/cmd` execution with `/ack` latency reporting (ms), virtual/physical Push Button toggle, and **15-second offline local failsafe**.",
            "Create Hadolint-clean `pi_node/Dockerfile`, `pi_node/requirements.txt`, and `pi_node/requirements-rpi.txt`.",
        ],
        "files": [
            "pi_node/Dockerfile",
            "pi_node/requirements.txt",
            "pi_node/requirements-rpi.txt",
            "pi_node/config.py",
            "pi_node/hal/base.py",
            "pi_node/hal/sim_adapter.py",
            "pi_node/hal/rpi_adapter.py",
            "pi_node/main.py",
        ],
        "verify": [
            "Run `python3 -m pytest tests/test_rules_and_calibration.py -v` verifying GP2Y1010 calibration and closed-loop fan physics.",
            "Run `hadolint pi_node/Dockerfile` and verify zero issues.",
        ],
    },
    {
        "num": 10,
        "milestone": "M3",
        "title": "[M3] Build Tab 1 — Interactive Visual Kit Simulator (SVG HAT, animated fan/LED/buzzer, room physics)",
        "assignee": "yomnaElmenawy",
        "labels": ["type:feature", "priority:P1-core", "area:frontend"],
        "blocked_by": [6, 8, 9],
        "branch": "feat/10-visual-kit-simulator",
        "commit": "feat(ui): build Tab 1 interactive visual Raspberry Pi kit simulator",
        "req": "Week-1 Visual Simulation Milestone & Interactive Demo Walkthrough",
        "concept": (
            "Instead of staring at terminal logs, the **Visual Kit Simulator** draws a live, interactive digital twin of your exact "
            "Hanback `IoT Smart Server Plus` suitcase kit right in the browser. When you trigger a soldering smoke spike, you see the "
            "RGB LED glow red, the relay switch click ON, the buzzer pulse, the DC fan spin rapidly, and the room dust cloud clear!"
        ),
        "steps": [
            "Build the Tab 1 visual board in `backend/static/index.html`, `styles.css`, and `app.js` depicting the Raspberry Pi HAT and all 8 modules with live state animations.",
            "Wire environment sliders (Dust injection rate, Humidity target, Temperature target, People in Lab toggle) to `POST /api/sim/env`.",
            "Add 5 one-click **Demo Scenario Presets** (*Normal Lab*, *Soldering Dust Spike*, *Humid Crowded Lab*, *Empty Lab Eco Mode*, *Sensor Fault*) wired to `POST /api/sim/preset`.",
            "Make the virtual **Push Button (`D22`)** clickable (`POST /api/sim/button`) and add an optional Web Audio API beep toggle for the virtual buzzer.",
        ],
        "files": ["backend/static/index.html", "backend/static/styles.css", "backend/static/app.js"],
        "verify": [
            "Open `http://localhost:8080`, click *Soldering Dust Spike*, and verify the DC fan spins at 100%, RGB LED turns red, Relay shows ON, Buzzer pulses, and PM2.5 decays once ventilated.",
        ],
    },
    {
        "num": 11,
        "milestone": "M3",
        "title": "[M3] Build Tab 2 — Live Monitoring Dashboard, Charts, Alerts, MQTT Inspector & Overrides (R7)",
        "assignee": "yomnaElmenawy",
        "labels": ["type:feature", "priority:P1-core", "area:frontend"],
        "blocked_by": [7, 8],
        "branch": "feat/11-live-dashboard-monitoring",
        "commit": "feat(ui): build Tab 2 live monitoring dashboard, charts, and overrides",
        "req": "R7 (Live + History Dashboard), R8 (Remote Downlink Overrides), R10 (Power Estimate Display)",
        "concept": (
            "An IoT operator needs to see **live status**, **historical trends**, **system health**, and **manual control buttons** "
            "at a glance. Including a live **MQTT Frame Inspector** also lets you prove to the instructor during the live demo that "
            "real structured JSON telemetry and downlink commands are flowing over MQTT+TLS."
        ),
        "steps": [
            "Build KPI cards for AQI Status Hero Badge, PM2.5 (µg/m³), Temperature (°C), Humidity (%RH), Lab Occupancy (PIR), and Estimated Current Draw (mA) / Battery Life.",
            "Add live + historical charts (PM2.5 & Fan %, Temperature & Humidity) populated from `GET /api/history` and streamed in real time via `WS /ws/live`.",
            "Add Device Health & Monitoring bar (`Online/Offline LWT`, `HARDWARE_MODE`, Uptime, Messages Received, Average Command Latency ms).",
            "Add Remote Override buttons (`Auto`, `Force Fan 100%`, `Force Fan OFF`, `Silence Buzzer`), Alert History feed, Live MQTT JSON Inspector, and an **Export CSV** button.",
        ],
        "files": ["backend/static/index.html", "backend/static/styles.css", "backend/static/app.js"],
        "verify": [
            "Verify charts update smoothly every 2 seconds via WebSocket with zero browser console errors.",
            "Click *Force Fan 100%* then *Return to Auto* and verify downlink `/cmd` + `/ack` appear in the MQTT Inspector.",
        ],
    },
    {
        "num": 12,
        "milestone": "M3",
        "title": "[M3] Build Tab 3 — Interactive Hover-Highlighted Pin Wiring Guide & Milestone Tracker",
        "assignee": "yomnaElmenawy",
        "labels": ["type:feature", "priority:P1-core", "area:frontend"],
        "blocked_by": [4],
        "branch": "feat/12-interactive-wiring-ui",
        "commit": "feat(ui): add Tab 3 interactive HAT wiring diagram and M1-M6 tracker",
        "req": "Beginner-Friendly Visual Wiring Guide & Team Stage Roadmap",
        "concept": (
            "Wiring 8 hardware modules onto a 40-pin Raspberry Pi header can be intimidating for beginners. An **interactive SVG wiring map** "
            "where clicking any module highlights its exact colored wires, pin labels (`A0`, `D17`, `D04`, `D18`, etc.), voltage rail (`3V3` vs `5V`), "
            "and safety tips eliminates wiring mistakes in the lab."
        ),
        "steps": [
            "Build an interactive SVG wiring schematic in Tab 3 mirroring the physical `IoT Smart Server Plus` HAT header labels.",
            "Add click/hover selection for all 8 modules showing exact pin-to-pin connections, voltage rail, bus type, and bring-up tip.",
            "Add a visual **Stage-by-Stage Milestone Tracker (M1–M6)** and team ownership legend inside Tab 3.",
        ],
        "files": ["backend/static/index.html", "backend/static/styles.css", "backend/static/app.js"],
        "verify": [
            "Click each of the 8 modules in Tab 3 and confirm pin highlights match `docs/WIRING_GUIDE.md` 100%.",
        ],
    },
    {
        "num": 13,
        "milestone": "M4",
        "title": "[M4] Verify Raspberry Pi OS, Wi-Fi hotspot & HAT ADC bus (SPI vs I2C)",
        "assignee": "mostafaelbhary",
        "labels": ["type:chore", "priority:P0-blocker", "area:hardware"],
        "blocked_by": [4],
        "branch": "chore/13-rpi-bus-verification",
        "commit": "chore(hardware): record Raspberry Pi OS, hotspot IP, and HAT ADC bus check",
        "req": "R1 (Digital Bus Verification), Physical Lab Bring-Up Prerequisite",
        "concept": (
            "Before plugging any jumper wires into the physical `IoT Smart Server Plus` board, we boot Raspberry Pi OS, enable **SPI** "
            "and **I2C** in `raspi-config`, connect the Pi to our laptop Wi-Fi hotspot (just like Lab 3), and detect whether the HAT's "
            "on-board ADC chip (`U3`) speaks **SPI (`MCP3208`)** or **I2C (`ADS7828`)**."
        ),
        "steps": [
            "Boot Raspberry Pi OS and enable SSH, SPI, and I2C via `sudo raspi-config` → Interface Options.",
            "Connect Raspberry Pi to the team laptop's 2.4 GHz Wi-Fi hotspot and verify ping to the laptop IP.",
            "Run `python3 scripts/check_rpi_hardware.py` on the Pi to detect `/dev/spidev0.0` and `i2cdetect -y 1` addresses.",
            "Document the confirmed ADC bus (`RPI_ADC_BUS=spi` or `i2c`) and baseline idle `A0` voltage in `docs/HARDWARE_BRINGUP_LOG.md`.",
        ],
        "files": ["scripts/check_rpi_hardware.py", "docs/HARDWARE_BRINGUP_LOG.md"],
        "verify": [
            "Attach redacted output of `python3 scripts/check_rpi_hardware.py` to the PR.",
        ],
    },
    {
        "num": 14,
        "milestone": "M4",
        "title": "[M4] Wire & calibrate physical sensors (GP2Y1010 Dust, DHT11, PIR, Push Button)",
        "assignee": "Slim-Hady",
        "labels": ["type:feature", "priority:P1-core", "area:hardware"],
        "blocked_by": [13],
        "branch": "feat/14-physical-sensor-calibration",
        "commit": "feat(hardware): calibrate physical GP2Y1010, DHT11, PIR, and switch",
        "req": "R1 (Calibrated Readings in Physical Units), Report Section 3 (Calibration)",
        "concept": (
            "Never wire everything at once! Wire **one sensor at a time** with HAT switch `SW1` OFF, verify its output, and measure "
            "the Sharp GP2Y1010's clean-air baseline voltage ($V_0$, usually ~0.6–0.9V) so your PM2.5 reading is accurately zeroed in clean lab air."
        ),
        "steps": [
            "Switch `SW1` OFF. Wire **DHT11** (`D04`), switch ON, and verify realistic °C & %RH readings with `python3 scripts/check_rpi_hardware.py --test dht11`.",
            "Switch `SW1` OFF. Wire **PIR** (`D27`) and **Push Switch** (`D22`), verify motion & button press events.",
            "Switch `SW1` OFF. Wire **Sharp GP2Y1010 Dust Sensor** (`A0` + `D17`), measure clean-air baseline voltage $V_0$, test with a brief dust/incense puff, and update `DUST_V0` in `pi_node/config.py` if needed.",
            "Record calibration curve values (clean air vs dust spike) in `docs/HARDWARE_BRINGUP_LOG.md` for Report Section 3.",
        ],
        "files": ["pi_node/config.py", "pi_node/hal/rpi_adapter.py", "docs/HARDWARE_BRINGUP_LOG.md"],
        "verify": [
            "All 4 physical inputs pass `check_rpi_hardware.py --test all-sensors` with calibrated physical units.",
        ],
    },
    {
        "num": 15,
        "milestone": "M4",
        "title": "[M4] Wire & verify physical actuators (DC Fan PWM, 5V Relay, RGB LED, Buzzer)",
        "assignee": "mostafaelbhary",
        "labels": ["type:feature", "priority:P1-core", "area:hardware"],
        "blocked_by": [13],
        "branch": "feat/15-physical-actuators",
        "commit": "feat(hardware): verify physical DC fan PWM, relay, RGB LED, and buzzer",
        "req": "R2 (System-Driven Actuation)",
        "concept": (
            "The DC Motor and 5V Relay draw higher current than small sensors, so they connect to the HAT's **5V rail** while their "
            "control signals come from GPIO (`D18`/`D23` for PWM speed + direction, `D24` for Relay). Testing each actuator safely "
            "confirms active-HIGH vs active-LOW logic (many Songle 5V relays are active-LOW or active-HIGH depending on the PCB driver)."
        ),
        "steps": [
            "Switch `SW1` OFF. Wire **RGB LED** (`D05/D06/D13`) and **Buzzer** (`D12`), verify Green/Yellow/Red/Blue and short beep.",
            "Switch `SW1` OFF. Wire **5V Relay** (`D24`), test toggling ON/OFF and verify whether relay is active-HIGH or active-LOW (set `RELAY_ACTIVE_HIGH` in `pi_node/config.py`).",
            "Switch `SW1` OFF. Wire **DC Motor** (`D18` PWM + `D23`), test `0%`, `60%`, and `100%` speeds cleanly.",
        ],
        "files": ["pi_node/config.py", "pi_node/hal/rpi_adapter.py", "docs/HARDWARE_BRINGUP_LOG.md"],
        "verify": [
            "All 4 actuators respond cleanly to `python3 scripts/check_rpi_hardware.py --test all-actuators`.",
        ],
    },
    {
        "num": 16,
        "milestone": "M4",
        "title": "[M4] End-to-end physical hardware integration over Wi-Fi hotspot (HARDWARE_MODE=rpi)",
        "assignee": "Slim-Hady",
        "labels": ["type:feature", "priority:P0-blocker", "area:hardware"],
        "blocked_by": [6, 9, 14, 15],
        "branch": "feat/16-physical-rpi-integration",
        "commit": "feat(hardware): validate end-to-end physical Pi loop over Wi-Fi TLS",
        "req": "Full 4-Layer Closed Loop (R1–R9) on Real Hardware",
        "concept": (
            "This is the magic moment of our HAL architecture: you flip ONE environment variable (`HARDWARE_MODE=rpi`) on the physical "
            "Raspberry Pi, copy `certs/ca.crt` from the laptop, point `MQTT_HOST` to the laptop's hotspot IP (re-running `scripts/setup.py --host-ip <IP>`), "
            "and watch your real sensors drive the real fan, relay, RGB LED, buzzer, and live laptop dashboard over encrypted Wi-Fi!"
        ),
        "steps": [
            "On the laptop, regenerate broker cert with the laptop hotspot IP: `python3 scripts/setup.py --host-ip <LAPTOP_IP>` and restart `mosquitto` + `backend` (stop simulated `pi-node` container: `docker compose -f compose.yaml up -d mosquitto backend`).",
            "Copy `certs/ca.crt` and Pi credentials to the Raspberry Pi (`HARDWARE_MODE=rpi`, `MQTT_HOST=<LAPTOP_IP>`).",
            "Install Pi dependencies (`pip install -r pi_node/requirements-rpi.txt`) and launch `python3 -m pi_node.main`.",
            "Trigger real dust/breath humidity on the physical sensors and confirm automatic fan ramp-up, relay click, RGB LED color change, and live dashboard charts.",
        ],
        "files": ["docs/HARDWARE_BRINGUP_LOG.md"],
        "verify": [
            "Dashboard shows `hw_mode: rpi` and `Online` via TLS.",
            "Physical sensor spike triggers automatic physical fan/LED/buzzer response within `< 500 ms`.",
        ],
    },
    {
        "num": 17,
        "milestone": "M5",
        "title": "[M5] Add automated Python CI workflow (pytest + ruff + TLS setup check)",
        "assignee": "Mostafa-abozead",
        "labels": ["type:test", "priority:P1-core", "area:evaluation"],
        "blocked_by": [7, 9],
        "branch": "test/17-python-ci-workflow",
        "commit": "ci(tests): add pytest, ruff lint, and TLS setup validation workflow",
        "req": "Automated Regression Testing & Clean Code Quality (15% Design Quality Rubric)",
        "concept": (
            "Continuous Integration (CI) automatically runs our unit tests and Python linter (`ruff`) on GitHub every time any "
            "teammate pushes code or opens a PR. That guarantees a quick UI tweak or hardware fix never accidentally breaks AQI hysteresis or calibration math."
        ),
        "steps": [
            "Create `tests/test_rules_and_calibration.py` testing GP2Y1010 calibration, `GOOD ↔ MODERATE ↔ POOR` transitions, hysteresis deadbands, PIR Eco mode, override auto-expiry, closed-loop room physics, and SQLite persistence.",
            "Create `.github/workflows/ci-tests.yml` running `ruff check`, `python3 scripts/setup.py --ci`, and `pytest tests/ -v` on every push and PR.",
        ],
        "files": ["tests/test_rules_and_calibration.py", ".github/workflows/ci-tests.yml"],
        "verify": [
            "Run `python3 -m pytest tests/ -v` locally and confirm 100% pass.",
            "Confirm both `Hygiene & Secret Scan` and `Python Tests & Lint` pass green on GitHub Actions.",
        ],
    },
    {
        "num": 18,
        "milestone": "M5",
        "title": "[M5] Run R9 security audit (TLS handshake, rejected plaintext/anon/ACL bypass evidence)",
        "assignee": "Mostafa-abozead",
        "labels": ["type:test", "priority:P1-core", "area:security"],
        "blocked_by": [5, 16],
        "branch": "test/18-security-audit",
        "commit": "test(security): add R9 TLS, authentication, and ACL enforcement evidence",
        "req": "R9 (Security — Real Measures, Not Only Text · 10% Grading Weight), Report Section 7",
        "concept": (
            "The grading rubric explicitly says: *'Real measures and real measurements, not only text'*. Running an automated "
            "security audit script (plus an optional `openssl s_client` / Wireshark screenshot) proves empirically that plaintext MQTT, "
            "anonymous logins, bad passwords, and unauthorized topic publishes are all rejected by Mosquitto."
        ),
        "steps": [
            "Run `python3 scripts/verify_tls_security.py` against the live Mosquitto TLS broker.",
            "Capture redacted terminal evidence proving: (1) TLS 1.2/1.3 cipher negotiated, (2) plaintext connection rejected, (3) anonymous login rejected, (4) `pi_node` attempting to publish to `/cmd` is blocked by ACL.",
            "Save redacted verification report in `docs/EVALUATION_EVIDENCE.md` for Report Section 7.",
        ],
        "files": ["scripts/verify_tls_security.py", "docs/EVALUATION_EVIDENCE.md"],
        "verify": [
            "`python3 scripts/verify_tls_security.py` exits with code 0 and prints PASS on all 4 security assertions.",
        ],
    },
    {
        "num": 19,
        "milestone": "M5",
        "title": "[M5] Measure real active/idle current (mA) & calculate battery life (R10)",
        "assignee": "mostafaelbhary",
        "labels": ["type:test", "priority:P1-core", "area:evaluation"],
        "blocked_by": [16],
        "branch": "test/19-energy-measurements",
        "commit": "test(energy): record measured active/idle currents and battery life math",
        "req": "R10 (Measure Active & Idle Current + Estimate Battery Life · 10% Grading Weight), Report Section 8",
        "concept": (
            "To calculate battery life on a real IoT node, measure average current in **Idle/GOOD** mode ($I_{\\text{idle}}$), "
            "**Eco/MODERATE** mode ($I_{\\text{eco}}$), and **Active/POOR** mode ($I_{\\text{active}}$, Fan 100% + Relay + Buzzer + Wi-Fi TX). "
            "Then compute weighted average current $I_{\\text{avg}} = \\sum d_i I_i$ and estimate runtime on a 10,000 mAh power bank: "
            "$T_{\\text{hours}} = (10000 \\times 0.85) / I_{\\text{avg}}$ (accounting for 85% DC-DC efficiency)."
        ),
        "steps": [
            "Connect an inline USB power meter (or multimeter in series on 5V rail) to the physical Raspberry Pi + HAT.",
            "Record steady current (mA) and voltage (V) in 3 modes: `GOOD (Idle)`, `MODERATE (Eco 35% vs Occupied 60%)`, and `POOR (Full 100% + Relay + Buzzer)`.",
            "Compare measured mA against `SimAdapter`'s power model and compute duty-cycle battery life for a 10,000 mAh pack in `docs/EVALUATION_EVIDENCE.md`.",
        ],
        "files": ["docs/EVALUATION_EVIDENCE.md"],
        "verify": [
            "Table includes real measured mA, duty cycle assumptions, and step-by-step battery-life math ready for Report Section 8.",
        ],
    },
    {
        "num": 20,
        "milestone": "M5",
        "title": "[M5] Evaluate latency, packet loss & sensor accuracy with exported CSV charts",
        "assignee": "mostafaelbhary",
        "labels": ["type:test", "priority:P1-core", "area:evaluation"],
        "blocked_by": [11, 16],
        "branch": "test/20-system-evaluation",
        "commit": "test(eval): record end-to-end latency, packet loss, and CSV evaluation plots",
        "req": "Report Section 9 (Evaluation: Latency, Packet Loss & Accuracy on Real System)",
        "concept": (
            "Section 9 of your IEEE report requires **real measured numbers** from your running system. Because AeroPulse logs "
            "command round-trip `latency_ms` in `/ack` and exports clean time-series data via `GET /api/export/csv`, you can compute "
            "p50/p95 command latency, packet delivery rate over a 10-minute run, and clean-air vs dust-spike response graphs effortlessly."
        ),
        "steps": [
            "Run the physical (and simulated) system continuously for at least 10 minutes with 3 controlled dust/humidity events.",
            "Download time-series CSV from `GET /api/export/csv` and summary metrics from `GET /api/health`.",
            "Compute mean/p95 command latency (ms), packet delivery ratio (%), and DHT11 temperature accuracy vs a reference thermometer.",
            "Generate publication-ready plots (PM2.5 & Fan response over time, latency histogram) and document results in `docs/EVALUATION_EVIDENCE.md`.",
        ],
        "files": ["docs/EVALUATION_EVIDENCE.md"],
        "verify": [
            "Include p50/p95 latency, packet loss %, and response-time evidence suitable for IEEE report figures.",
        ],
    },
    {
        "num": 21,
        "milestone": "M6",
        "title": "[M6] Configure Raspberry Pi systemd auto-start service & live device health monitoring",
        "assignee": "Slim-Hady",
        "labels": ["type:infra", "priority:P1-core", "area:deployment"],
        "blocked_by": [11, 16],
        "branch": "infra/21-rpi-systemd-monitoring",
        "commit": "infra(deploy): verify Raspberry Pi systemd service and LWT health monitoring",
        "req": "Production-Grade Edge Deployment & Live Monitoring (Demo Reliability)",
        "concept": (
            "In a live university demo, unplugging and replugging the Raspberry Pi shouldn't require frantic SSH commands. "
            "Installing `aeropulse-node.service` with **systemd** makes the Pi start reading sensors and reconnecting to TLS MQTT "
            "automatically on boot (`Restart=always`), while **MQTT Last Will (LWT)** + `/api/health` immediately show `OFFLINE` on the dashboard if power is pulled."
        ),
        "steps": [
            "Verify `scripts/install_pi_service.sh` passes `shellcheck` with zero warnings.",
            "Run `sudo bash scripts/install_pi_service.sh` on the Raspberry Pi and verify `systemctl status aeropulse-node` is `active (running)`.",
            "Test reboot resilience: reboot the Pi, verify the Dashboard flips to `OFFLINE` (via LWT) and automatically returns to `ONLINE` once booted.",
            "Test broker disconnect failsafe: pause Mosquitto for 20s and confirm the Pi triggers local ventilation automatically when dust rises.",
        ],
        "files": ["scripts/install_pi_service.sh", "docs/EVALUATION_EVIDENCE.md"],
        "verify": [
            "`shellcheck scripts/install_pi_service.sh` passes cleanly.",
            "Reboot & LWT offline→online recovery verified on the Live Dashboard.",
        ],
    },
    {
        "num": 22,
        "milestone": "M6",
        "title": "[M6] Write 6-8 page IEEE conference report & rehearse 10-minute live demo + Q&A",
        "assignee": "yomnaElmenawy",
        "labels": ["type:docs", "priority:P0-blocker", "area:evaluation"],
        "blocked_by": [18, 19, 20, 21],
        "branch": "docs/22-ieee-report-and-demo",
        "commit": "docs(report): prepare IEEE 10-section report outline and live demo runbook",
        "req": "Final Deliverables: IEEE Conference Format Report (15%) & 10-Min Live Demo + Q&A (10%)",
        "concept": (
            "The final IEEE paper (6–8 pages) must follow all 10 required sections from `CSE464_CourseProject.pdf` and transparently "
            "cite all libraries, tutorials, and AI tools used. Rehearsing a timed 10-minute demo script ensures every one of the 5 "
            "teammates can confidently answer technical questions about their layer."
        ),
        "steps": [
            "Assemble the 10-section IEEE paper using artifacts already created across M1–M5 (Architecture diagrams, Wiring table, MQTT/Wi-Fi trade-off table, Dashboard screenshots, TLS audit, Energy table, Evaluation plots).",
            "Include transparent citations for libraries (`FastAPI`, `paho-mqtt`, `Chart.js`, `Eclipse Mosquitto`, `gpiozero`) and AI assistance.",
            "Rehearse the timed 10-minute demo script: 2 min Architecture (`@AbooSalh`) → 2 min Hardware & Wiring (`@mostafaelbhary`) → 2 min TLS Security, Docker & CI (`@Mostafa-abozead`) → 2 min Live Closed-Loop Demo & Dashboard (`@Slim-Hady` + `@yomnaElmenawy`) → 2 min Energy & Q&A.",
        ],
        "files": ["docs/DEMO_RUNBOOK.md"],
        "verify": [
            "Report matches IEEE 2-column conference format, 6–8 pages, all 10 sections complete.",
            "Every team member (`@AbooSalh`, `@Mostafa-abozead`, `@yomnaElmenawy`, `@Slim-Hady`, `@mostafaelbhary`) can explain any part of the stack.",
        ],
    },
]


def run(cmd: list[str], *, check: bool = True, input_text: str | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, text=True, input=input_text, capture_output=True, check=check)


def format_issue_body(issue: dict[str, Any]) -> str:
    blockers = (
        ", ".join(f"#{b}" for b in issue["blocked_by"])
        if issue["blocked_by"]
        else "None — ready to start immediately!"
    )
    steps_md = "\n".join(f"{i}. {s}" for i, s in enumerate(issue["steps"], start=1))
    files_md = "\n".join(f"- `{f}`" for f in issue["files"])
    verify_md = "\n".join(f"- [ ] {v}" for v in issue["verify"])
    return f"""## 1. Mission & Course Requirement Mapping
- **Milestone:** `{issue['milestone']}`
- **Primary Owner:** `@{issue['assignee']}`
- **CSE 464 Alignment:** {issue['req']}

## 2. Beginner Concept Guide
> {issue['concept']}

## 3. Prerequisites & Native Dependencies
- **Native `blocked_by` issues:** {blockers}
- Before starting, inspect live blockers:
  ```bash
  ~/.gemini/config/skills/github-workflow-hygiene/scripts/link_issue_dependency.sh --list {issue['num']}
  ```

## 4. Step-by-Step Guided Implementation
### Branch Setup
```bash
git checkout main && git pull origin main
git checkout -b {issue['branch']}
```

### Target Files
{files_md}

### Guided Tasks
{steps_md}

## 5. Verification & Acceptance Criteria
{verify_md}
- [ ] Local hygiene check passes (`~/.gemini/config/skills/github-workflow-hygiene/scripts/check_hygiene.sh --dir . --forbid-glob "CSE464_*.pdf"`)
- [ ] Zero secrets, personal emails, or course handout PDFs introduced

## 6. Conventional Commit & PR Handoff
```bash
git add -A
git commit -m "{issue['commit']}"
git push -u origin {issue['branch']}
gh pr create --fill --body "Closes #{issue['num']}"
```
"""


def ensure_org_team(owner: str, repo: str, dry_run: bool) -> None:
    print(f"==> [1/6] Ensuring GitHub Org Team @{owner}/{TEAM_SLUG}...")
    if dry_run:
        print(f"  [DRY-RUN] Create/verify team '{TEAM_NAME}' with members {[m[0] for m in TEAM_MEMBERS]} and grant push on {owner}/{repo}")
        return

    res = run(["gh", "api", f"orgs/{owner}/teams/{TEAM_SLUG}"], check=False)
    if res.returncode != 0:
        create = run(
            [
                "gh", "api", "--method", "POST", f"orgs/{owner}/teams",
                "-f", f"name={TEAM_NAME}",
                "-f", "description=AeroPulse IoT Air Quality engineering team (CSE 464)",
                "-f", "privacy=closed",
            ],
            check=False,
        )
        if create.returncode == 0:
            print(f"  Created org team @{owner}/{TEAM_SLUG}")
        else:
            print(f"  Note: Could not create org team (check org admin scope): {create.stderr.strip()}")
            return
    else:
        print(f"  Org team @{owner}/{TEAM_SLUG} already exists.")

    for handle, role in TEAM_MEMBERS:
        m = run(
            [
                "gh", "api", "--method", "PUT",
                f"orgs/{owner}/teams/{TEAM_SLUG}/memberships/{handle}",
                "-f", f"role={role}",
            ],
            check=False,
        )
        status = "OK" if m.returncode == 0 else f"WARN ({m.stderr.strip()[:80]})"
        print(f"  Member @{handle} ({role}): {status}")

    perm = run(
        [
            "gh", "api", "--method", "PUT",
            f"orgs/{owner}/teams/{TEAM_SLUG}/repos/{owner}/{repo}",
            "-f", "permission=push",
        ],
        check=False,
    )
    print("  Team repo push permission:", "OK" if perm.returncode == 0 else f"WARN ({perm.stderr.strip()[:80]})")


def ensure_area_labels(full_repo: str, dry_run: bool) -> None:
    print("==> [2/6] Creating domain area:* labels...")
    for name, color, desc in AREA_LABELS:
        if dry_run:
            print(f"  [DRY-RUN] Label {name} (#{color})")
            continue
        run(
            ["gh", "label", "create", name, "--repo", full_repo, "--color", color, "--description", desc, "--force"],
            check=True,
        )
    print(f"  Ensured {len(AREA_LABELS)} area:* labels.")


def ensure_milestones(full_repo: str, dry_run: bool) -> dict[str, int]:
    print("==> [3/6] Creating 6 Milestones (4-week sprint)...")
    if dry_run:
        return {m["key"]: idx for idx, m in enumerate(MILESTONES, start=1)}

    existing_raw = run(["gh", "api", f"repos/{full_repo}/milestones?state=all&per_page=100"]).stdout
    existing = {m["title"]: m["number"] for m in json.loads(existing_raw)}
    mapping: dict[str, int] = {}

    for m in MILESTONES:
        if m["title"] in existing:
            mapping[m["key"]] = existing[m["title"]]
            print(f"  Milestone {m['key']} already exists (#{existing[m['title']]})")
            continue
        created = json.loads(
            run(
                [
                    "gh", "api", "--method", "POST", f"repos/{full_repo}/milestones",
                    "-f", f"title={m['title']}",
                    "-f", f"due_on={m['due_on']}",
                    "-f", f"description={m['description']}",
                ]
            ).stdout
        )
        mapping[m["key"]] = created["number"]
        print(f"  Created Milestone {m['key']} (#{created['number']}): due {m['due_on'][:10]}")
    return mapping


def ensure_issues(
    full_repo: str,
    milestone_map: dict[str, int],
    dry_run: bool,
    *,
    update_existing: bool = False,
) -> dict[int, tuple[int, str]]:
    print("==> [4/6] Creating/syncing 22 Guided-Project Issues...")
    if dry_run:
        return {i["num"]: (i["num"], f"https://github.com/{full_repo}/issues/{i['num']}") for i in GUIDED_ISSUES}

    existing_raw = run(["gh", "api", f"repos/{full_repo}/issues?state=all&per_page=100"]).stdout
    existing_by_title = {
        it["title"]: (it["number"], it["html_url"], it.get("body") or "")
        for it in json.loads(existing_raw)
        if "pull_request" not in it
    }

    num_map: dict[int, tuple[int, str]] = {}
    for issue in GUIDED_ISSUES:
        body = format_issue_body(issue)
        if issue["title"] in existing_by_title:
            gh_num, url, old_body = existing_by_title[issue["title"]]
            num_map[issue["num"]] = (gh_num, url)
            if update_existing and old_body.strip() != body.strip():
                patch = {"body": body, "assignees": [issue["assignee"]]}
                res = run(
                    ["gh", "api", "--method", "PATCH", f"repos/{full_repo}/issues/{gh_num}", "--input", "-"],
                    input_text=json.dumps(patch),
                    check=False,
                )
                if res.returncode == 0:
                    print(f"  Updated #{gh_num} (@{issue['assignee']}): {issue['title']}")
                else:
                    print(f"  WARN updating #{gh_num}: {res.stderr.strip()[:100]}")
            else:
                print(f"  Exists #{gh_num}: {issue['title']}")
            continue
        payload = {
            "title": issue["title"],
            "body": body,
            "labels": issue["labels"],
            "milestone": milestone_map[issue["milestone"]],
            "assignees": [issue["assignee"]],
        }
        res = run(
            ["gh", "api", "--method", "POST", f"repos/{full_repo}/issues", "--input", "-"],
            input_text=json.dumps(payload),
            check=False,
        )
        if res.returncode != 0:
            # Fallback without assignee if collaborator invite is still pending
            payload.pop("assignees", None)
            res = run(
                ["gh", "api", "--method", "POST", f"repos/{full_repo}/issues", "--input", "-"],
                input_text=json.dumps(payload),
                check=True,
            )
            created = json.loads(res.stdout)
            print(f"  Created #{created['number']} (assignee pending invite): {issue['title']}")
        else:
            created = json.loads(res.stdout)
            print(f"  Created #{created['number']} (@{issue['assignee']}): {issue['title']}")
        num_map[issue["num"]] = (created["number"], created["html_url"])
    return num_map


def link_dependencies(full_repo: str, num_map: dict[int, tuple[int, str]], dry_run: bool) -> None:
    print("==> [5/6] Linking native GitHub blocked_by dependencies...")
    link_script = Path.home() / ".gemini/config/skills/github-workflow-hygiene/scripts/link_issue_dependency.sh"
    for issue in GUIDED_ISSUES:
        if not issue["blocked_by"]:
            continue
        target_num = num_map[issue["num"]][0]
        blocker_nums = [str(num_map[b][0]) for b in issue["blocked_by"]]
        if dry_run:
            print(f"  [DRY-RUN] #{target_num} blocked_by {blocker_nums}")
            continue
        if link_script.exists():
            res = run(["bash", str(link_script), "--repo", full_repo, str(target_num), *blocker_nums], check=False)
            if res.returncode != 0:
                print(f"  WARN linking #{target_num}: {res.stderr.strip()}")
        else:
            for b_str in blocker_nums:
                b_id = run(["gh", "api", f"repos/{full_repo}/issues/{b_str}", "--jq", ".id"]).stdout.strip()
                run(
                    [
                        "gh", "api", "--method", "POST",
                        f"repos/{full_repo}/issues/{target_num}/dependencies/blocked_by",
                        "-F", f"issue_id={b_id}",
                    ],
                    check=False,
                )
    print("  Native blocked_by dependency graph complete.")


def attach_to_project_v2(owner: str, project_title: str, num_map: dict[int, tuple[int, str]], dry_run: bool) -> None:
    print(f"==> [6/6] Attaching 22 issues to Project V2 '{project_title}'...")
    if dry_run:
        print(f"  [DRY-RUN] Attach {len(num_map)} issues to Project V2 '{project_title}' under {owner}")
        return

    res = run(["gh", "project", "list", "--owner", owner, "--format", "json"], check=False)
    if res.returncode != 0:
        print(f"  Note: Skipping Project V2 attachment (run 'gh auth refresh -s project'): {res.stderr.strip()[:120]}")
        return
    data = json.loads(res.stdout)
    projects = data.get("projects", [])
    match = next((p for p in projects if p.get("title") == project_title), None)
    if not match:
        print(f"  Note: Project '{project_title}' not found under {owner}; skipping item attachment.")
        return

    proj_num = str(match["number"])
    attached = 0
    for _, (_, url) in sorted(num_map.items()):
        add = run(["gh", "project", "item-add", proj_num, "--owner", owner, "--url", url], check=False)
        if add.returncode == 0:
            attached += 1
    print(f"  Attached {attached}/{len(num_map)} issues to Project V2 #{proj_num} ({match.get('url', '')}).")


def main() -> int:
    parser = argparse.ArgumentParser(description="Seed AeroPulse GitHub org team, milestones, 22 guided issues, and dependencies.")
    parser.add_argument("--owner", default="AIU-SOFTWAVE")
    parser.add_argument("--repo", default="aeropulse")
    parser.add_argument("--project-title", default="AeroPulse — IoT Delivery Board")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--sync-issues-only", action="store_true", help="Only update existing issue bodies & assignees where changed")
    args = parser.parse_args()

    full_repo = f"{args.owner}/{args.repo}"
    if args.sync_issues_only:
        ensure_issues(full_repo, {}, args.dry_run, update_existing=True)
        print(f"\nSynced issue bodies at https://github.com/{full_repo}")
        return 0

    ensure_org_team(args.owner, args.repo, args.dry_run)
    ensure_area_labels(full_repo, args.dry_run)
    m_map = ensure_milestones(full_repo, args.dry_run)
    i_map = ensure_issues(full_repo, m_map, args.dry_run, update_existing=True)
    link_dependencies(full_repo, i_map, args.dry_run)
    attach_to_project_v2(args.owner, args.project_title, i_map, args.dry_run)
    print(f"\nDone! Seeded AeroPulse Guided Project at https://github.com/{full_repo}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
