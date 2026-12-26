# API Reference

Base URL: `http://localhost:8000/api` (dev). All responses JSON.
Auth, in both cases ending **60 minutes** after sign-in:

- **Browser app** (requests from `FRONTEND_URL`): HttpOnly session cookie. Call
  `GET /api/sanctum/csrf-cookie` once, then send the `XSRF-TOKEN` cookie value as the
  `X-XSRF-TOKEN` header on every write. A missing or stale value returns **419**.
- **Other clients**: `Authorization: Bearer <token>` from the login response.

Endpoints that queue AI or pipeline work allow **20 requests per minute** per user, then **429**.

---

## Authentication

### `POST /auth/register`
```json
{ "name": "Dew Mallick", "email": "dew@trend.local",
  "password": "…", "password_confirmation": "…" }
```
**201** → `{ user: {id, name, email, created_at}, expires_at }` (auto-login), plus `token` for non-browser clients.
**403** once an account exists, unless `AUTH_ALLOW_REGISTRATION=true`.

### `GET /auth/registration` → `{ open: boolean }`

### `POST /auth/login`  (throttled 5/min per email+IP and 20/min per IP)
```json
{ "email": "dew@trend.local", "password": "…" }
```
**200** → same shape as register. Wrong credentials → **422**
`{ message: "The provided credentials are incorrect." }`

### `POST /auth/logout` 🔒 — ends the session, or revokes the bearer token
### `GET /auth/me` 🔒 → `{ data: user, expires_at }`

Unauthenticated calls to protected routes return clean **401**
`{"message":"Unauthenticated."}` (no redirect attempts).

---

## Dashboard

### `GET /dashboard` 🔒
Aggregates, server-cached 60s:
```json
{
  "new_trends": 179, "high_potential": 3,
  "trending_now": [ TrendResource… ],
  "generated_posts": 0, "pending_review": 0, "published": 0,
  "recent_items_7d": 182, "failed_jobs_24h": 7
}
```

## Sources & Collection

### `GET /sources` 🔒
```json
[{ "id":1, "name":"hacker-news", "type":"hn", "is_enabled":true,
   "last_collected_at":"…", "consecutive_failures":0, "items_count":100,
   "feeds": null }]
```
`feeds` is `[{name, url, problem}]` for blogs and YouTube, where `problem` says why a feed could not be
read last time.

### `POST /feeds` 🔒 → **201** — `{ url, name? }`
Takes a feed, a site or a YouTube channel address, finds the feed, follows it and fetches it. **422** with
`errors.url` when there is no feed, it is already followed, or the address is on a private network.

### `DELETE /sources/{source}/feeds` 🔒 — `{ url }`, stops following. Stories already collected stay.

### `POST /sources/{id}/collect-now` 🔒 → **202** queues an immediate run

## Jobs Monitoring

### `GET /jobs` 🔒 — last 50 runs
```json
[{ "id":18, "job_class":"App\\Jobs\\CollectSourceItemsJob", "status":"success",
   "attempts":1, "started_at":"…", "finished_at":"…", "duration_ms":1700,
   "meta":{"fetched":34,"inserted":34,"duplicates_skipped":0} }]
```
Failed runs include `"error"` and omit nothing else.

---

## Trends

### `GET /trends` 🔒

Composable filters (all optional):

| Param | Type | Notes |
|---|---|---|
| `search` | string | Every word must appear in the title or summary, in any order and as part of a word |
| `category_id` | int | |
| `technology_id` | int | |
| `status` | discovered\|researching\|researched\|archived | |
| `min_trend_score`, `min_novelty_score` | 0–100 | |
| `max_saturation` | 0–100 | |
| `focus` | boolean | only trends matching the focus topics chosen in Settings |
| `from` | date | first_seen_at ≥ from |
| `per_page` | 5–50 (default 25) | cursor pagination |
| `cursor` | opaque string | from previous response |

**200**:
```json
{
  "data": [{
    "id":95, "title":"Malicious Rust crate Arrayref runs a build-time payload",
    "status":"discovered",
    "category":{"id":2,"name":"Frontend Engineering","slug":"frontend-engineering"},
    "scores":{"trend":75.35,"novelty":100,"freshness":61.29,"momentum":87.75,
              "relevance":85,"usefulness":55,"focus":0,"saturation":13.73},
    "hack_style": false,
    "item_count":1, "first_seen_at":"…", "last_seen_at":"…"
  }],
  "next_cursor": "…" | null
}
```

- `scores.focus` — focus-topic alignment: 100 = focus technology attached,
  55 = focus category only, 0 = none (soft boost only, never an exclusion).
- `hack_style` — true when ≥2 hack/tip/trick keywords appear in title+summary.

Example: top high-scoring security trends this week:
```
GET /api/trends?min_trend_score=70&from=2026-08-14&per_page=12
```

### `GET /trends/{id}` 🔒 — detail + everything the Explorer dialog shows

Extends the list shape with:
- `summary`, `technologies[]`
- `score_breakdown` — dimensions of the latest scoring run
- `applied_weights` — weights actually used (provenance)
- `sources[]` — coverage evidence: source name, title, url, engagement metrics
- `post_statuses[]` — content posts generated for this trend

### `POST /trends/{id}/rescore` 🔒 → **202** queues immediate re-score
### `POST /trends/{id}/generate` 🔒 → **202** — `{ format, tone?, angle? }`
Writes another post, also when that style was used before. **422** when the trend has the most posts allowed
(`limits.max_generations_per_trend`), **409** when the same request is already queued.

## Ideas

### `POST /ideas` 🔒 → **202** `{ message, trend_id }`
Writes from the author's own words, an article, or both.

| Field | Notes |
|---|---|
| `text` | 20 to 6000 characters. Required without `url` |
| `url` | An article to read. Problems come back as `errors.url` |
| `format`, `tone` | Optional. `format: null` matches the topic |

The idea is stored as a trend with `origin: "manual"`. It never appears in trend lists, scoring or clean-up.
`GET /trends/{id}` returns it with `idea` and `source_url`.

## Taxonomy

### `GET /taxonomy` 🔒 (cached 24h)
Categories, active technologies and `focus`: `{ technology_slugs[], category_slugs[] }`.

### `POST /technologies` 🔒 → **201** — `{ name, aliases? }` · `DELETE /technologies/{id}` 🔒
Changes what stories are matched against, then matches existing trends again.

---

## System status

### `GET /system/status` 🔒
```json
{ "scheduler": {"running": true, "last_seen_at": "…"},
  "worker": {"running": false, "last_seen_at": null}, "ai": {"connected": true},
  "waiting_jobs": 3 }
```

## Post schedules

### `GET /schedules` 🔒 · `GET /schedules/{id}` 🔒
```json
{ "id": 2, "name": "Morning tip", "is_enabled": true, "days": [1, 3, 5],
  "run_at": "08:00", "timezone": "Asia/Dhaka", "posts_per_run": 1,
  "refresh_first": true, "category": null, "technology": {"id": 2, "name": "Laravel"},
  "format": null, "tone": "technical", "angle": null, "hashtags": ["MyBrand"],
  "next_run_at": "…", "last_run_at": "…", "last_error": null,
  "images": [{"id": 1, "name": "cover.png", "url": "…", "last_used_at": null}],
  "recent_posts": [{"id": 12, "title": "…", "status": "ready", "generated_at": "…"}] }
```
### `POST /schedules` 🔒 → **201** · `PATCH /schedules/{id}` 🔒 · `DELETE /schedules/{id}` 🔒

| Field | Notes |
|---|---|
| `name`, `days`, `run_at`, `timezone` | Required on create. `days` are ISO weekdays (1 = Monday), `run_at` is `HH:MM` in `timezone` |
| `posts_per_run` | 1 to 5 |
| `refresh_first` | Fetch every source not checked in the last 30 minutes before choosing topics |
| `plan_posts` | Give each post the next free day in the calendar |
| `category_id`, `technology_id` | Optional topic limits |
| `format`, `tone`, `angle` | `format: null` matches the topic |
| `hashtags` | Always added, before the AI's own |

Deleting a schedule removes its images and keeps the posts it wrote.

### `POST /schedules/{id}/run` 🔒 → **202**, or **409** if it started within the last minute
### `GET /schedules/topics` 🔒 — up to 5 topics a schedule with this `category_id` / `technology_id` would pick now
### `POST /schedules/{id}/images` 🔒 — multipart `image` (max 4MB, 30 per schedule)
### `DELETE /schedules/{id}/images/{image}` 🔒

## Calendar

### `GET /calendar?from=YYYY-MM-DD&to=YYYY-MM-DD` 🔒 — at most 62 days
`{ planned[], posted[], unplanned[] }`. `unplanned` holds ready and in-review posts without a day.

### `PATCH /posts/{post}/plan` 🔒 — `{ planned_for: "YYYY-MM-DD" | null }`

## Notifications

### `GET /notifications` 🔒 — `{ unread, data[] }`, newest 20 · `POST /notifications/read` 🔒 — `{ up_to: id }`
### `GET /notifications/settings` 🔒 · `PATCH /notifications/settings` 🔒
`post_ready`, `writing_failed`, `email_enabled`, `email`, `telegram_enabled`. Read-only: `email_ready` (false while
mail only goes to the log) and `telegram_bot`.
### `POST /notifications/telegram` 🔒 — `{ token }`, checks the token and finds the chat · `DELETE` disconnects
### `POST /notifications/test` 🔒 — `{ channel: "email" | "telegram" }`

## Settings & AI models

`GET` and `PATCH /settings` include `writing_profile`: `{ about, samples, avoid }` (500, 9000 and 500
characters). It is added to the prompts that write and revise posts.

### `GET /settings` 🔒
Weights, limits, active model, `auto_discover`, `auto_models`, `models_refreshed_at`.

### `PATCH /settings` 🔒
Accepts `weights`, `limits`, `model` (allowlist ∪ auto-discovered ids), `auto_discover` (boolean),
`writing_profile` and `focus`. Changing `focus` scores every trend again.

### `GET /settings/ai` 🔒
`{ active, connected, providers: [{ id, label, key_page, key_source, model, pick_model }] }`. `key_source` is
`settings`, `env` or null. Keys are never returned. The write endpoints below answer with the same shape, and
with **422** and a `message` that can be shown when the provider refuses.
### `PUT /settings/ai/{provider}/key` 🔒 — `{ key }`, saved only if the provider accepts it · `DELETE` removes it
OpenCode Go keys are saved as they are and checked by `activate`.
### `GET /settings/ai/{provider}/models` 🔒 — `{ models[], suggested }`, for `openai` and `gemini`
### `POST /settings/ai/{provider}/activate` 🔒 — `{ model }`, none for `opencode_go`
Sends one small request, then switches. Nothing changes when it fails.

### `GET /settings/models` 🔒 — OpenCode Go only
Merged catalogue with live status:
```json
{ "models": [
    { "id": "mimo-v2.5", "label": "MiMo-V2.5", "reasoning": true,
      "source": "allowlist", "on_gateway": true, "working": null, "latency_ms": null },
    { "id": "deepseek-v4.1-flash", "label": "Deepseek V4 1 Flash", "reasoning": false,
      "source": "auto", "on_gateway": true, "working": true, "latency_ms": 2049 }
  ],
  "active": "mimo-v2.5",
  "gateway_reachable": true,
  "auto_discover": true,
  "last_refreshed_at": "2026-09-12T17:37:44+00:00" }
```

### `POST /settings/models/refresh` 🔒 → **202**
Queues `RefreshAiModelsJob`: fetches the live Go-tier roster, ranks candidates
cheap/fast-first, probes the top 10, and stores the 3 fastest working models as
automatic fallbacks (`system_settings.ai.auto_models`). Scheduled daily at 03:20
and triggered automatically when the whole provider chain fails.

> OpenCode's public free tier (`big-pickle`, `*-free`) is API-blocked; discovery
> only uses the Go subscription endpoint (`/zen/go/v1`, cost 0).

## Posts

Every generated variant is a `ContentPost` (format × tone × angle per trend).

### `GET /posts` 🔒
Flat lifecycle list. Query: `filter[status]` (comma-separated), `filter[format]`,
`filter[trend_id]`, `filter[search]`, `per_page` (1–50, default 20), `cursor`.

### `GET /posts/grouped` 🔒
Posts grouped under their trend — powers the Studio. Query: `status`, `format`,
`search`, `per_page` (1–25, default 10), `cursor` (paginates **trend groups**).

```json
{
  "data": [{
    "trend": { "id": 235, "title": "118M Queries per Second on Neki",
               "category": {"id":3,"name":"Databases & Query Optimization","slug":"databases"},
               "trend_score": 59.26, "focus_score": 100, "hack_style": false, "deleted": false },
    "post_count": 1,
    "latest_at": "…",
    "posts": [ ContentPost… ]
  }],
  "next_cursor": "…" | null
}
```

### `GET /posts/{id}` 🔒 — full post + `versions` count + trend title
### `PATCH /posts/{id}` 🔒 — edit `title`/`hook`/`body`/`hashtags[]`; every save snapshots a version
### `POST /posts/{id}/status` 🔒 — `draft|review|ready|archived`
### `POST /posts/bulk` 🔒 — `{ ids[], action: "status" | "delete", status? }`, up to 100
Returns `{ changed, message, undo[] }`. Send `undo` as `posts` to `POST /posts/bulk/undo` to put statuses and
posted dates back. Deleting cannot be undone.
### `POST /posts/{id}/regenerate` 🔒 → **202** queues a fresh draft with the same format/tone/angle (lands as a new variant)
### `POST /posts/{id}/hashtags` 🔒 → **202** queues AI hashtag selection (worker fills the post)
### `DELETE /posts/{id}` 🔒 — **permanent**: versions + image rows cascade, stored image files are purged
### `DELETE /posts?trend_id={id}` 🔒 — permanent delete of every variant for one trend

`PostResource` fields: `id, trend_id, trend{id,title}, title, hook, body, hashtags[],
format, tone, angle, status, quality_score, quality_breakdown, word_count,
version_count, planned_for, generated_at, updated_at`.

Hashtags are normalized server-side: `#` stripped, spaces/hyphens joined PascalCase,
alphanumeric only, deduped, max 8 tags × 30 chars.

### Post formats
`quick_tip`, `laravel_hack`, `sql_hack`, `react_hack`, `nextjs_hack`,
`technical_insight`, `optimization_tip`, `problem_solution`, `before_after`,
`engineering_lesson`, `release_highlight`, `tool_discovery`,
`performance_breakdown`, `architecture_insight`, `debugging_story`,
`developer_debate`, `case_study`.

## Versions

### `GET /posts/{post}/versions` 🔒 — the last 50 saves with their text
### `POST /posts/{post}/versions/{version}/restore` 🔒 — puts that text back as a new version

## Visual assets

### `GET /posts/{post}/images` 🔒 — snippet / prompt / upload rows
### `POST /posts/{post}/images/snippet` 🔒 → **202** queue a code-card spec (`?force` to regenerate)
### `POST /posts/{post}/images/prompt` 🔒 → **202** queue an AI image prompt
### `POST /posts/{post}/images/upload` 🔒 — multipart `image` (max 4MB)
### `DELETE /images/{id}` 🔒 — removes the row and its file
