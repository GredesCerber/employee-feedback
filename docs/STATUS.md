# Status

Updated: 2026-12-19, Claude

## Goal
The hackathon is over. The repository is kept as a portfolio piece: it must look finished and run locally with one command. There is no hosting, and none is planned.

## In progress
- Portfolio README (English `README.md` + Russian `README.ru.md`), fresh screenshots in `docs/screenshots/`, this file, closing obsolete issues. Branch `docs/portfolio-readme`; the PR waits for the owner's approval before merging.

## Done recently
- 2026-12-19 Checked both ways to run from a fresh clone: `npm run demo` (Node 22.24) and `docker compose up --build` (Docker 29); `/api/health` returns 200. Protocol: `infra/readme-validation.md`.
- 2026-12-19 The screenshot script `infra/screenshots/capture.mjs` now passes the sign-in screen and writes to `docs/screenshots/`.
- 2026-12 AI layer (Gemini → Groq/xAI → Anthropic → rules), sign-in with login and password, action log, departments (PRs up to #438).

## Decisions
- 2026-12-19 - The Render demo stays suspended; README promises only a local run. `infra/render.yaml`, `infra/hosted.Dockerfile` and `infra/deploy/` stay as an optional self-hosting guide - they work and are covered by acceptance tests.
- 2026-12-19 - `README.md` is English, `README.ru.md` is Russian. Acceptance test `299-readme-jury` checks the Russian file section by section and the English file for links, run commands and demo logins.
- 2026-12-19 - Hackathon-only issues (submission, defence, Render stand) are closed as obsolete.

## Next steps
1. Merge the portfolio PR after the owner's "да".
2. Optionally add a LICENSE (a team project: agree with the other members first).
3. Pick from the open issues below if the project gets more work.

## Open questions
- License: none yet. The code was written by four people; adding one needs their agreement.

## Open issues worth doing (others are ideas or epics)
- #412 Check Postgres storage on a real database (the tests use a fake pool).
- #413 Server-side escalation of overdue requests and its notifications.
- #290 Real file attachments (now a metadata-only stub).
- #287 What the administrator should see and be able to do (statistics, people, roles).
- #385 AI layer: confirm every hint (#366, #367, #370-#374) uses the provider chain.
- #352 Mobile check at 320/360/414 px.
- #320 "My requests": status filter, search and sorting.
- #343 Docker acceptance test #58 and env docs #105 (Docker run itself verified on 2026-12-19).
- #414, #416 small spec/contract alignments.
- `после-хакатона` ideas: #378 real notification delivery, #379 Bitrix24 tasks, #380 1C context, #381 customer feedback.

## Gotchas
- CI installs the private package `@gredescerber/hackathon-harness` from GitHub Packages (`vars.HK_HARNESS`). The `check` job is the real CI. The required `hk-guard` status needs a review by another agent (`hk pr review`); PRs without it show `hk-guard` red, and the owner merges them as admin.
- The `hk` workflow has a 15-minute cron (`sweep`) for task leases. The repository is public, so it costs no minutes, but it is noise now that the hackathon is over.
- `npm run demo` keeps data in memory; restart or "Reset demo" returns the 20 seed requests.
- AGENTS.md describes the hackathon process (hk task / claim / commit). It still applies to agents that pick up issues through `hk`.
