---
trigger: always_on
description: Enforces AeroPulse IoT Smart Server Plus HAT pin safety, HAL parity, calibration units, and offline failsafe rules.
---

# AeroPulse IoT Hardware Safety & Firmware Rules

1. **Conflict-Free Pin Map Only:** Always use the verified `IoT Smart Server Plus` pin assignments from `AGENTS.md` (`A0/D17`, `D04`, `D27`, `D22`, `D18/D23`, `D24`, `D12`, `D05/D06/D13`). Never allocate reserved SPI (`D07–D11`), I2C (`D02–D03`), UART (`D14–D15`), or EEPROM (`D00–D01`) pins to general GPIO sensors/actuators.
2. **Strict HAL Parity (`SimAdapter` ↔ `RPiAdapter`):** Every sensor read and actuator write must go through `pi_node/hal/base.py` (`BaseHardwareAdapter`). Firmware business logic in `pi_node/main.py` must never branch on `HARDWARE_MODE` directly.
3. **Physical Unit Calibration (CSE 464 R1):** Never publish raw uncalibrated ADC integers as primary telemetry. Always convert Sharp GP2Y1010 voltage (`dust_v`) into calibrated `pm25` ($\mu\text{g/m}^3$), DHT11 into `temp_c` (°C) and `humidity` (%RH), and clamp out-of-range spikes cleanly.
4. **Offline Local Failsafe:** If the MQTT broker disconnects for more than 15 seconds, the Pi node must run local safety thresholds so high PM2.5/humidity still turns on ventilation automatically.
5. **Safe 3.3V vs 5V Logic Warnings:** Any wiring guide or bring-up script must explicitly remind teammates that Raspberry Pi GPIO signal pins are **3.3V logic** (do not feed 5V signals directly into GPIO inputs without HAT conditioning/dividers).
