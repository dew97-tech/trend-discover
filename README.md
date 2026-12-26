# Trend Discover

Engineering trend intelligence and a writing workspace. It finds under-covered topics, scores them, and drafts posts you can publish anywhere.

Trend Discover collects engineering stories from the sources developers actually read, groups them into trends, and scores each one for novelty, practical value and overexposure. The best trends become researched drafts with a quality score. It runs entirely on your machine: the API, the database and the AI calls.

## Why it exists

Most trend feeds rank by popularity, so you mostly see what is already everywhere. Trend Discover ranks practical value and originality first, and treats overexposure as a penalty. The result is a short daily list of topics worth discussing while they are still fresh.

## What you can use it for

- **Engineering radar** - follow what is moving across your stack without opening six sites.
- **Team digest** - share the daily pick or the exported Markdown and text files as an internal update.
- **Content pipeline** - start LinkedIn posts, newsletter items or blog drafts from a researched trend.
- **Tool research** - compare momentum, novelty and source coverage before you invest time.
- **Focus tracking** - watch chosen technologies and catch small stories before they saturate.

## Features

**Find**

- **Collect** - Hacker News, GitHub, Lobste.rs, Dev.to, blogs and YouTube channels in one queue. Follow or drop any blog or channel in Settings.
- **Cluster** - related mentions merge into one trend with word-boundary technology matching.
- **Score** - seven signals, including an overexposure penalty. Weights are editable.
- **Focus** - choose your topics in Settings. They rank higher; nothing else is hidden.
- **Review** - mark trends Draft, Ready or Posted so automation leaves them alone.

**Write**

- **Your ideas** - write from your own notes or a link to an article, not only from trends.
- **Draft** - 17 formats and 4 voices, plus a custom angle per post.
- **Ground** - each draft is researched from the trend's own sources.
- **Quality gate** - a six-dimension score with issues listed before you publish.
- **Style** - paste posts you wrote so drafts sound like you.
- **Versions** - look back at every save and restore any of them.
- **Revise** - describe a correction; get a targeted hook or body revision to apply or discard.
- **Preview** - LinkedIn-style reading view with the see-more fold and a raw text toggle.
- **Visuals** - syntax-highlighted code cards exported at 2x, plus AI image prompt drafting.

**Operate**

- **Calendar** - give each post a day, drag it to another, and spot gaps. Schedules fill free days by themselves.
- **Notifications** - hear when a post is ready or could not be written: in the app, as a pop-up, by email or on Telegram.
- **Bulk actions** - change, archive or delete several posts at once, with undo.
- **Themes** - six colour themes in light and dark, one of them high contrast.
- **Schedules** - write posts automatically on the days and at the time you choose, with your topic, style, hashtags and images.
- **Pipeline** - one daily run: collect, cluster, score and clean up.
- **On demand** - run any stage manually from the CLI or the Automation screen.
- **Monitor** - every run with duration, failures and per-run logs.
- **AI provider** - use OpenAI, Google Gemini or OpenCode Go, and switch in Settings. OpenCode Go also finds backup models by itself.
- **Settings** - topics, sources, weights, usage limits and themes, applied without a redeploy.

## Inside the app

| Page | What it is for |
|---|---|
| Overview | Map of uncrowded topics, the daily post and the queue |
| Trends | Scored trends, filters and review status |
| Studio | Posts grouped by trend, variants per style |
| Library | Search posts and manage several at once |
| Calendar | Which post goes out on which day |
| Automation | Post schedules, runs, failures and logs |
| Settings | Writing style, topics, sources, notifications, themes, scoring and AI models |

## How it works

Pipeline: `collect -> cluster -> score -> cleanup`, once a day or on demand. Post schedules run on top of it. They save posts in Studio and never send anything to LinkedIn.

- Backend: Laravel 13 API, MySQL 8, database queue and scheduler. No Redis required.
- Frontend: React 19 + Vite + Tailwind v4 single-page app. The design system is documented in frontend/DESIGN.md.
- AI: one small provider interface. Models are read from the provider, so new ones appear without a code change.

## Adapt it to other domains

Trend Discover is tuned for software engineering, but every domain-specific part is configuration, not code:

- **Sources** - add or remove collectors and RSS feeds.
- **Focus topics** - point the boost at another field.
- **Scoring** - retune the weights and the saturation penalty.
- **Prompts** - change formats, voices and research instructions.

Fork it for AI research, security, data engineering or any field with public feeds.

## Quick start

Requirements: PHP 8.3+, Composer, Node 20+, MySQL 8.

1. Backend

```bash
cd backend
composer install
cp .env.example .env
php artisan key:generate
# set the DB_* values in .env
php artisan migrate --seed
php artisan storage:link   # makes uploaded images visible
php artisan serve
```

2. Frontend (second terminal)

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The dev server proxies `/api` to `:8000`, and login sessions last 60 minutes.

Then add an AI key in the app, under **Settings, AI provider**. Until you do, posts are placeholder text. If you prefer files, set `AI_PROVIDER` and the matching key in `backend/.env`; a choice made in Settings wins.

The first account you register owns the workspace, then registration closes. To let more people sign up, set `AUTH_ALLOW_REGISTRATION=true` in `backend/.env`.

To start the API, scheduler, queue worker and frontend together in one terminal, after the first setup:

```bash
cd backend
php artisan dev
```

The app shows a warning when the scheduler or worker is not running. On Windows, this script opens the scheduler, worker and frontend in separate windows instead:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/start-stack.ps1
```

Optional: set `GITHUB_TOKEN` in `.env` to raise GitHub API limits.

## Project layout

```
backend/    Laravel 13 API: collectors, clustering, scoring, jobs, prompts
frontend/   React 19 SPA (design system in frontend/DESIGN.md)
docs/       Architecture, API, runbook, cookbook and plan
scripts/    start-stack.ps1 for local development
```

## Security

- **Sessions** - the browser gets an HttpOnly cookie with CSRF protection and never sees a token. Sessions end 60 minutes after sign-in.
- **Accounts** - every account shares one workspace, so registration closes after the first one.
- **Limits** - sign-in is limited per account and per IP, and AI endpoints to 20 requests a minute. The daily AI budget covers every AI job.
- **Addresses you paste** - links and feeds are opened by the server, so private and local network addresses are refused, including through redirects.
- **Secrets** - AI keys and the Telegram bot token are stored encrypted and never sent back to the browser.
- **Untrusted content** - feed and AI links are only ever rendered as http(s), and the built app ships a Content Security Policy.

Before exposing the app beyond your machine: set `APP_DEBUG=false`, serve over HTTPS with `SESSION_SECURE_COOKIE=true`, set `FRONTEND_URL` and `TRUSTED_PROXIES`, build the frontend with `VITE_ASSET_ORIGIN` set to the API origin, and send `X-Frame-Options: DENY` with the static files.

## Tests

```bash
cd backend && php artisan test    # API, jobs and commands
cd frontend && npm test           # screens and theme contrast
```

## Documentation

- docs/ARCHITECTURE.md - pipeline, data model and design decisions
- docs/API.md - endpoint reference
- docs/RUNBOOK.md - daily operation and troubleshooting
- docs/COOKBOOK.md - the automatic post workflow
- docs/PLAN.md - roadmap, progress and decision log
- docs/IDEAS.md - what to build next, and why
- frontend/DESIGN.md - the Open Ground UI system

## Contributing

Issues and pull requests are welcome. Read docs/ARCHITECTURE.md before changing pipeline behavior, and docs/PLAN.md for the roadmap and decision log.

## Status

Actively developed. Current focus: the publishing workflow and automated quality checks.

## License

MIT. See LICENSE.
