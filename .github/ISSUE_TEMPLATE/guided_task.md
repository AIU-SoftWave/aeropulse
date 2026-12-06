---
name: Guided Project Task
about: Create a step-by-step guided engineering issue for AeroPulse
title: "[M#] <Imperative task summary>"
labels: ["type:feature", "priority:P1-core"]
assignees: ""
---

## 1. Mission & Course Requirement Mapping
- **Milestone:** M#
- **CSE 464 Requirement(s):** R#
- **Why this matters:**

## 2. Beginner Concept Guide
> Plain-English explanation of the concept behind this task.

## 3. Prerequisites & Native Blockers
- Blocked by: *(link using `link_issue_dependency.sh`)*

## 4. Step-by-Step Implementation Guide
1. Branch off `main`: `git checkout -b <type>/<issue-id>-<short-slug>`
2. Files to create/edit:
3. Exact commands / implementation steps:

## 5. Verification & Acceptance Criteria
- [ ] Implementation matches AeroPulse MQTT/REST contract and HAT pin map
- [ ] Automated tests pass (`python3 -m pytest tests/ -v`)
- [ ] Local hygiene check passes (`check_hygiene.sh --dir . --forbid-glob "CSE464_*.pdf"`)

## 6. PR Handoff
- Conventional Commit format: `<type>(<scope>): <summary>`
- Include `Closes #<issue-number>` in the Pull Request description.
