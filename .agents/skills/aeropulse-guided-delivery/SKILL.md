---
name: aeropulse-guided-delivery
description: Step-by-step workflow for picking up an AeroPulse GitHub issue, verifying native blocked_by dependencies, implementing on a feature branch, running hygiene & tests, and opening a clean PR.
---

# AeroPulse Guided Issue Delivery Skill

Use this skill whenever a teammate or agent picks up an issue from **`AIU-SOFTWAVE/aeropulse`** (`AeroPulse — IoT Delivery Board`).

## Step 1 — Inspect the Issue & Native `blocked_by` Dependencies
```bash
gh issue view <issue-num> --repo AIU-SOFTWAVE/aeropulse
~/.gemini/config/skills/github-workflow-hygiene/scripts/link_issue_dependency.sh \
  --repo AIU-SOFTWAVE/aeropulse --list <issue-num>
```
Confirm all blocking issues are closed (or base your branch on the open prerequisite PR branch if stacking).

## Step 2 — Create an Issue-First Branch
```bash
git checkout main && git pull origin main
git checkout -b <type>/<issue-num>-<short-slug>
```

## Step 3 — Implement Following `AGENTS.md` & `.agents/rules/`
- Respect the frozen MQTT topics, REST/WebSocket schemas, and `IoT Smart Server Plus` pin map in `AGENTS.md`.
- Keep PRs focused and verify every acceptance criterion checkbox in the issue body.

## Step 4 — Verify Locally Before Pushing
```bash
python3 -m pytest tests/ -v
~/.gemini/config/skills/github-workflow-hygiene/scripts/check_hygiene.sh \
  --dir . --forbid-glob "CSE464_*.pdf"
```

## Step 5 — Commit & Open Pull Request
```bash
git add <files>
git commit -m "<type>(<scope>): <imperative summary>"
git push -u origin <branch-name>
gh pr create --fill --body "Closes #<issue-num>"
```
Request review from the relevant `CODEOWNERS` teammate (`@AbooSalh`, `@Mostafa-abozead`, `@yomnaElmenawy`, `@Slim-Hady`, `@mostafaelbhary`).
