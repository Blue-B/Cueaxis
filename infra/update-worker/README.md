# Update worker

A Cloudflare Worker with a D1 database. The app calls it at most once per day at startup, instead of the GitHub API (and on an install's first day also when it closes):

- `GET /v1/update?v=<version>&lang=<ui-lang>&id=<install-id>` stores one row per install per UTC day (`install_id, day, version, lang`) and returns the latest release's `tag_name`, `name`, `html_url` and the Windows zip and `.sha256` assets. The GitHub answer is cached for 10 minutes. The request IP is never stored raw (see the per-IP ping limit below). Requests with an invalid or missing id are answered without a row. When the release cannot be fetched the answer is 502 and no row is stored: the app keeps its counters and pings again at a later start.
  The optional usage fields (`gpu`, `vram`, `sm`, `te`, `lm`, `ok`, `cat`) are validated against fixed patterns and stored as NULL when absent or not matching; `vram` is kept for NVIDIA only. See `migrations/0006_minimal_usage.sql` for what each means and what is never stored. Older 2.6.0 test builds also send `os` and `arch`; they are ignored.
  From 2.6.5 the app also sends, still in the same one row per day (`migrations/0007_usage_details.sql`), each field checked as a whole and stored as NULL when any entry does not match:
  - `gfam` → `gpu_family`: NVIDIA only, the architecture family from the compute capability, `pascal|volta|turing|ampere|ada|hopper|blackwell|other` (6.x, 7.0/7.2, 7.5, 8.0/8.6/8.7, 8.9, 9.0, 10.x/12.x, anything else).
  - `tr` → `transcription_runs`: up to 20 `model:device:lang:length:speed` entries, comma-separated, one per finished transcription: speech model id, `cuda|vulkan|cpu` (the device that really ran it), spoken-language setting (`[a-z]{2,3}` or `auto`), audio length `lt5m|5-30m|30-90m|ge90m`, work seconds per audio second to 2 significant digits.
  - `tl` → `translation_runs`: up to 20 `engine:lines:speed` entries: `local:<local model id>.x<groups at once>|deepl|openai|gemini|claude|custom|mymemory`, subtitle line count `lt100|100-500|500-2000|ge2000`, seconds per line to 2 significant digits.
  - `lmf` → `local_model_failures`: up to 8 `model:code:count` entries: failed jobs with a `LOCAL_MODEL_*` code per local model id (the daily `failures` cannot be joined with a model).
  - `dl` → `downloads`: up to 12 `step-result:count` entries, first-run downloads: step `sm` (speech model), `np` (NVIDIA pack) or `lm` (local translation model), result `ok` or a short failure code (`ENOSPC`, `404`, `PACK_NETWORK`, ...).
  - `started` → `jobs_started`: jobs started since the previous ping; minus `ok` and the failures, the jobs that were stopped or left.
  - `est` → `estimate_hits`: `bucket:count,...` with bucket `(tr|tl)-(w10|w25|w50|early|late)`, how close the app's time estimates came: within that %, or more than 50 % off because the work was done earlier or later than said (2.6.6 and older: `over` for both). From 2.6.7 estimates under a minute are not counted.
  - `day`: only in the pings an install sends from 2.6.7 on when the app closes on its first day, with that day (UTC). Such a ping is added to the row of that day (also just after midnight; a day older than yesterday counts as today): counts are summed, lists are appended (a key can then appear twice, `/v1/stats` sums them) and the other fields take the newer value. `started=0` there means the app was closed without starting a job. Without `day` only the first ping of a day is stored.
    Example: `/v1/update?v=2.6.5&lang=ko&id=<uuid>&gpu=nvidia&vram=8&gfam=ada&sm=large-v3-turbo&te=local&ok=1&tr=large-v3-turbo:cuda:ja:5-30m:0.064&tl=local:mt3-30b-iq2:100-500:0.36&est=tr-w25:1&lmf=mt3-30b-iq2:LOCAL_MODEL_LOAD:1&dl=sm-ok:1,lm-ENOSPC:1&started=2` (the app URL-encodes `:` and `,`). Pings without these fields, from older versions, are stored as before with NULL there.
- `GET /v1/stats?from=YYYY-MM-DD&to=YYYY-MM-DD` with `Authorization: Bearer <STATS_TOKEN>` returns active installs per day and in the range, versions, and per install (its latest day in the range) the interface language, graphics card (`nvidia-6` = NVIDIA with a 6 GB step, `nvidia-blackwell-16` with its family), translation engine, speech model and local translation model, plus succeeded jobs and failures per code, and over all rows in the range `transcriptionRuns` (per `model:device:lang:length` the number of runs and the median work seconds per audio second), `translationRuns` (per `engine:lines`, `local:<model>:lines` for local, runs and median seconds per line) `estimates` (summed counts per bucket) `localModelFailures` (per `model:code`), `downloads` (per `step-result`) and `jobs.started` (default: the last 30 days).

- `POST /v1/report` with `{ "id": <install-id>, "version", "os", "payload": {...} }` stores an error report the user chose to send (table `reports`). Needs the `REPORT_SALT` secret: without it the endpoint answers 503 instead of limiting on the client-chosen id alone.
  - `Content-Type: application/json` only (anything else: 415). A web page cannot send that without a CORS preflight, which the worker never answers, so browsers on other sites cannot use up the quota.
  - Body at most 32 KB (checked by `Content-Length` first, then by the bytes actually read; larger: 413). The JSON must match the schema exactly: `payload` may hold only `appVersion, os, cpu, ram, gpu, errorCode, error, reason` (bounded strings), `engine {speechModel, translation, device}` and `log` (at most 200 lines of at most 500 characters). Unknown fields anywhere: 400.
  - Limits (all answer 429), checked cheapest first: 5 per UTC hour and 20 per UTC day per client IP (IPv6: per /64 prefix), 10 per day per install id, then 300 reports and 8 MB of stored payload per UTC day in total. Each limit is a counter row in `report_counters` (no counting of report rows); the counters and the report row are written in one `DB.batch()` transaction, so parallel requests cannot get past a cap. A counter stops being written once it is over its limit.
  - The client IP (`CF-Connecting-IP`, IPv6 reduced to its /64) is kept only as `HMAC-SHA256(REPORT_SALT, ip)` in the counter tables, never raw, and those rows are deleted two days after the start of the hour or day they count (the hourly cleanup removes them within the following hour). The report row itself holds no IP value. Each report carries the random install id, the same one as the daily ping, so a report can be matched to that install's usage rows.
  - The same normalized report again within 24 hours is answered `200 {"ok": true, "duplicate": true}` and not stored.
  - Reports older than 30 days are deleted by the hourly cron (`[triggers] crons` in `wrangler.toml`) and while a new report is written; a failing cleanup is logged.
  - Read reports with `npx wrangler d1 execute wst-usage --remote --command "SELECT created_at, app_version, os, payload FROM reports ORDER BY id DESC LIMIT 20"`.
- The daily ping (`GET /v1/update`) also works for clients that send only `v, lang, id`. With `REPORT_SALT` set it also reads the client IP to count pings per IP (hashed the same way, IPv6 by /64, table `ping_ip_days`, one upsert per ping) and stops counting after 50 a day per IP; the release answer is still returned. Installs behind a shared NAT, a corporate network or carrier-grade NAT are therefore undercounted beyond 50 per IP per day. Without `REPORT_SALT` there is no per-IP ping limit at all: anyone can add rows to `daily_installs` with random install ids, so set the secret on every deployment.

If the worker fails, the app asks the GitHub API directly and sends no id.

## Deploy

Requires a Cloudflare account. From this folder:

```sh
npx wrangler login
npx wrangler d1 create wst-usage            # paste the printed database_id into wrangler.toml
npx wrangler d1 migrations apply wst-usage --remote   # 0001 daily installs, 0002 reports, 0003 usage fields, 0004 report limits, 0005 report counters, 0006 minimal usage, 0007 usage details
npx wrangler d1 migrations list wst-usage --remote    # check that none is left before deploying
npx wrangler secret put STATS_TOKEN         # a long random string
npx wrangler secret put REPORT_SALT         # another long random string; never change it casually (it keys the IP hashes)
npx wrangler deploy                         # prints https://wst-update.<subdomain>.workers.dev and registers the daily cron (03:23 UTC)
```

Apply the migrations before `wrangler deploy`: the new code writes columns and tables they add, and a failed ping insert is not visible.

Deploy the worker before releasing an app that sends something new. An older worker ignores `day` and keeps only the first ping of a day, while the app takes the sent numbers off its counters; and it stores the whole `est` as NULL when it holds `early` or `late`.

`UPDATE_ENDPOINT` in `src/main/ipc/settings.js` must match the deployed URL (no trailing slash).

Local test without an account: `npx wrangler d1 migrations apply wst-usage --local`, then `npx wrangler dev` with `STATS_TOKEN=test` in a `.dev.vars` file.

Read the numbers:

```sh
curl -H "Authorization: Bearer $STATS_TOKEN" "https://wst-update.<subdomain>.workers.dev/v1/stats?from=2026-12-01&to=2026-12-31"
```
