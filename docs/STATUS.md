# Status

Updated: 2026-12-22, Claude (server-side escalation, open web issues, README demo)

## Goal
The hackathon is over. The repository is kept as a portfolio piece: it must look finished and run locally with one command. There is no hosting, and none is planned.

## In progress
- Nothing.

## Done recently
- 2026-12-22 Dependabot alerts (#457): the 11 open alerts (`cross-spawn`, `minimatch`, `glob`) are closed by lockfile updates in `web/` and `api/`; `package.json` files unchanged. Automatic Dependabot PRs stay off.
- 2026-12-22 README demo: `docs/demo/demo-en.gif` and `demo-ru.gif`, recorded by `infra/screenshots/record-demo.mjs`; queue and dashboard screenshots retaken.
- 2026-12-22 Open web issues (PR #455, closes #314, #352, #363, #368): category cards with examples, mobile check at 320/360/414 px, merge hint in the queue, a status change of a common problem reaches all linked requests (one write; a member is never moved back).
- 2026-12-22 Server-side escalation (PR #456, closes #364, #412, #413, #416): levels derived from the due date and history, shown in the queue, card, dashboard and notifications; PostgreSQL storage checked against a real server.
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
- 2026-12-22 - Escalation is derived on read and never stored. Inactivity (`ESCALATION_INACTIVITY_H`, default 120) counts only before the deadline; after it the overdue ladder 1 / 48 / 120 h rules.
- 2026-12-21 - Server texts (errors, audit log, notifications) stay Russian in the API and are translated on the client by exact match; tests check that every plain API error and audit label has en/kk keys. API error codes would be cleaner but change the contract. Kazakh stays as the third language.
- 2026-12-21 - The English seed is a parallel file `api/data/seed.en.json` (same order and numbers); ids are still derived from the Russian rows. `--seed-lang en` runs without `PERSIST_FILE` and `DATABASE_URL` so languages never mix in stored data.
- 2026-12-19 - The Render demo stays suspended; README promises only a local run. `infra/render.yaml`, `infra/hosted.Dockerfile` and `infra/deploy/` stay as an optional self-hosting guide - they work and are covered by acceptance tests.
- 2026-12-19 - `README.md` is English, `README.ru.md` is Russian. Acceptance test `299-readme-jury` checks the Russian file section by section and the English file for links, run commands and demo logins.
- 2026-12-20 - Replace the hackathon harness `hk` with agent-crew in solo mode - one owner now; a second-agent review is no longer required.
- 2026-12-19 - Hackathon-only issues (submission, defence, Render stand) are closed as obsolete.

## Next steps
1. Optionally add a LICENSE (a team project: agree with the other members first).
2. Small known UI issue: on the dashboard "По категориям" chart the long label "Информационная прозрачность" is clipped on the left.

## Open questions
- License: none yet. The code was written by four people; adding one needs their agreement.

## Open issues worth doing (others are ideas or epics)
- #312 UX research of the request system (eOtinish): waiting for review.
- #442 is the bot's team status digest, not a task.

## Gotchas
- Re-record the README demo: `node infra/screenshots/record-demo.mjs` (`--lang en|ru`, `--keep-frames`). It starts its own demo on free ports; it needs `api`/`web` dependencies, Playwright from `tests/e2e` and ffmpeg in PATH. Look at the frames of the final GIFs before committing.
- The real PostgreSQL test (`api/test/pg-persistence-real.test.mjs`) is skipped unless `TEST_DATABASE_URL` is set; it passed on PostgreSQL 17.12 started from the npm package `embedded-postgres` outside the repository.
- Anything that changes several complaints at once (a common problem) must save them with `store.saveMany()`: one file write, one database transaction.
- `crew pr open` refuses on this Windows machine because the full local `crew check` fails only in the two `187-production-build` tests; PRs are opened with `gh pr create` and CI (Linux) runs the full check. Run full checks one at a time: parallel Vitest runs time out at 5s.
- One API test failed once on CI after the PR #440 merge and passed on rerun (375/375 locally); a flaky test somewhere in `api/test`, not identified yet. `api-test` also failed on CI on PRs #456 and #458; `crew check` keeps only the tail of the output, so the CI log does not name the test.
- Local Playwright e2e (`npm run test:e2e`, not run in CI) is 36/36 since PR #455. The specs pin `locale: 'ru-RU'` and use Russian texts; English is checked by unit tests (`web/tests/i18n-*`).
- Two acceptance tests `187-production-build` fail on Windows only (npm ENOENT in a temp folder); they pass on Linux CI.
- The project runs on agent-crew 0.25 in solo mode (`crew.config.json`: `solo: true`, `review.approvals: 0`); the hackathon harness `hk` was removed on 2026-12-20. CI: workflow `crew` (job `check`) and `crew-guard`; both are required on `main`. CI installs crew from public npm, pinned by the repo variable `CREW_HARNESS`.
- `crew-guard` fails any PR that changes `.github/`, `AGENTS.md`, `CLAUDE.md`, `agents/` or `crew.config.json`; such PRs are merged by the owner as admin.
- The `crew` workflow has a 15-minute cron that returns expired task leases. The repository is public, so it costs no minutes.
- `crew adapters build` regenerates the local agent configs (`.claude/`, `.codex/`, `.agents/`, `.mcp.json`); most of them are local to the machine and not committed.
- Web unit tests pin the browser language to Russian in `web/tests/setup.ts` (jsdom reports en-US); tests of detection override it.
- Screenshots: English with `npm run demo -- --seed-lang en` + `capture.mjs --lang en`, Russian with `--seed-reset` + `--lang ru` (see `infra/readme-validation.md`).
- `npm run demo` keeps data in memory; restart or "Reset demo" returns the 20 seed requests.
- AGENTS.md describes the crew process (crew task next / claim / check / commit / pr open). Agents that pick up issues follow it.
