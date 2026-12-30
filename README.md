# AuthorFlow AI

AuthorFlow AI helps editorial teams in **France, Germany and Mexico** manage the work between discovering a writer and onboarding them. Import a list, review the evidence behind each score, draft a message in the author's language and track each conversation in one place.

**Try it without an API key.** The demo includes 30 synthetic profiles and offline templates. It never scrapes websites or sends messages. A reviewer decides whether to approve a draft or move an author to another stage.

Independent portfolio project. AuthorFlow AI is unaffiliated with Pocket FM.

[Quick start](#start-locally) | [Three-minute demo](#three-minute-walkthrough) | [API](#api) | [Automation](#n8n) | [Tests](#verification)

![Dashboard showing market distribution, writing genres and conversion stages](docs/dashboard.png)

[Profile and outreach editor](docs/profile.png) | [Mobile view](docs/mobile.png) | [Implementation plan](PLAN.md)

## What you can do

| Task | How AuthorFlow helps |
| --- | --- |
| Find writers | Import authorized CSV records, skip duplicates, search and filter by market or stage. |
| Review fit | Compare a transparent 0-100 score with profile evidence and missing information. |
| Prepare outreach | Edit, regenerate and approve an initial message and a follow-up in English, French, German or Spanish. |
| Manage replies | Paste a response, review suggested actions and move cards through seven pipeline stages. |
| Track results | Check reminders, stage history, conversion rates, request latency and reported token usage. |

## Choose a setup

| Goal | Requirements | Storage |
| --- | --- | --- |
| [Try the demo](#start-locally) | Node.js 24 and npm | Local SQLite file |
| [Run the full stack](#docker-and-mysql) | Docker Desktop with Compose | MySQL 8.4 with a persistent volume |

Start with one setup. Both serve the app on port 3000. The instructions below assume you have opened a terminal in the cloned project folder.

## Start locally

Run these commands in PowerShell. The last command prints a random signing key.

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Put the generated value in JWT_SECRET in .env. Keep it private. Leave AI_PROVIDER=demo for offline templates. Then run

```sh
npm run build
npm test
npm start
```

Open [AuthorFlow](http://localhost:3000), create an account with a 10+ character password and select **Load 30 demo authors**. SQLite creates flow.sqlite locally when DB_HOST is unset. Restarting preserves records. Rebuild after editing React. Stop the local server before starting Compose on the same port.

## Docker and MySQL

Copy `.env.example` to `.env` if needed. Set `JWT_SECRET`, `DB_PASSWORD` and `MYSQL_ROOT_PASSWORD` to three different random values. Use the generator above or a password manager. Leave `AI_PROVIDER=demo` for the walkthrough.

Start Docker Desktop, then run the following command to include n8n. Omit `--profile automation` if you only need the app and MySQL.

```sh
docker compose --profile automation up -d --build
```

Open [AuthorFlow](http://localhost:3000) and create an account. Check `docker compose ps` and `docker compose logs app`. Stop with `docker compose --profile automation down`. Named volumes retain data. MySQL initializes its credentials on first volume creation. Use a separate account registration for each database.

## Three-minute walkthrough

| Time | What to show |
| --- | --- |
| 0:00–0:30 | Explain the spreadsheet problem. Load the synthetic CSV twice and show the skipped duplicates. |
| 0:30–1:00 | Open Camille Demo 1. Analyze the profile. Explain the four score components and unverified experience. |
| 1:00–1:40 | Save Qualified. Generate a French draft, edit it, save and approve. Nothing is sent. |
| 1:40–2:15 | Simulate Contacted. Paste “I am interested” and classify it. Show that the stage stays unchanged until you decide. Save Responded and a follow-up date of today. |
| 2:15–3:00 | Show the due reminder. Move the card to Interested then Onboarded. Review history, funnel and AI activity. |

The sample [CSV](public/demo.csv) contains ten synthetic writers per market. Required headers are name, country, language, genre and source. Optional headers are biography, interests, profileUrl, contact, status, notes and due (YYYY-MM-DD). Import at most 200 rows and 1 MB per request. Use only authorized emails. Use the export as a template. Formula-like cells are escaped. Exports omit AI results and history.

## Architecture

The frontend uses React, Vite, Tailwind CSS and Recharts. The Node.js backend uses Express, Zod, JWT and bcryptjs. The optional integrations are OpenAI for language tasks and n8n for scheduled jobs.

```mermaid
flowchart LR
  A[React + Tailwind + Recharts] -->|JSON + JWT| B[Express + Zod]
  N[n8n schedules] -->|Authenticated HTTP jobs| B
  B --> C[(MySQL 8.4 or local SQLite)]
  B --> D{AI provider}
  D --> E[Offline templates]
  D --> F[OpenAI]
  D --> G[Validate output]
  G --> H[Human review]
```

Vite builds the client. Express serves it from the same origin as the API. bcryptjs hashes passwords. A signed eight-hour JWT lives in tab session storage. Logout increments the user's session version, revoking all their sessions. Queries use owner IDs and bound values. The browser receives no provider credentials. Keep this pilot on localhost. Use TLS, managed secrets and a reviewed session strategy before exposing it publicly.

[Initial migration](db/001.sql) runs at startup. Users own authors with unique normalized name + country fingerprints. Profiles are JSON text with a revision counter so a stale editor cannot overwrite a newer save. Events retain stage and note snapshots until author deletion. Usage and job records are separate for operational reporting. SQLite serializes transactions. MySQL uses a connection pool.

## AI settings and limitations

Choose demo or openai with AI_PROVIDER. For live use set OPENAI_API_KEY and a structured-output-compatible OPENAI_MODEL, then restart or recreate the app. Only use approved data. Live requests send name, country, language, genre, interests, biography and the pasted reply where applicable. Contact and internal notes are excluded. Imported text is untrusted. The model has no tools. Zod validates the response shape and a human must check accuracy. Offline mode uses templates and simple English keyword rules, so it demonstrates the workflow without testing model quality.

SCORE_WEIGHTS must contain four nonnegative integers totaling 100. The default points are 30 for a target country, 25 for French/German/Spanish, 25 for an exact GENRES match (Romance, Fantasy, Mystery by default), and 20 for a biography mentioning serial, serials, episode, episodes or audio in English. The last rule is a language-biased demo heuristic. The score measures rule matches, never verified ability. Missing evidence earns zero. Reanalyze after changing settings.

AI_DAILY_LIMIT defaults to 100 attempts per user per UTC day, including automation and failed requests. Usage records include elapsed milliseconds and reported tokens. Set both INPUT_USD_PER_M and OUTPUT_USD_PER_M only with verified model-specific USD rates per million tokens. Estimates multiply each token count by its rate and divide the sum by one million. They exclude discounts and special pricing. Leave both empty otherwise.

Dashboard stage conversion = distinct retained authors ever recorded at that exact stage divided by all retained authors. An empty workspace shows zero. Skipped stages receive no credit. Repeated visits count once. Job summaries use current stages. Follow-ups show due dates through today UTC except Onboarded and Not interested.

## API

Use JSON under /api. Register or log in with email and password. Include `Authorization: Bearer <token>` for private routes. Validation errors return 400, invalid sessions 401, missing authors 404, conflicts 409, quotas 429 and provider errors 502.

| Method and path | Body or result |
| --- | --- |
| POST /register or /login | email and password → token |
| POST /logout | Revoke sessions |
| GET /authors | Owned profiles with IDs and revisions |
| POST /authors | CSV fields as JSON |
| PATCH /authors/:id | Current revision and changed fields. Save draft with subject, initial, followUp. Approve separately with approved=true. |
| DELETE /authors/:id | Permanently remove record and its event history |
| POST /import | csv string → imported and duplicate counts |
| GET /export | CSV download |
| POST /authors/:id/ai | kind = analysis, draft or reply. Optional language = English, French, German or Spanish. Include response for reply. Returns updated profile. |
| GET /dashboard | Events, usage, provider and job logs |
| POST /jobs/imports, /jobs/reminders, /jobs/summary | Separate job bearer token and unique event string |

## n8n

1. Register the intended workspace first. Set JOB_EMAIL to its lowercase email and JOB_TOKEN to a separate random secret of at least 32 characters. Recreate the app using Compose. Leave the email empty to keep jobs disabled.
2. Open [local n8n](http://localhost:5678), create its owner account and import each JSON file in workflows/. Create a Header Auth credential named as you prefer with header name Authorization and value `Bearer YOUR_JOB_TOKEN`. Select it in each Process node. Never save a real token in the exports.
3. Test manually in demo mode. Check n8n Executions and AuthorFlow AI activity. Publish the schedules after review. The internal app hostname assumes the same Compose network.
4. Imports polls every ten minutes for up to five imported profiles without analysis. Reminders returns due IDs at 09:00. Summary returns stage totals at 17:00. Set the desired n8n timezone. No external notifications are sent.
5. The execution ID is the idempotency key per account and job. HTTP requests retry up to three attempts with five seconds between attempts. Completed events return cached results. Failed or interrupted events stay recorded. Resolve the cause and start a new execution to retry remaining work. Avoid overlapping schedules.

## Verification

- `npm test` runs Jest and Supertest against temporary SQLite with no paid calls.
- After building, `node tests/browser.cjs` uses installed Edge via Playwright, creates a temporary workspace and refreshes docs screenshots. Set BROWSER_CHANNEL=chrome to use installed Chrome.
- With Compose running in demo mode, PowerShell users can run `Get-Content -Raw tests/smoke.cjs | docker compose exec -T app node` to exercise MySQL with a temporary synthetic account.
- Run `docker compose --profile automation config --quiet` to check deployment syntax.

## Scope and next steps

This MVP loads each account's dataset in the browser for search, sort, filtering and pagination. Use indexed server pagination, bounded history and shared rate limiting before larger rollouts. Name plus country can merge namesakes. Add manual duplicate review, consent records, retention controls, role-based access, email verification and password recovery before real campaigns. Add durable per-author job leases, monitoring, localized scoring and live provider contract tests. Review all outreach manually and respect refusals.
