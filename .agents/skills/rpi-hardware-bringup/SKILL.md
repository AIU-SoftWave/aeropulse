---
name: rpi-hardware-bringup
description: Safe step-by-step bring-up runbook for transitioning AeroPulse from simulation (HARDWARE_MODE=sim) to the physical Raspberry Pi + Hanback IoT Smart Server Plus HAT (HARDWARE_MODE=rpi), verifying TLS security, and recording real energy measurements (M4-M6).
---

# AeroPulse Raspberry Pi Hardware Bring-Up Skill (Stages M4–M6)

Use this skill when connecting real sensors and actuators to the **Hanback `IoT Smart Server Plus` HAT** on a physical Raspberry Pi.

## Step 1 — Detect Physical Bus & ADC Chip (Issue #13)
1. Enable `SPI` and `I2C` via `sudo raspi-config` → Interface Options.
2. Run the diagnostic script before wiring any sensor:
   ```bash
   python3 scripts/check_rpi_hardware.py
   ```
3. Record whether the HAT's 8-channel ADC (`A0–A7`) responds on SPI (`/dev/spidev0.0`, `MCP3208`) or I2C (`0x48`, `ADS7828`) and set `RPI_ADC_BUS` in `.env`.

## Step 2 — Power-Off Incremental Wiring (Issues #14 & #15)
1. Switch `SW1` on the `IoT Smart Server Plus` HAT to **OFF** and unplug power.
2. Wire **one module at a time** strictly following `docs/WIRING_GUIDE.md` (`A0/D17`, `D04`, `D27`, `D22`, `D18/D23`, `D24`, `D12`, `D05/D06/D13`).
3. Verify polarity (`VCC`/`GND`) before switching `SW1` ON, then run `python3 scripts/check_rpi_hardware.py --test <module>`.

## Step 3 — Connect Over Wi-Fi Hotspot & Switch to `HARDWARE_MODE=rpi` (Issue #16)
1. Copy `certs/ca.crt` from the laptop backend to the Raspberry Pi (`~/aeropulse/certs/ca.crt`).
2. Update `.env` on the Pi:
   - `HARDWARE_MODE=rpi`
   - `MQTT_HOST=<laptop-hotspot-ip>`
3. Install Pi dependencies (`pip install -r pi_node/requirements-rpi.txt`) and launch `python3 -m pi_node.main`.

## Step 4 — Security Audit, Energy Measurement & `systemd` Deployment (Issues #18, #19, #21)
- Run `python3 scripts/verify_tls_security.py` to capture R9 evidence.
- Measure real active (Fan 100% + Relay + Wi-Fi TX) vs idle/eco current (mA) using a USB inline power meter for R10.
- Install auto-start service on the Pi: `sudo bash scripts/install_pi_service.sh`.
