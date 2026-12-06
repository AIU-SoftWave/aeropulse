---
trigger: always_on
description: Enforces github-workflow-hygiene standards (no main pushes, Conventional Commits, zero secrets/handouts, compose.yaml naming, pre-push hygiene checks).
---

# AeroPulse Git Hygiene, Privacy & Security Rules

1. **Never Push Directly to `main`:** All changes after Day-0 bootstrap must be developed on `<type>/<issue-id>-<short-slug>` branches and merged via Pull Request with `Closes #<id>`, 1 approving review, and green `Hygiene & Secret Scan` CI.
2. **Conventional Commits Only:** Use `<type>(<scope>): <imperative summary>` (`feat`, `fix`, `docs`, `infra`, `test`, `ci`, `refactor`, `chore`), lowercase, `<= 72` chars, no trailing period.
3. **Zero Secrets & Zero Course Handouts:** Never commit `.env` (only `.env.example`), `*.key`, `*.pem`, `*.crt`, `certs/`, `mosquitto/config/passwd`, `CSE464_*.pdf`, or `Avilable Components/`. Never place personal email addresses in public files — use GitHub `@handles` only.
4. **Tooling Compatibility:**
   - Name the Docker Compose file `compose.yaml` so `.github/workflows/ci-hygiene.yml` automatically validates it.
   - Ensure every `*.sh` file passes `shellcheck` and every `Dockerfile*` passes `hadolint` (non-root user, `--no-cache-dir`, explicit base tag).
5. **Pre-Push Verification:** Always run `~/.gemini/config/skills/github-workflow-hygiene/scripts/check_hygiene.sh --dir . --forbid-glob "CSE464_*.pdf"` before committing or pushing.
