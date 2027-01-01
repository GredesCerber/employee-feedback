<p align="right"><b>English</b> | <a href="README.ru.md">Русский</a></p>

# Employee Feedback for Modus Trade

[![CI](https://github.com/GredesCerber/employee-feedback/actions/workflows/ci.yml/badge.svg)](https://github.com/GredesCerber/employee-feedback/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/node-22.12%2B-339933)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)

A web system where employees report a problem or suggest an improvement, and the company answers through a clear, trackable process. It was first built at a hackathon for the brief of the Modus Trade group of companies (Kazakhstan). The interface is in English, Russian and Kazakh, switched with one click in the header.

**[Try the demo in your browser](https://gredescerber.github.io/employee-feedback/)**: made-up data, three roles, nothing to install. See [In-browser demo](#in-browser-demo).

**Run it with one command:** `npm start` (only Node.js 22.12+ is needed) or `docker compose up --build`. See [Running](#running).

![Request card with the outcome, comments and full history](docs/screenshots/en/03-complaint-outcome.png)

## Contents

- [The problem](#the-problem)
- [Roles and the request flow](#roles-and-the-request-flow)
- [Screens](#screens)
- [Running](#running)
- [In-browser demo](#in-browser-demo)
- [First steps](#first-steps)
- [Features](#features)
- [Limits and plans](#limits-and-plans)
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
| Administrator | Sees the summary and dashboard for all requests; manages people, passwords, routing rules and the action log |

**Flow:** an employee submits a request and gets a number `A-0XX` → an owner is assigned by category (or the request goes to a shared queue) → the manager starts the review and asks the author if needed → records a decision or a reasoned rejection → the author sees the outcome → the administrator sees it in the summary.

Permissions are checked on the server for every request: an employee sees only their own requests (another employee's card returns 404), the queue is for managers, the summary for the administrator.

## Screens

The people and requests in the screenshots are made up. They come from the test data in `tests/fixtures`, which the product itself never loads; [infra/screenshots/capture.mjs](infra/screenshots/capture.mjs) takes the pictures in a headless browser.

| | |
|---|---|
| **Sign-in.** Login and password; accounts are created by the administrator. ![Sign-in screen](docs/screenshots/en/00-login.png) | **New request.** Three short steps: what happened, the category, check and send. Similar requests appear as you type. ![First step of the new request form](docs/screenshots/en/01-submit.png) |
| **My requests.** The employee's own requests with statuses and deadlines. ![My requests list](docs/screenshots/en/02-my-complaints.png) | **Manager's card.** Status changes, assignment, a question to the author, the final decision. ![Manager view of a request](docs/screenshots/en/04-manager-card.png) |
| **Manager's queue.** Tabs for new, overdue and unassigned; search, filters, CSV export; escalation levels on overdue requests. ![Manager queue, overdue tab with escalation badges](docs/screenshots/en/05-manager-queue.png) | **Administrator's summary.** Totals, share closed, time to first answer, overdue, types and recurring topics. ![Administrator summary](docs/screenshots/en/06-admin-summary.png) |
| **Dashboard.** Overdue requests first, then the load by day and a breakdown by category and department. ![Dashboard](docs/screenshots/en/07-dashboard.png) | |

## Running

### One command, no Docker

You need Node.js 22.12 or newer with npm, and access to the npm registry for the first install. Docker, a database and AI keys are not needed.

```sh
git clone https://github.com/GredesCerber/employee-feedback.git
cd employee-feedback
npm start -- --web-port 5173
```

The command installs missing dependencies from the lockfiles, builds the API and the frontend, starts both and prints the address (the first run takes about two minutes):

- app: `http://127.0.0.1:5173`
- health check: `http://127.0.0.1:5173/api/health` returns `200` and `{"status":"ok"}`

**On the first start it creates the administrator `admin-1` and prints a random password once.** Write it down. To choose the password yourself, set `ADMIN_PASSWORD` before the first start.

Without `--web-port` free ports are picked and printed. `--api-port 3000` sets the API port, `--no-install` skips the install, `npm start -- --help` prints all flags. Ctrl+C stops both processes.

### With Docker Compose

```sh
ADMIN_PASSWORD='at least 8 characters' docker compose up --build
```

PowerShell: `$env:ADMIN_PASSWORD='at least 8 characters'; docker compose up --build`.

- app: `http://localhost:8080`, health check: `http://localhost:8080/api/health` (published on this computer only)
- another port: set `WEB_PORT`, for example `WEB_PORT=9000`
- the password is needed only for the first start; later `docker compose up` is enough
- stop: Ctrl+C, then `docker compose down`; the data stays in a volume

### Where data lives

| How it runs | Storage |
|---|---|
| `npm start` | `data/feedback.json` and a file with people and password hashes next to it (both ignored by Git) |
| `docker compose up` | the same files in the `api-data` volume |
| `PERSIST_FILE=<path>` is set | the JSON file at that path |
| `DATABASE_URL` is set (PostgreSQL) | PostgreSQL tables (JSONB); the action log is stored too |

All environment variables are described in [infra/ENV.md](infra/ENV.md); running on your own server is in [infra/README.md](infra/README.md).

## In-browser demo

**https://gredescerber.github.io/employee-feedback/**

It is the same frontend built as a static site that needs no server: the request handlers of the API run inside the page, on made-up people and requests. Three roles are switched with one click, and a button brings the original data back. To build and open it on your computer:

```sh
npm --prefix api ci && npm --prefix web ci
npm --prefix web run demo:build
node tests/e2e/demo/serve.mjs                  # http://127.0.0.1:4173/employee-feedback/
```

- It is a demo of a hackathon project, not a website of the company from the brief, and it says so on every screen.
- What you type stays in your browser. The page makes no outside requests: AI is never called, translations are prepared in advance and only for the sample requests, and a sketch replaces the map.
- The ordinary build does not contain the demo or its sign-in without a password.

The site is updated by hand with the [workflow for GitHub Pages](.github/workflows/pages.yml), so it can lag behind `main`. Details: [web/demo/README.md](web/demo/README.md) (in Russian).

## First steps

1. Sign in as `admin-1` with the password from the first start.
2. In "Users and permissions" add managers and employees: name, department, role and a password. Give each person their login (the code in the table or the full name) and password.
3. In the same place choose who is responsible for each category. Requests in a category without an owner go to the managers' shared queue.
4. Employees can now submit requests.

Passwords are stored as scrypt hashes; the sign-in token is signed and valid for 12 hours. The administrator can change anyone's password or deactivate an account.

## Features

- Request submission in three steps with a draft that survives a reload: type (problem, suggestion, thank-you), category, description, proposed solution, registration number, field validation with clear errors.
- Anonymous submission: the owner does not see the author; the author still sees the request in "My requests".
- Optional point on a map (Leaflet; OpenStreetMap tiles need network access).
- Similar-request hints while typing and a category hint from the text.
- Assignment by category rule, a shared queue for unassigned requests, manual assignment.
- Status changes only along allowed transitions, deadlines and overdue flags, escalation of stuck requests, history, comments, clarification requests and answers.
- Decisions and reasoned rejections visible to the author; a short "was the answer clear / is the problem solved" rating.
- Queue: tabs, search by number and text, filters (department, category, status, deadline, overdue), pagination, filters kept in the URL, CSV export; undo of the manager's last action within 10 minutes.
- Summary and dashboard: counts by type, share closed, average time to first answer and to decision, recurring topics, breakdown by department and category, chart by day; CSV export and a print version.
- In-app notifications: the bell shows events from the request history.
- People and permissions, routing rules, action log (administrator).
- English, Russian and Kazakh UI, light and dark theme, per-user write rate limit.
- **Optional AI.** Without keys no network is used: the category hint comes from keyword rules and the weekly summary is a template marked "Template (no AI)". With server-side keys (`GEMINI_API_KEY`, then `GROQ_API_KEY` or `XAI_API_KEY`, then `ANTHROPIC_API_KEY`) hints, the weekly summary, translation and the "AI help" button on a request card go through the model chain with a timeout and a rule-based fallback. "AI help" never sends anonymous requests to a model, and keys never reach the frontend bundle.

## Limits and plans

- No file attachments, no emails and no integration with Bitrix24 or 1C: notifications appear only inside the app.
- A manager sees requests of all departments. People cannot change their own password yet, the administrator does it.
- Requests are stored as JSONB, without a normalized schema.
- Planned: corporate sign-in (for example through Bitrix24) with permissions from the org structure, email and Bitrix24 notifications, file attachments, surveys.

## Tests

From the repository root (before the first run: `npm --prefix api ci` and `npm --prefix web ci`):

```sh
npm --prefix api test                          # build, contract and unit tests of the API
npm --prefix web test                          # types generated from the contract and Vitest tests
npm --prefix web run lint
node --test "tests/acceptance/**/*.test.*js"   # acceptance tests written from the task criteria
```

End-to-end tests in a browser (Playwright): the main path, sign-in, roles, errors and recovery, narrow screens:

```sh
npm --prefix tests/e2e ci
npm --prefix tests/e2e run e2e:install         # once: Chromium
npm run test:e2e                               # starts the API on 3000 and the frontend on 5173 itself
```

The demo has its own tests: `npm --prefix web run demo:test`, and after `demo:build` the browser run `npm --prefix tests/e2e run demo`.

Tests never call a real AI provider: the API test suite blocks outgoing network access, and AI providers are replaced by mocks and recorded fixtures; the browser tests start the API without AI keys (a server you started yourself on the same ports is reused with its own settings).

The storage code has one test against a real PostgreSQL. Locally it is skipped until `TEST_DATABASE_URL` points to a test database ([how to run it](infra/ENV.md)).

[CI](.github/workflows/ci.yml) runs on every pull request and on every push to `main`: lint, type checks, web, API and acceptance tests (a start in Docker Compose included), the storage test on PostgreSQL 17 (a missing database fails the run) and all browser tests in Chromium. A pull request that changes only documents does not start the browser tests. Screenshots and traces of failed browser tests are kept with the run for 14 days.

## Stack and architecture

```
Browser ──► React frontend (Vite) ──► /api/* ──► Fastify API (Node 22) ──► JSON file or PostgreSQL
```

| Part | Technology | Folder |
|---|---|---|
| Frontend | React 19, TypeScript, Vite, React Router, openapi-fetch, Leaflet, Vitest | `web/` |
| API | Fastify 5, TypeScript, request validation against the contract (Ajv), scrypt password hashes | `api/` |
| Contract | OpenAPI: the single source of truth for the API; frontend types are generated from it | `contracts/api.yaml` |
| Run | `infra/run.mjs`, Docker Compose with nginx, a single-service Dockerfile | `infra/`, `docker-compose.yml` |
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

## Documents

Most project documents are in Russian.

- [docs/architecture.md](docs/architecture.md): architecture; [docs/access.md](docs/access.md): roles and access rules.
- [infra/README.md](infra/README.md): running, Docker, your own server; [infra/ENV.md](infra/ENV.md): environment variables.
- [contracts/api.yaml](contracts/api.yaml), [api/README.md](api/README.md), [web/README.md](web/README.md): API and frontend.
