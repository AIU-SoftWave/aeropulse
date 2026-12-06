# Simulation, E2E Verification & Energy Tools (`R1`–`R10`)

This folder holds our end-to-end tests, virtual Raspberry Pi circuit files, and `R10` power calculator.

## Files in This Folder
- **`e2e_verify.py`**: Starts `edge-rpi/main.py --simulate` against the running MQTTS broker and Node backend, checks `/api/health`, confirms a `dust > 500` spike triggers `fan == 'ON'`, and verifies `POST /api/control` (`ON` -> `OFF` -> `AUTO`).
- **`energy_calculator.py`**: `R10` battery/power estimator using real active/idle mA readings (`--active-ma`, `--idle-ma`, `--duty`, `--voltage`, `--battery-mah`).
- **`piforge_circuit.py` & `piforge_project.json`**: Standalone RPi circuit code (`GPIO 4` DHT, `SPI0` MCP3008 dust ADC, `GPIO 24` Relay/Fan, `GPIO 12` Buzzer, `GPIO 5/6` RGB LED, `0x27` I2C LCD) verified and exported on `https://pyrasp.com/sandbox`.
- **`getpiforge_circuit.py`, `getpiforge-build-guide.md` & `getpiforge-live.png`**: Live Free-tier PiForge (`getpiforge.com`) simulation saved under `AIU Lab Air Quality IoT` (`Push Button` `GPIO 22`, `Blue LED` Relay/Fan `GPIO 24`, `Red LED` `GPIO 5`, `Green LED` `GPIO 6`, `Piezo Buzzer` `GPIO 12`, `5/5 ready`, `10` wires).

## Verified Screenshots
- `simulation/getpiforge-live.png` — Live `getpiforge.com` RPi 4 simulation showing glowing Red + Blue alert LEDs and closed-loop Console telemetry (`dust=639.5 ug/m3`, `alert=True`).
- `simulation/piforge-simulation.png` — Live PyRasp virtual Raspberry Pi circuit running `piforge_circuit.py` with I2C LCD (`Dust:324.6ug/m3`), green status LED, and animated wire current.
- `docs/screenshots/dashboard-normal.png` — Live dashboard showing normal green banner and full Chart.js closed-loop recovery curve.
- `docs/screenshots/dashboard-alert-closed-loop.png` — Red alert banner (`dust=660`), Fan/Relay `ON`, Buzzer `ON`, RGB LED `RED`.
- `docs/screenshots/dashboard-manual-control.png` — `MANUAL OVERRIDE (OFF)` badge after clicking `Force Fan OFF`.

## Quick Run
```bash
python3 simulation/e2e_verify.py
python3 simulation/energy_calculator.py --active-ma 680 --idle-ma 420 --duty 0.25
```
