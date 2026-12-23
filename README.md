<p align="right"><b>English</b> | <a href="README.ru.md">Русский</a></p>

# Employee Feedback for Modus Trade

[![CI](https://github.com/GredesCerber/employee-feedback/actions/workflows/ci.yml/badge.svg)](https://github.com/GredesCerber/employee-feedback/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/node-22.12%2B-339933)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)

A web system where employees report a problem or suggest an improvement, and the company answers through a clear, trackable process. Built as a hackathon MVP for the brief of the Modus Trade group of companies (Kazakhstan). The interface is bilingual: English and Russian (plus Kazakh), switched with one click in the header.

**Run it locally with one command:** `npm run demo` (only Node.js 22.12+ is needed) or `docker compose up --build`. See [Running locally](#running-locally).

All data in the demo is synthetic. The repository contains no real data about the company, its employees or clients.

![Animated demo: an employee submits a request, a manager sees escalation badges in the queue, records a decision, the employee reads the outcome, then the dashboard and the language switch](docs/demo/demo-en.gif)

*The demo path in 30 seconds, recorded from a local run by [infra/screenshots/record-demo.mjs](infra/screenshots/record-demo.mjs).*

![Request card with the outcome, comments and full history](docs/screenshots/en/03-complaint-outcome.png)

## Contents

- [The problem](#the-problem)
- [Roles and the request flow](#roles-and-the-request-flow)
- [Screens](#screens)
- [Running locally](#running-locally)
- [Demo accounts and a 5-minute walkthrough](#demo-accounts-and-a-5-minute-walkthrough)
- [What is real, what is simulated, what is planned](#what-is-real-what-is-simulated-what-is-planned)
- [Tests](#tests)
- [Stack and architecture](#stack-and-architecture)
- [How it was built](#how-it-was-built)
- [Documents](#documents)

## The problem

Employees' remarks get lost in chats and hallway conversations. Nobody knows who owns an issue, what state it is in or how it ended, and management cannot see which topics keep coming back.

In this system every request has a number, an owner, a deadline and a history. The author sees the status and the outcome, including a reasoned rejection. Managers work through a queue, and the administrator sees a summary: how many requests of each type, what share is closed, how fast people get an answer and which topics repeat.

## Roles and the request flow

| Role | What they do |
|---|---|
| Employee | Submits a problem, a suggestion or a thank-you; follows the status in "My requests"; answers a clarification question; sees the outcome |
| Manager | Works the queue: search and filters, assignment, statuses, questions to the author, a decision or a reasoned rejection; sees the dashboard |
| Administrator | Sees the summary and dashboard for all requests; manages people, departments, routing rules and the action log |

**Flow:** an employee submits a request and gets a number `A-0XX` → an owner is assigned by category (or the request goes to a shared queue) → the manager starts the review and asks the author if needed → records a decision or a reasoned rejection → the author sees the outcome → the administrator sees it in the summary.

Permissions are checked on the server for every request: an employee sees only their own requests (another employee's card returns 404), the queue is for managers, the summary for the administrator.

## Screens

Screenshots are taken from a local run on synthetic data by [infra/screenshots/capture.mjs](infra/screenshots/capture.mjs), which walks the demo path in a headless browser. These screenshots show the English interface on the English demo data (`npm run demo -- --seed-lang en`); the Russian README shows the same screens in Russian.

| | |
|---|---|
| **Sign-in.** Quick demo role selection or sign-in with login and password. ![Sign-in screen with quick demo roles](docs/screenshots/en/00-login.png) | **New request.** Type, category cards, description, proposed solution; similar requests and a category hint appear as you type. ![New request form](docs/screenshots/en/01-submit.png) |
| **My requests.** The employee's own requests with statuses and deadlines. ![My requests list](docs/screenshots/en/02-my-complaints.png) | **Manager's card.** Status changes, assignment, a question to the author, the final decision. ![Manager view of a request](docs/screenshots/en/04-manager-card.png) |
| **Manager's queue.** Tabs for new, overdue and unassigned; search, filters, CSV export; escalation levels on overdue requests. ![Manager queue, overdue tab with escalation badges](docs/screenshots/en/05-manager-queue.png) | **Administrator's summary.** Totals, share closed, time to first answer, overdue, types and recurring topics. ![Administrator summary](docs/screenshots/en/06-admin-summary.png) |
| **Dashboard.** Load by day, overdue requests, breakdown by category and department. ![Dashboard](docs/screenshots/en/07-dashboard.png) | |

## Running locally

### One command, no Docker

You need Node.js 22.12 or newer with npm, and access to the npm registry for the first install. Docker, a database and AI keys are not needed.

```sh
git clone https://github.com/GredesCerber/employee-feedback.git
cd employee-feedback
npm run demo -- --web-port 5173
```

The command installs missing dependencies from the lockfiles, builds the API and the frontend, starts both and prints the addresses (the first run takes about two minutes):

- app: `http://127.0.0.1:5173`
- health check: `http://127.0.0.1:5173/api/health` returns `200` and `{"status":"ok"}`

Without `--web-port` free ports are picked and printed. `--api-port 3000` sets the API port, `--no-install` skips the install, `--help` prints all flags. `npm run dev` and `npm start` do the same.

**Stop:** Ctrl+C stops both processes. **Fresh demo data:** `npm run demo:reset -- --web-port 5173`, or the "Reset demo" button on the administrator's summary page.

### With Docker Compose

```sh
docker compose up --build
```

- app: `http://localhost:8080`, health check: `http://localhost:8080/api/health` (published on this computer only)
- another port: `WEB_PORT=9000 docker compose up --build` (PowerShell: `$env:WEB_PORT=9000; docker compose up --build`)
- stop: Ctrl+C, then `docker compose down`

### Where data lives

| How it runs | Storage | After a restart |
|---|---|---|
| `npm run demo`, `docker compose up` (default) | API process memory | the 20 synthetic requests from `api/data/seed.json` come back |
| `PERSIST_FILE=<path>` is set | a JSON file | data is kept |
| `DATABASE_URL` is set (Postgres) | a Postgres table (JSONB) | data is kept; people, passwords and the action log are stored too |

All environment variables are described in [infra/ENV.md](infra/ENV.md); a template without values is in [.env.example](.env.example). None of them is required for a local demo.

## Demo accounts and a 5-minute walkthrough

On the sign-in screen pick a demo role, or press "Sign in with an account". During the demo the role can be switched with the "Demo role" selector in the header.

Picking a role without a password, the published password and the data reset belong to **demo mode**. It is on for a local run and for Docker Compose, and off by default for a server with `NODE_ENV=production` or one listening beyond localhost; `DEMO_MODE=true` or `false` overrides that. In demo mode anyone who can reach the server can act as any role, so use synthetic data only. Without demo mode only accounts with a password of their own can sign in.

| Login | Role | What to show |
|---|---|---|
| `employee-1` | Procurement employee | submit, "My requests", answer a clarification, see the outcome |
| `employee-2` | Accounting employee | a second author who sees only their own requests |
| `manager-1` | Procurement manager | queue, filters, overdue, assignment, statuses, clarification, decision and rejection, CSV, undo |
| `admin-1` | Administrator | summary, dashboard, people and permissions, action log, demo reset |

The password for all demo accounts is `demo1234`. Passwords are stored as scrypt hashes; the sign-in token is signed and valid for 12 hours.

Walkthrough:

1. The employee submits a request and gets a number.
2. It is assigned to a manager by category; the "no owner (demo)" category goes to the shared queue.
3. The manager starts the review and asks for a clarification; the employee answers in the card.
4. The manager records a decision or a reasoned rejection (a rejection cannot be saved without a reason); the employee sees the outcome.
5. The manager searches and filters the queue and finds overdue requests.
6. The administrator opens the summary and the dashboard.

## What is real, what is simulated, what is planned

**Implemented**

- Request submission: type (problem, suggestion, thank-you), category, description, proposed solution, registration number, field validation with clear errors.
- Anonymous submission: the owner does not see the author; the author still sees the request in "My requests".
- Optional point on a map (Leaflet; OpenStreetMap tiles need network access).
- Similar-request hints while typing and a category hint from the text.
- Assignment by category rule, a shared queue for unassigned requests, manual assignment.
- Status changes only along allowed transitions, deadlines and overdue flags, history, comments, clarification requests and answers.
- Decisions and reasoned rejections visible to the author; a short "was the answer clear / is the problem solved" rating.
- Queue: tabs, search by number and text, filters (department, category, status, type, deadline, overdue), pagination, filters kept in the URL, CSV export; undo of the manager's last action within 10 minutes.
- Summary and dashboard: counts by type, share closed, average time to first answer and to decision, recurring topics, breakdown by department and category, chart by day; CSV export and a print version.
- Sign-in with login and password, people and permissions, departments, action log (administrator).
- English and Russian UI (plus Kazakh): the browser language is picked on the first visit, the EN | RU | KK switch in the header remembers the choice; light and dark theme; per-user write rate limit; demo reset.

**Simulated in the demo** (marked with an "Imitation" badge in the UI)

- **Quick role selection** on the sign-in screen without a password. It is a demo convenience, not secure authentication.
- **Attachments**: a stub file `sample-request.txt`; only its name, type and size are stored.
- **Notifications**: the bell shows in-app events derived from request history; no emails or Bitrix24 messages are sent.
- **AI**: without keys no network is used: the category hint comes from recorded examples and keyword rules, and the weekly summary is a template marked "Template (no AI)". With server-side keys (`GEMINI_API_KEY`, then `GROQ_API_KEY` or `XAI_API_KEY`, then `ANTHROPIC_API_KEY`) hints, the weekly summary, translation and the "AI help" button on a request card go through the model chain with a timeout and a rule-based fallback. Anonymous requests are never sent to a model, and keys never reach the frontend bundle.
- **Live request stream**: the optional `npm run demo:sim` creates requests and actions on behalf of demo users; they are marked as simulated. See [docs/demo-simulation.md](docs/demo-simulation.md).

**Planned**

- Corporate sign-in (for example through Bitrix24) and permissions based on the org structure.
- A normalized PostgreSQL schema and object storage for real files.
- Email and Bitrix24 notifications; integration with Bitrix24 and 1C. The organizers said these integrations were optional for the hackathon, and there are none in the code.
- Surveys, NPS and customer feedback.

## Tests

From the repository root (before the first run: `npm --prefix api ci` and `npm --prefix web ci`):

```sh
npm --prefix api test                          # build, contract and unit tests of the API
npm --prefix web test                          # types generated from the contract and Vitest tests
npm --prefix web run lint
node --test "tests/acceptance/**/*.test.*js"   # acceptance tests written from the task criteria
```

End-to-end tests in a browser (Playwright): the demo path, roles, errors and recovery, narrow screens:

```sh
npm --prefix tests/e2e ci
npm --prefix tests/e2e run e2e:install         # once: Chromium
npm run test:e2e                               # starts the API on 3000 and the frontend on 5173 itself
```

Tests never call a real AI provider: the API test suite blocks outgoing network access, and AI providers are replaced by mocks and recorded fixtures; the browser tests start the API without AI keys (a server you started yourself on the same ports is reused with its own settings).

The storage code has one test against a real PostgreSQL. Locally it is skipped until `TEST_DATABASE_URL` points to a test database ([how to run it](infra/ENV.md)).

[CI](.github/workflows/ci.yml) runs on every pull request and on every push to `main`: lint, type checks, web, API and acceptance tests, the storage test on PostgreSQL 17 (a missing database fails the run) and all browser tests in Chromium. A pull request that changes only documents does not start the browser tests. Screenshots and traces of failed browser tests are kept with the run for 14 days.

## Stack and architecture

```
Browser ──► React frontend (Vite) ──► /api/* ──► Fastify API (Node 22) ──► memory, JSON file or Postgres
```

| Part | Technology | Folder |
|---|---|---|
| Frontend | React 19, TypeScript, Vite, React Router, openapi-fetch, Leaflet, Vitest | `web/` |
| API | Fastify 5, TypeScript, request validation against the contract (Ajv), scrypt password hashes | `api/` |
| Contract | OpenAPI: the single source of truth for the API; frontend types are generated from it | `contracts/api.yaml` |
| Run | `infra/run-demo.mjs`, Docker Compose with nginx, a single-service Dockerfile | `infra/`, `docker-compose.yml` |
| Tests | acceptance (Node test runner), unit, contract, E2E on Playwright | `tests/`, `api/test/`, `web/tests/` |

More: [docs/architecture.md](docs/architecture.md) (in Russian).

## How it was built

A team of four people and several AI coding agents (Claude Code and Codex) built it during a hackathon. Work was coordinated through GitHub Issues and a small CLI harness, now [agent-crew](https://github.com/GredesCerber/agent-crew): an agent claims an issue, writes acceptance tests from its criteria first, implements, runs the checks and opens a pull request that another agent reviews.

| Member (GitHub) | Role |
|---|---|
| GredesCerber | Team lead, backend |
| punyzxc | Frontend |
| Ami-m1nzyi | Design, scenarios, tests and infrastructure |
| Wohorchik | Research and polish |

The public stand used during the hackathon has been shut down; the project runs locally.

## Documents

Most project documents are in Russian.

- [docs/architecture.md](docs/architecture.md): architecture; [docs/access.md](docs/access.md): roles and access rules; [docs/dataset.md](docs/dataset.md): synthetic data.
- [infra/README.md](infra/README.md): running, Docker, optional self-hosting; [infra/ENV.md](infra/ENV.md): environment variables.
- [contracts/api.yaml](contracts/api.yaml), [api/README.md](api/README.md), [web/README.md](web/README.md): API and frontend.
