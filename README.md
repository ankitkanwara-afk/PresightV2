# PreSight: Presales Impact Console

A lightweight tracker that shows what a presales team actually did each month, which deals that work touched, and how those deals ended.

I built it as a presales leader who kept running into the same question from sales and finance leadership: *"What is presales contributing to pipeline, and where do we win or lose?"* The CRM could tell me opportunity stages. It could not tell me which demos, POCs, RFx responses and SOWs my team had put into each deal, or how that effort related to the outcome.

## The problem

Presales effort is mostly invisible in a CRM:

- **Activity lives everywhere.** Calls sit in calendars, POC notes in docs, RFx answers in shared drives. Nobody logs all of it in Salesforce.
- **Effort isn't tied to outcomes.** Even when activities are recorded, they are rarely linked to an opportunity, so win/loss reviews can't show which motions helped.
- **Monthly reporting is manual.** Team leads rebuild the same spreadsheet every month to answer "how many customer meetings, how many POCs, how many were linked to real opportunities?"
- **Unlinked work hides pipeline risk.** Customer meetings with no opportunity attached are either early pipeline or wasted effort. Both are worth knowing about.

## What PreSight does

| Capability | Why it matters to a presales leader |
| --- | --- |
| **One activity feed** for manual entries and automatically ingested records | A single source of truth for what the team did, without asking engineers to live in the CRM |
| **CRM link status** on every activity (`no_account`, `account_matched_no_opp`, `opportunity_linked`) | Shows how much effort is tied to real pipeline, and surfaces meetings with no opportunity |
| **Deal outcome** (`open`, `win`, `loss`) and SOW linkage | Turns activity into win/loss evidence: wins, losses and win rate per person, per month |
| **Monthly KPI cards**: total activities, CRM-linked %, no-opportunity count, wins, SOW-linked, losses | The numbers a presales head is asked for in every business review |
| **Commit workflow** (review, commit, reject) | Reps confirm their month before it counts, so the report is trusted |
| **Lead vs contributor rule** (one lead per meeting, first come first served) | Avoids double counting when several engineers join the same call |
| **CRM rep mismatch flag** | Catches records where the CRM names a different presales owner |
| **Configurable taxonomies** (activity types, call types, industries, use cases, channels, products) | Fits any product portfolio without code changes |

## How it works

```
 Calendar / notes / CRM            AI ingest agent             PreSight
 ─────────────────────   ───►   (normalises records)   ───►   POST /api/superagent/ingest-batch
                                                                  │  idempotent upsert by fingerprint
                                                                  │  dry-run preview
 Presales engineer  ─── manual log / edit / commit ───────────►  │
                                                                  ▼
                                                     Activities store (Postgres or JSON)
                                                                  │
                                                                  ▼
                                      Monthly dashboard · Win/Loss · No-opportunity report
```

- **Ingest API built for an AI agent.** An external agent reads source systems, normalises each activity, and posts batches. Every record carries an `externalFingerprint`, so re-running the agent updates records instead of duplicating them. `dryRun: true` previews inserts, updates and conflicts before anything is written.
- **Human in the loop.** Ingested records arrive as *not committed*. The engineer reviews, edits, and commits them, which keeps the agent useful without letting it write the official numbers on its own.

## Design decisions

- **Start with the report, then the data model.** The KPI cards and the win/loss block were defined first. Every field in the data contract exists because a report needs it.
- **Deliberately small scope.** Pricing calculators, sandbox access, confidence scores and project-health modules were cut from Phase 1 (see `SUPERAGENT_INSTRUCTIONS.md`). The goal was one trusted monthly number, not another CRM.
- **The app is not the orchestrator.** Source connectors and agent logic live outside the app, behind one validated ingest contract, so either side can change independently.
- **Runs anywhere.** Without a database it stores data in a local JSON file for demos. Set `DATABASE_URL` and it uses PostgreSQL (deployed on Railway).

## Security model

- Passwords are hashed with bcrypt. No credentials live in code: the first admin is created once from environment variables.
- Login returns an HMAC-signed session token that expires; every API route except health and login requires it.
- Roles: **admin** (manages users, sees the whole team), **presales** and **sales** (see and edit only their own records).
- New users and password resets get a one-time temporary password that must be changed at first login. Passwords are never logged.
- The ingest endpoint uses its own bearer token and stays disabled until one is configured.

## Run it locally

```bash
npm install
cp .env.example .env          # then fill in SESSION_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
set -a && . ./.env && set +a
npm start
```

Open `http://localhost:3001` and sign in with the admin account you configured.

To use your own product list, copy `config/taxonomies.example.json` to `config/taxonomies.json` and edit it.

## API

All routes need `Authorization: Bearer <session token>` from `POST /api/auth/login`, except where noted.

| Method | Route | Notes |
| --- | --- | --- |
| GET | `/api/health` | Public |
| POST | `/api/auth/login` | Public. Returns `{ token, user }` |
| GET | `/api/auth/me` | Current user |
| POST | `/api/auth/change-password` | |
| GET | `/api/config/taxonomies` | Enums, taxonomies, users |
| GET | `/api/activities?month=YYYY-MM` | Own records; admins may pass `ownerUserId` |
| POST / PATCH / DELETE | `/api/activities[/:id]` | |
| PATCH | `/api/activities/:id/commit`, `/api/activities/bulk-commit` | |
| POST | `/api/activities/:id/reject` | Archives the record |
| GET | `/api/reports/wins-losses?month=YYYY-MM` | Wins, losses, win rate |
| GET / POST / DELETE | `/api/admin/users[/:userId]` | Admin only |
| POST | `/api/admin/users/:userId/reset-password` | Admin only, returns a temporary password |
| POST | `/api/superagent/ingest-batch` | Uses `INGEST_API_TOKEN` instead of a session |

Example ingest payload:

```json
{
  "ingestBatchId": "batch-2026-05-11-01",
  "dryRun": true,
  "records": [
    {
      "meetingKey": "evt-acme-2026-05-11",
      "date": "2026-05-11",
      "ownerUserId": "u-presales-1",
      "category": "external",
      "activityTypeId": "at_customer_call",
      "callTypeId": "ct_discovery",
      "summary": "Discovery call with the customer's support leadership.",
      "crmLinkStatus": "opportunity_linked",
      "sfdcOpportunityId": "006XXXXXXXXXXXX",
      "externalFingerprint": "evt-acme-2026-05-11-u-presales-1"
    }
  ]
}
```

## Stack

Node.js and Express 5, vanilla JavaScript front end, PostgreSQL (optional), bcryptjs.

## What's next

- Quarter and team views with trend lines, not just a single month
- Win/loss breakdown by activity type, industry and product
- Direct CRM sync for opportunity stage and outcome, replacing manual outcome entry
- Automated tests for the ingest contract and access rules
