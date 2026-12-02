# Job Hunt Copilot

> Personal job-hunt automation — collects fresh MERN/React/Node jobs, tailors application material with Claude, sends cold emails within strict safety limits, delivers digests to Telegram, and provides a React Kanban dashboard.

---

## Safety Guarantees

| Rule | Enforcement |
|---|---|
| No LinkedIn / Naukri / Indeed login or automation | Zero browser-automation libs in dependencies |
| No fabricated resume content | Claude system prompt + schema validation |
| Emails only 9 AM – 7 PM IST, weekdays | Time-window check in `mailer.js` before every send |
| Max 15 emails / day | `EmailLog` count gate |
| No duplicate sends | Compound unique index on `EmailLog` |
| Kill switch | `killSwitch.js` checked in every cron and bot action |
| **Dry-run ON by default** | Must explicitly set `DRY_RUN=false` in `.env` |
| No secrets in repo | `.env` in `.gitignore`; only `.env.example` committed |

---

## Quick Start

```bash
git clone <your-repo>
cd job-hunt-copilot
cp .env.example .env        # fill in your keys
npm install
npm --prefix client install
npm --prefix client run build
npm run dev                 # starts server, crons, Telegram bot & dashboard
```

For frontend hot-reload during development, run in a second terminal:

```bash
cd client && npm run dev   # http://localhost:5173 (proxies /api to :3000)
```

---

## Environment Variables

Copy `.env.example` → `.env` and fill in every value.

| Variable | Description |
|---|---|
| `MONGODB_URI` | MongoDB Atlas connection string |
| `GEMINI_API_KEY` | Google Gemini API key — **free tier** at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) (recommended) |
| `ANTHROPIC_API_KEY` | Optional paid alternative — Claude API key |
| `ADZUNA_APP_ID` / `ADZUNA_APP_KEY` | Adzuna Jobs API — sign up free at [developer.adzuna.com](https://developer.adzuna.com) |
| `GMAIL_USER` | Your Gmail address |
| `GMAIL_APP_PASSWORD` | 16-char Gmail App Password (enable 2FA → App Passwords) |
| `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` / `GMAIL_REFRESH_TOKEN` | Gmail OAuth2 for sending (Phase 3) |
| `TELEGRAM_BOT_TOKEN` | Create via [@BotFather](https://t.me/botfather) |
| `TELEGRAM_MY_USER_ID` | Get from [@userinfobot](https://t.me/userinfobot) |
| `JWT_SECRET` | Long random string for dashboard JWT |
| `DASHBOARD_PASSWORD` | Your dashboard login password |
| `DRY_RUN` | `true` (default) — log emails, never send |
| `KILL_SWITCH` | `true` → halt all outbound immediately |
| `DAILY_EMAIL_LIMIT` | Max emails per day (default: 15) |

---

## Setting Up Gmail App Password (for IMAP alert reading)

1. Go to [myaccount.google.com/security](https://myaccount.google.com/security)
2. Enable **2-Step Verification** if not already on
3. Search "App passwords" → create one for "Mail" / "Windows Computer"
4. Put the 16-char password in `.env` as `GMAIL_APP_PASSWORD`
5. In Gmail settings → **Forwarding and POP/IMAP** → Enable IMAP

---

## Setting Up Gmail OAuth2 (for sending cold emails — Phase 3)

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Create a project → Enable **Gmail API**
3. OAuth consent screen → External → add your email as test user
4. Create **OAuth 2.0 Client ID** (Desktop app type)
5. Download credentials → run the one-time auth script:
   ```bash
   node scripts/getGmailToken.js
   ```
6. Copy the refresh token to `.env`

---

## Adzuna API

1. Sign up free at [developer.adzuna.com](https://developer.adzuna.com)
2. Create an app → copy App ID and App Key to `.env`
3. Free tier: 1 request/second, 10,000 requests/month (plenty for 3-hourly cron)

---

## Telegram Bot

1. Message [@BotFather](https://t.me/botfather) → `/newbot` → follow prompts
2. Copy the token to `TELEGRAM_BOT_TOKEN`
3. Message [@userinfobot](https://t.me/userinfobot) → copy your numeric ID to `TELEGRAM_MY_USER_ID`

---

## resume.json

Fill in `resume.json` with your real details before running Phase 2. Claude uses **only** facts from this file — it will never invent experience, employers or numbers.

Key fields to customise:
- `name`, `email`, `phone`, `linkedin`, `github`
- `education[0]` — your college, graduation year, CGPA
- `experience` — BodhiWaves role and your internship
- `projects` — ChatCoder, DSA Visualizer, Pooja Connect (add live links if any)
- `skills` — keep accurate

---

## Project Structure

```
src/
  index.js          ← app entry (Express, crons, Telegram bot, static dashboard)
  models/           ← Mongoose schemas (Job, EmailLog, DoNotContact, User)
  sources/          ← Adzuna, RSS, Gmail-alerts collectors
  services/         ← filter, dedup, killSwitch, claude, mailer, followUp
  jobs/             ← collectJobs (Ph1), tailorJobs (Ph2), emailJobs (Ph3)
  bot/              ← Telegram bot: index, digest, handlers, alerts (Phase 4)
  api/              ← Express REST API: auth, jobs, drafts, stats (Phase 5)
  lib/              ← logger (pino), errors
client/             ← React + Vite + Tailwind + React Query Kanban dashboard (Phase 5)
scripts/            ← getGmailToken.js (OAuth2 refresh token helper)
tests/              ← Jest test suites (109 tests across 6 suites)
config.json         ← filter rules, cron schedules, source config
resume.json         ← your facts (AI prompt source of truth)
```

---

## Running Tests

```bash
npm test
```

Tests cover (109 tests across 6 suites):
- `filter.test.js` — all filter rules (recency, location, experience, keywords, exclusions)
- `dedup.test.js` — normalisation helper
- `claude.test.js` — Claude response parsing and schema validation
- `mailer.test.js` — IST send window, opt-out & interview detection, random gap
- `bot.test.js` — Telegram user-ID whitelist, MarkdownV2 escaping, message splitting, draft/card formatting
- `api.test.js` — Dashboard JWT auth, jobs/status updates, draft editing, stats aggregation

---

## npm Scripts

| Command | What it does |
|---|---|
| `npm start` | Production start |
| `npm run dev` | Dev mode with file-watch auto-restart |
| `npm run collect` | Run one collection cycle manually |
| `npm test` | Run all Jest tests |

---

## Phase Roadmap

| Phase | Status |
|---|---|
| **1 — Collect & Filter** | ✅ Complete |
| **2 — Claude AI Tailoring** | ✅ Complete |
| **3 — Cold Email + Follow-up** | ✅ Complete |
| **4 — Telegram Bot** | ✅ Complete |
| **5 — React Dashboard** | ✅ Complete |

---

## Deployment (Render.com)

1. Push to GitHub (`.env` is gitignored — never committed)
2. Create a **Web Service** on Render, select Node 18+
3. Build command: `npm install && npm --prefix client install && npm --prefix client run build`
4. Start command: `npm start`
5. Add all env vars in Render's Environment panel
6. The Telegram bot, crons, Express API, and built React dashboard all run in one process

---

## Hard Rules (never relax these)

- **Never** automate login, messaging or submissions on LinkedIn, Naukri, or Indeed
- **Never** send cold emails from guessed or purchased addresses
- **Never** send more than `DAILY_EMAIL_LIMIT` emails/day
- **Never** email outside 9 AM – 7 PM IST on weekdays
- **Never** commit `.env` or any file containing real secrets
