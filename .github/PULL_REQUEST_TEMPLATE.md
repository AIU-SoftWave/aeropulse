## Summary

<!-- Describe what this PR changes, which Milestone it advances, and why. -->

Closes #<issue-number>

## CSE 464 Requirement Coverage

<!-- Mark any requirements touched by this PR (R1-R10). -->
- [ ] R1 Sensing / R2 Actuation / R3 Firmware
- [ ] R4 Wireless / R5 MQTT Protocol / R6 Backend Storage
- [ ] R7 Dashboard / R8 Closed-Loop Rules / R9 TLS Security / R10 Energy

## Verification & Evidence

<!-- List commands run, tests executed, or redacted screenshots/logs. -->
- [ ] Local hygiene checks passed (`check_hygiene.sh`: Gitleaks, ShellCheck, Hadolint, `compose.yaml`)
- [ ] Automated unit tests passed (`python3 -m pytest tests/ -v`)
- [ ] Simulation / physical hardware verification completed

## Security & Privacy Self-Check

- [ ] No secrets, API keys, `.pem`/`.key` files, or real `.env` files committed
- [ ] No personal PII, personal emails, or course handout PDFs exposed
- [ ] Any AI-assisted changes were reviewed and understood by the author
