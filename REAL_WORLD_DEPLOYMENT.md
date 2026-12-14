# AeroPulse — Simulation to Real-World Deployment Guide

> **Product:** **AeroPulse** — Autonomous Lab Air Quality Sensing & Closed-Loop Ventilation IoT Platform  
> **Target Hardware:** Raspberry Pi 4 Model B + Hanback Electronics `IoT Smart Server Plus` HAT  
> **Aligned Contracts:** [`AGENTS.md`](../AGENTS.md) · [`docs/WIRING_GUIDE.md`](./WIRING_GUIDE.md) · [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) · [`.agents/skills/rpi-hardware-bringup/SKILL.md`](../.agents/skills/rpi-hardware-bringup/SKILL.md)

This guide explains how to transition **AeroPulse** from the virtual **PiForge Lab** (`https://getpiforge.com/lab`) and local Docker **Visual Kit Simulator** (`HARDWARE_MODE=sim`) to a **physical, production-ready Raspberry Pi deployment** (`HARDWARE_MODE=rpi`) operating in a real electronics or chemistry laboratory.

---

## 1. Simulation-to-Hardware Mapping

Both the **PiForge Lab** circuit and the **Docker `SimAdapter`** exercise the exact same conflict-free Broadcom (`BCM`) pin map, Sharp `GP2Y1010` calibration formula, 3-level AQI hysteresis engine, PIR occupancy-aware Eco mode, and `D22` local override switch used on physical hardware.

| AeroPulse Subsystem | BCM Pin | Physical Pin | PiForge Lab Simulation Component | Real-World Physical Hardware (`IoT Smart Server Plus` HAT) |
| :--- | :---: | :---: | :--- | :--- |
| **AQI Status — Red (`POOR`)** | `GPIO 5` (`D05`) | Pin 29 | Red LED → `GPIO 5` + `GND` | `RGB LED` (`LD1`) → `R` pin |
| **AQI Status — Green (`GOOD`)** | `GPIO 6` (`D06`) | Pin 31 | Green LED → `GPIO 6` + `GND` | `RGB LED` (`LD1`) → `G` pin (`R+G` = Yellow `MODERATE`) |
| **Override Status — Blue (`force_on`)** | `GPIO 13` (`D13`) | Pin 33 | Blue LED → `GPIO 13` + `GND` | `RGB LED` (`LD1`) → `B` pin |
| **Ventilation Fan PWM (`DC_A`)** | `GPIO 18` (`D18`) | Pin 12 | Green LED (HW PWM brightness) | `DC Motor` (`MOTOR`) → `DC_A` (HW PWM 0% / 35% / 60% / 100%) |
| **Ventilation Fan DIR (`DC_B`)** | `GPIO 23` (`D23`) | Pin 16 | *Fixed forward direction in sim* | `DC Motor` (`MOTOR`) → `DC_B` (`LOW` forward exhaust) |
| **5V Exhaust Relay (`RELAY`)** | `GPIO 24` (`D24`) | Pin 18 | Red LED (Relay coil indicator) | `5V Relay` (`SRD-05VDC-SL-C`) → `RELAY` (`NO`/`COM` dry contact) |
| **Audible Alarm (`BUZZER`)** | `GPIO 12` (`D12`) | Pin 32 | Piezo Buzzer → `GPIO 12` + `GND` | `BUZZER` → `BUZZER` (`3V3`, PWM pulsing in occupied `POOR`) |
| **Local Override (`SWITCH`)** | `GPIO 22` (`D22`) | Pin 15 | Tactile Push Button (`PUD_UP`) | `Push Button` (`SWITCH`) → `SW` (`3V3`, toggles `force_on` ↔ `auto`) |
| **Dust Sensor (`GP2Y1010`)** | `A0` + `GPIO 17` | ADC `A0` + Pin 11 | Closed-loop physics (`dust_v → pm25`) | `V0 → A0 (S)`, `LED → D17` (`280 µs` pulse), `VCC → 5V`, `GND → GND` |
| **Temp & Humidity (`DHT11`)** | `GPIO 4` (`D04`) | Pin 7 | Closed-loop physics (`temp_c`, `humidity`) | `DHT11` (`J21`) → `D04` (`3V3` rail, `>= 2.0 s` polling) |
| **Occupancy (`PIR`)** | `GPIO 27` (`D27`) | Pin 13 | Scenario occupancy flag (`occupied`) | `PIR` (`J6`) → `D27` (`5V` VCC, verify `<= 3.3V` signal before wiring) |

> **Reserved Bus Pins (NEVER Assign):** `D00–D01` (HAT ID EEPROM), `D02–D03` (`I2C1` — kept free for future NDIR CO₂/VOC expansion), `D07–D11` (`SPI0` — used by onboard `MCP3208` ADC), and `D14–D15` (`UART0` serial console).

---

## 2. Mandatory Electrical Safety Checklist (Read Before Wiring)

1. **Strict `3.3V` GPIO Logic — NOT `5V` Tolerant:** Raspberry Pi BCM GPIO pins (`D00–D27`) operate at `3.3V` CMOS logic. Never apply a `5V` signal directly to any GPIO input (`D04`, `D22`, `D27`). Measure the `PIR` signal pin with a multimeter first to confirm it outputs `~3.3V` HIGH when triggered.
2. **Power-Off Wiring Rule:** Always slide HAT switch `SW1` to **OFF** and unplug both the `5V DC` barrel jack and USB-C power before adding, removing, or moving any jumper wire.
3. **No `220V` AC Mains on Kit Relay:** Only switch safe dry-contact or low-voltage DC (`<= 12V–24V`) loads on the `SRD-05VDC-SL-C` relay screw terminals (`NO`, `COM`, `NC`). Never connect mains AC to an exposed breadboard/kit relay.
4. **Polyfuse `F1` & `LED2` Check:** After wiring, slide `SW1` to **ON** and verify `LED2` (`PWR`) glows steadily. If it dims or `F1` warms up, turn `SW1` **OFF** immediately and inspect for a `VCC`/`GND` short.

---

## 3. Bill of Materials & Required Tools

- **Compute & HAT:** Raspberry Pi 4 Model B (with Raspberry Pi OS Bookworm/Bullseye 64-bit) + Hanback `IoT Smart Server Plus` HAT + `5V / 3A` power supply.
- **Sensors (4):** Sharp `GP2Y1010` Optical Dust Sensor, `DHT11` (`J21`), `PIR` Motion Sensor (`J6`), Push Button (`SWITCH`).
- **Actuators (4):** DC Motor Fan (`MOTOR`), 5V Relay (`SRD-05VDC-SL-C`), Buzzer (`BUZZER`), RGB LED (`LD1`).
- **Server / Broker Host:** Laptop or mini-PC running Docker Engine (Compose v2) for Mosquitto TLS (`:8883`) + FastAPI Backend + SQLite + 3-Tab Dashboard (`:8080`).
- **Bench Tools:** Digital multimeter (voltage/polarity check), USB inline power meter (for real current/power evaluation in mA/W), and female-to-female Dupont jumper wires.

---

## 4. Step-by-Step Real-World Deployment Procedure

### Step 1 — Provision the Backend & Encrypted MQTT Broker (Server / Laptop)

On the host machine running Docker on the same Wi-Fi/LAN (or mobile hotspot) as the Raspberry Pi:

```bash
git clone https://github.com/AIU-SOFTWAVE/aeropulse.git
cd aeropulse

# 1. Generate local .env, self-signed CA + server TLS certs, and Mosquitto passwd
python3 scripts/setup.py

# 2. Start Mosquitto TLS (:8883) and FastAPI Backend + Dashboard (:8080)
#    Note: omit `pi-node` when running the physical Raspberry Pi!
docker compose -f compose.yaml up -d --build mosquitto backend

# 3. Record this host's LAN IP address (e.g., 192.168.1.50)
hostname -I
```

Verify the backend is healthy at `http://<HOST_LAN_IP>:8080/api/health` and the dashboard opens at `http://<HOST_LAN_IP>:8080`.

### Step 2 — Prepare Raspberry Pi OS & Enable Hardware Buses

SSH into the Raspberry Pi over the same Wi-Fi/LAN:

```bash
# Enable SPI (for MCP3208 ADC) and I2C (for ADS7828 / future CO2 sensor)
sudo raspi-config
# Navigate to: Interface Options -> SPI -> Enable
# Navigate to: Interface Options -> I2C -> Enable
sudo reboot
```

After reboot, confirm bus device nodes exist:

```bash
ls -l /dev/spidev* /dev/i2c-*
```

### Step 3 — Install AeroPulse Edge Firmware on the Raspberry Pi

```bash
git clone https://github.com/AIU-SOFTWAVE/aeropulse.git
cd aeropulse

python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r pi_node/requirements.txt -r pi_node/requirements-rpi.txt
```

Copy the CA certificate (`certs/ca.crt`) from the server host to the Raspberry Pi so MQTT over TLS validates the broker's certificate:

```bash
# Run on the server host:
scp certs/ca.crt pi@<PI_IP>:~/aeropulse/certs/ca.crt
```

Create `.env` on the Raspberry Pi (copied from `.env.example`) and set:

```dotenv
HARDWARE_MODE=rpi
DEVICE_ID=pi-01
MQTT_HOST=<HOST_LAN_IP>
MQTT_PORT=8883
MQTT_CA_CERT=/home/pi/aeropulse/certs/ca.crt
MQTT_PI_USER=pi_node
MQTT_PI_PASS=<exact password from server .env>

RPI_ADC_BUS=auto
DUST_V0=0.6
RELAY_ACTIVE_HIGH=true
DUST_LED_ACTIVE_HIGH=true
```

### Step 4 — Wire Hardware Incrementally (1 Module at a Time)

Follow the full pin-by-pin wiring table and bring-up order in [`docs/WIRING_GUIDE.md`](./WIRING_GUIDE.md#6-stage-m4-beginner-friendly-1-module-at-a-time-bring-up-checklist):

1. **Mount bare HAT** (`SW1` OFF → mount → `SW1` ON) and verify `LED2` (`PWR`) and ADC bus detection (`MCP3208` on SPI or `ADS7828` on I2C).
2. **Wire `DHT11` (`D04`)** → verify room temperature (°C) and humidity (%RH).
3. **Wire `PIR` (`D27`)** → confirm `<= 3.3V` signal with multimeter first, then verify motion transitions `occupied: false → true`.
4. **Wire Push Button (`D22`)** → confirm clean pull-up press detection.
5. **Wire Sharp `GP2Y1010` (`A0` + `D17`)** → run in clean lab air, measure resting `dust_v` (`~0.5–0.7 V`), and update `DUST_V0` in `.env` so clean air reads `~0–15 µg/m³`.
6. **Wire `RGB LED` (`D05/D06/D13`)**, **`BUZZER` (`D12`)**, **5V Relay (`D24`)** (confirm `RELAY_ACTIVE_HIGH`), and **DC Motor Fan (`D18` PWM + `D23` DIR)**.

### Step 5 — Launch Live Edge Firmware & Verify End-to-End Closed Loop

```bash
cd ~/aeropulse
source .venv/bin/activate
set -a && source .env && set +a
python3 -m pi_node.main
```

Confirm all four real-world behaviors:
- **Live Telemetry:** `http://<HOST_LAN_IP>:8080` shows `hw_mode: "rpi"`, online badge green, and live calibrated `pm25`, `temp_c`, `humidity`, and `occupied` updates every `2.0 s`.
- **Closed-Loop Actuation:** Introduce safe test particulates (e.g., extinguished match/incense smoke near the Sharp `GP2Y1010` aperture) → verify AQI escalates `GOOD → MODERATE → POOR`, RGB LED changes `green → yellow → red`, Fan ramps `0% → 60% → 100%`, Relay engages, and Buzzer pulses when occupied.
- **Local `D22` Override:** Press the physical `D22` push button → RGB LED turns `blue`, Fan locks to `100%`, Relay turns ON, and pressing again returns to `auto`.
- **Offline Failsafe:** Unplug Ethernet / drop Wi-Fi for `> 15 s` → verify the broker publishes the LWT offline status to the dashboard while the Pi autonomously continues local AQI ventilation control (`mode: "failsafe"`).

### Step 6 — Productionize with `systemd` Auto-Start on Boot

Create `/etc/systemd/system/aeropulse-pi.service` on the Raspberry Pi so the firmware starts automatically on power-up and restarts on any fault:

```ini
[Unit]
Description=AeroPulse Edge Air Quality & Ventilation Node
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=pi
WorkingDirectory=/home/pi/aeropulse
EnvironmentFile=/home/pi/aeropulse/.env
ExecStart=/home/pi/aeropulse/.venv/bin/python -m pi_node.main
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Enable and monitor the service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now aeropulse-pi.service
sudo systemctl status aeropulse-pi.service
journalctl -u aeropulse-pi.service -f
```

---

## 5. Real-World Verification & Evaluation Checklist

Before deploying AeroPulse unattended in a lab, complete these final checks:

- [ ] **TLS & ACL Security Audit:** Verify anonymous MQTT connections and plaintext port `1883` are rejected, and `pi_node` cannot publish to `/cmd`.
- [ ] **Real Energy Profiling (R10):** Measure live current draw (`mA`) and power (`W`) with a USB power meter across all 4 operating states (`GOOD` idle, `MODERATE` Eco 35%, `MODERATE` Occupied 60%, `POOR` 100% + Relay + Buzzer) and compare against `sim_adapter.py` estimates.
- [ ] **Closed-Loop Latency Check:** Inspect `/ack` `latency_ms` in the dashboard MQTT console and confirm command-to-actuation latency stays well under `500 ms` on local Wi-Fi.
- [ ] **Sensor Fault Resilience:** Temporarily unplug `DHT11` (`D04`) and confirm `pi_node` reports `fault` cleanly without crashing or dropping ventilation safety.
- [ ] **CSV Data Export:** Download historical telemetry via `GET /api/export/csv` for lab compliance logs and evaluation graphs.
