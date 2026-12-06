# Contributing to AeroPulse (`AIU-SOFTWAVE/aeropulse`)

Welcome to the **AeroPulse** guided engineering workflow! Every teammate contributes through tracked Issues and Pull Requests so our Git history stays clean, auditable, and demo-ready.

## 1. Issue-First Branch Workflow

1. Pick an unblocked issue from the **`AeroPulse — IoT Delivery Board`** (verify its native `blocked_by` dependencies are closed).
2. Pull the latest `main` and create a feature branch using `<type>/<issue-id>-<short-slug>`:
   ```bash
   git checkout main
   git pull origin main
   git checkout -b feat/10-visual-kit-simulator
   ```
   Valid `<type>` values: `feat`, `fix`, `docs`, `infra`, `test`, `ci`, `refactor`, `chore`.

## 2. Conventional Commits

Write concise, imperative commit messages (`<= 72` chars, lowercase, no trailing period):
- `docs(architecture): add 4-layer stack and AQI hysteresis state machine`
- `infra(mosquitto): enforce TLS 1.3 and per-client topic ACLs`
- `feat(firmware): implement Sharp GP2Y1010 dust calibration in HAL`
- `test(rules): verify hysteresis bands and PIR eco mode`

## 3. Pre-Push Hygiene Checklist

Before opening a Pull Request, run the local hygiene and test checks:
```bash
# Hygiene & secret scan (Gitleaks, .env guard, ShellCheck, Hadolint, compose.yaml)
~/.gemini/config/skills/github-workflow-hygiene/scripts/check_hygiene.sh \
  --dir . --forbid-glob "CSE464_*.pdf"

# Unit tests (once M2 lands)
python3 -m pytest tests/ -v
```

## 4. Pull Request Rules

- Never push directly to `main` (protected by Repository Ruleset).
- Fill in `.github/PULL_REQUEST_TEMPLATE.md` and link `Closes #<issue-number>`.
- Wait for **`Hygiene & Secret Scan`** CI green check and at least **1 teammate approval**.
- Head branches delete automatically after merge.
