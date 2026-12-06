# Security Policy — AeroPulse

## Supported Architecture Security Controls

AeroPulse enforces defense-in-depth across its IoT stack:
- **Encrypted Transport (TLS 1.2/1.3):** All MQTT communication uses Eclipse Mosquitto over TLS on port `8883` with CA-signed certificates generated locally via `scripts/setup.py`.
- **Authentication & Least-Privilege ACLs:** Anonymous MQTT access is disabled (`allow_anonymous false`). Separate per-service credentials (`pi_node`, `backend_service`) are generated with strong random passwords and restricted to exact topic patterns via `mosquitto/config/acl.conf`.
- **Zero Secrets in Git:** `.env`, `*.key`, `*.pem`, `certs/`, and `mosquitto/config/passwd` are excluded by `.gitignore` and scanned automatically by **Gitleaks** on every push and Pull Request.

## Reporting a Vulnerability or Accidental Secret Leak

1. If a credential or private key is ever exposed, **rotate it immediately** by re-running `python3 scripts/setup.py --rotate`.
2. Open a private security advisory on `AIU-SOFTWAVE/aeropulse` or notify `@AbooSalh` / `@AIU-SOFTWAVE/aeropulse-core` via GitHub.
