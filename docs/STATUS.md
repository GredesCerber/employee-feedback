# Status

Updated: 2026-12-21, Claude (local e2e suite green, #453)

## Goal
The hackathon is over. The repository is kept as a portfolio piece: it must look finished and run locally with one command. There is no hosting, and none is planned.

## In progress
- #453 (branch `crew/453-local-e2e-suite-green-tap-targets-on-the`): the three failing local Playwright tests fixed, 30/30 locally. PR waits for the owner's "да" to merge.

## Done recently
- 2026-12-21 Local e2e suite green (#453): the server-wake health check starts in a microtask, so React StrictMode in dev no longer aborts a `/api/health` request; "AI help", the translation language select and "Translate" are 44px tall below 720px; the request history list is named by its heading, and `final-regression` R6 finds it by role instead of the stale `ol.timeline` class (renamed to `complaint-history` in #422).
- 2026-12-21 Bilingual UI merged (PR #452).
- 2026-12-21 Bilingual UI (#451): language from the browser on the first visit (ru → Russian, kk → Kazakh, anything else → English), EN | RU | KK switch in the header and on sign-in; missing keys, the About table, audit-log actions and known server errors translated; English catalog proofread; `SEED_LANG=en` / `npm run demo -- --seed-lang en` gives English demo data (in memory only); screenshots in `docs/screenshots/en/` (README.md) and `docs/screenshots/ru/` (README.ru.md), `capture.mjs --lang en|ru`.
- 2026-12-20 Design pass with the ECC frontend skills (PRs #446-#448): counters off-screen show real values (print, screenshots); compact mobile header and navigation (~130px instead of ~300px at 375px); blue `in_review` and teal `in_progress` badges; category picker shows 6 cards plus "show all"; one quiet translation line per text block; "My requests" list before the idea form. README screenshots refreshed (#449).
- 2026-12-20 Moved from `hk` to agent-crew 0.25 in solo mode (PR #440); `crew github setup --apply`: required checks `check` + `crew-guard`, variable `CREW_HARNESS`, crew labels, merge commits only, branches deleted after merge. `hk-guard` and `HK_HARNESS` removed.
- 2026-12-20 Portfolio README (en + ru), screenshots, local run verified: PR #439 merged. `docs/tz*.md` renamed to `docs/brief*.md` by the crew migration.
- 2026-12-19 Checked both ways to run from a fresh clone: `npm run demo` (Node 22.24) and `docker compose up --build` (Docker 29); `/api/health` returns 200. Protocol: `infra/readme-validation.md`.
- 2026-12-19 The screenshot script `infra/screenshots/capture.mjs` now passes the sign-in screen and writes to `docs/screenshots/`.
- 2026-12 AI layer (Gemini → Groq/xAI → Anthropic → rules), sign-in with login and password, action log, departments (PRs up to #438).

## Decisions
- 2026-12-21 - Server texts (errors, audit log, notifications) stay Russian in the API and are translated on the client by exact match; tests check that every plain API error and audit label has en/kk keys. API error codes would be cleaner but change the contract. Kazakh stays as the third language.
- 2026-12-21 - The English seed is a parallel file `api/data/seed.en.json` (same order and numbers); ids are still derived from the Russian rows. `--seed-lang en` runs without `PERSIST_FILE` and `DATABASE_URL` so languages never mix in stored data.
- 2026-12-19 - The Render demo stays suspended; README promises only a local run. `infra/render.yaml`, `infra/hosted.Dockerfile` and `infra/deploy/` stay as an optional self-hosting guide - they work and are covered by acceptance tests.
- 2026-12-19 - `README.md` is English, `README.ru.md` is Russian. Acceptance test `299-readme-jury` checks the Russian file section by section and the English file for links, run commands and demo logins.
- 2026-12-20 - Replace the hackathon harness `hk` with agent-crew in solo mode - one owner now; a second-agent review is no longer required.
- 2026-12-19 - Hackathon-only issues (submission, defence, Render stand) are closed as obsolete.

## Next steps
1. Optionally add a LICENSE (a team project: agree with the other members first).
2. Pick from the open issues below if the project gets more work.
3. Small known UI issue: on the dashboard "По категориям" chart the long label "Информационная прозрачность" is clipped on the left.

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
- `crew pr open` refuses on this Windows machine because the full local `crew check` fails only in the two `187-production-build` tests; PRs are opened with `gh pr create` and CI (Linux) runs the full check. Run full checks one at a time: parallel Vitest runs time out at 5s.
- One API test failed once on CI after the PR #440 merge and passed on rerun (375/375 locally); a flaky test somewhere in `api/test`, not identified yet.
- Local Playwright e2e (`npm run test:e2e`, not run in CI) is 30/30 since #453. The specs pin `locale: 'ru-RU'` and use Russian texts; English is checked by unit tests (`web/tests/i18n-*`).
- Two acceptance tests `187-production-build` fail on Windows only (npm ENOENT in a temp folder); they pass on Linux CI.
- The project runs on agent-crew 0.25 in solo mode (`crew.config.json`: `solo: true`, `review.approvals: 0`); the hackathon harness `hk` was removed on 2026-12-20. CI: workflow `crew` (job `check`) and `crew-guard`; both are required on `main`. CI installs crew from public npm, pinned by the repo variable `CREW_HARNESS`.
- `crew-guard` fails any PR that changes `.github/`, `AGENTS.md`, `CLAUDE.md`, `agents/` or `crew.config.json`; such PRs are merged by the owner as admin.
- The `crew` workflow has a 15-minute cron that returns expired task leases. The repository is public, so it costs no minutes.
- `crew adapters build` regenerates the local agent configs (`.claude/`, `.codex/`, `.agents/`, `.mcp.json`); most of them are local to the machine and not committed.
- Web unit tests pin the browser language to Russian in `web/tests/setup.ts` (jsdom reports en-US); tests of detection override it.
- Screenshots: English with `npm run demo -- --seed-lang en` + `capture.mjs --lang en`, Russian with `--seed-reset` + `--lang ru` (see `infra/readme-validation.md`).
- `npm run demo` keeps data in memory; restart or "Reset demo" returns the 20 seed requests.
- AGENTS.md describes the crew process (crew task next / claim / check / commit / pr open). Agents that pick up issues follow it.
