# MockDesk API contract (server ⇄ client)

Base: `/api`, JSON in/out, auth via httpOnly cookie `sid`. Errors: `{ "error": "message" }` with proper HTTP status.
The server is the single source of truth for time and scoring. Correct answers and explanations are NEVER sent
before an attempt is submitted, and questions of a segment are only sent while that segment is open.

## Auth / profile
- `POST /auth/register` `{name,email,password}` (password ≥ 8) → 201 `{user}` + cookie
- `POST /auth/otp/request` `{channel:'email'|'sms', identifier}` → `{ok, channel, to (masked), resendIn:30, expiresIn:600}`. Mobile numbers are normalised to E.164 (a bare 10-digit Indian number becomes +91…). Errors: 400 invalid input, 429 `COOLDOWN` (30 s between codes) or `HOURLY` (5 per hour per email/number), 502/503 delivery failed or not configured.
- `POST /auth/otp/verify` `{channel, identifier, code}` → `{user, isNew}` + cookie. Codes are 6 digits, valid 10 minutes, single use, hashed at rest; 5 wrong tries lock the code (429 `LOCKED`); expired or missing → 400 `EXPIRED`. An unknown email or number creates an account (default name from the email, or "Student").
- `POST /auth/login` `{email,password}` → `{user}` + cookie · `POST /auth/logout` → `{ok:true}`
- `GET /me` → `{user}` (401 if not signed in) · `PATCH /me` `{name?, targetScore?, examDate?}` → `{user}`
- `user` = `{id,name,email,phone,targetScore,examDate,createdAt}` (`email` or `phone` can be null for OTP-only accounts)

## Health
- `GET /health` (public) → `{ ok:true, exam, mocks:n }` — `mocks` is the number of mocks currently listed to students.

## Catalogue
- `GET /config` (public) → `{ exam, sections:{key:{name,short,questions,marksPerQuestion,negativeMarks,qualifying?,qualifyingMarks?}}, scoredMarks, segments:[{id,sections,minutes}], instructions:[...], lowTimeWarningSeconds, autosaveMs }` — straight from config/exam.config.js (+ `instructions` array from config).
- `GET /mocks` → `{ mocks:[{ id, number, name, difficulty, description, totalQuestions, totalMarks, totalMinutes (totals count scored sections only), qualifying:[{key,questions,maxMarks,qualifyingMarks}], sections:[{key,questions}], status:'not_attempted'|'in_progress'|'completed', inProgressAttemptId, attempts:n, best:{score,percentage}|null, last:{attemptId,score,percentage,submittedAt}|null }] }` (only mocks whose question bank passes validation are listed as available).

## Attempt lifecycle
- `POST /mocks/:mockId/start` → resumes the user's in-progress attempt, otherwise creates one → `{attemptId, resumed:boolean}`
- `GET /attempts/:id` (owner only). If in progress → `{ status:'in_progress', attempt: AttemptState }`; if submitted → `{ status:'submitted' }`.
  Lazy expiry: before answering, the server advances any segment whose time has run out (auto-submit of segment, and of the attempt if it was the last).
  `AttemptState = { id, mockId, mockName, difficulty, segmentIndex, segments:[{id,sections,minutes,state:'locked'|'open'|'upcoming'}], segmentEndsAt (ISO), serverNow (ISO), questions:[PublicQuestion] (open segment only), responses:{[qid]:{selected:int|null, marked:bool, visited:bool, timeMs:int}}, lastQid }`
  `PublicQuestion = { id, section, index, text, options[4], passage|null, passageId|null, table|null, marks, negativeMarks }`
- `PUT /attempts/:id/responses` `{ responses:{[qid]:{selected,marked,visited,timeMs}}, lastQid }` — merge-save for questions of the OPEN segment only (others ignored). 409 `{error, code:'SEGMENT_EXPIRED'}` if the segment already ended (response includes fresh state fetch hint). Returns `{ok:true, serverNow}`.
- `POST /attempts/:id/segment/submit` `{responses?}` — saves any given responses, locks the current segment, opens the next (or finalises on the last segment) → `{ status:'in_progress'|'submitted', attempt?:AttemptState }`
- `POST /attempts/:id/submit` `{responses?}` — finalise the whole attempt now (all remaining segments are closed with no answers) → `{status:'submitted'}`
- Server rules: `segmentEndsAt = segmentStart + minutes*60s`; a 5 s grace for late saves; marks = correct×marksPerQuestion − wrong×negativeMarks (config); `selected` outside 0..3 is rejected.

## Results (submitted attempts only; 409 otherwise)
- `GET /attempts/:id/result` → also returns `compare` (previous attempt of the same mock) and `community` (`{unlocked:false,users,needed:10}` until 10 students finish the mock, then rank, percentile, average and top score). Base shape:
```
{ attempt:{id,mockId,mockName,difficulty,startedAt,submittedAt,autoSubmitted:boolean},
  summary:{score,maxMarks,percentage,totalQuestions,correct,incorrect,unattempted,attempted,accuracy,timeTakenSec,avgTimePerQuestionSec,marked,qualified:true|false|null},  // scored sections only (Computer excluded)
  qualifying:[{key,name,short,score,maxMarks,qualifyingMarks,qualified,correct,incorrect,unattempted,accuracy,timeSec}],  // qualifying sections, reported apart from the total
  version:2,
  sections:[{key,name,short,total,attempted,correct,incorrect,unattempted,score,maxMarks,accuracy,timeSec}],
  topics:[{topic,section,total,correct,incorrect,unattempted,accuracy}],
  questions:[{ id,section,index,topic,subtopic,difficulty,text,passage,table,options,selected,correct,status:'correct'|'incorrect'|'unattempted',
               marked,qualifying:boolean,marksAwarded,timeSec,explanation,steps,shortcut,trap,revise,approach,wrongReasons,whyWrong (the wrongReasons entry for the selected option, or null) }] }
```
## History / dashboard
- `GET /attempts` → `{attempts:[{id,mockId,mockName,difficulty,status,startedAt,submittedAt,score,maxMarks,percentage,accuracy,qualified,timeTakenSec,sections:[{key,score,maxMarks,accuracy,attempted}]}]}` newest first.
- `GET /stats` → `{ attempted:n, completed:n, bestScore, avgPercentage, avgAccuracy, trend:[{attemptId,mockName,submittedAt,score,maxMarks,percentage,accuracy}], sections:[{key,name,short,avgPercentage,avgAccuracy,attempts}] (scored sections only), qualifying:{attempts,passed,avgMarks,bestMarks,maxMarks,qualifyingMarks,trend:[{mockName,score,qualified}]}|null, strongest:key|null, weakest:key|null, weakTopics:[{topic,section,accuracy,total}], activity:[ms timestamps of attempt starts, last 100 days] }`


## Environment variables
| variable | default | meaning |
|---|---|---|
| `PORT` | 3000 | HTTP port |
| `MOCKDESK_DB` | `data/mockdesk.db` | SQLite file (`:memory:` allowed) |
| `MOCKDESK_ALLOW_INCOMPLETE` | off | `1` lists mocks whose bank is not complete (preview/testing only) |
| `MOCKDESK_TIME_SCALE` | 1 | testing only: `0.02` makes a 30-minute section last 36 s |
| `SMTP_*`, `MAIL_FROM` | | email OTP delivery (see `.env.example`) |
| `SMS_PROVIDER`, `TWILIO_*`, `MSG91_*` | | mobile OTP delivery (`twilio` or `msg91`; see `.env.example`) |
| `NODE_ENV` | | `production` adds the `Secure` flag to the session cookie (use behind HTTPS) |

### GET /api/attempts/:id/report.pdf
Downloads the result, analysis and solutions of a submitted attempt as a PDF (`Content-Disposition: attachment`). `?scope=all` includes solutions for every question; the default covers wrong and skipped questions. 404 for another user's attempt, 409 if not submitted.


## v7 additions
Student: `GET /referral`, `GET /announcements`, `POST /announcements/:id/dismiss|click`, `GET /inbox`, `POST /inbox/read`, `GET|PATCH /notifications/prefs`, `GET /push/key`, `POST /push/subscribe|unsubscribe`, `GET /practice/overview`, `POST /practice {size, dryRun}`, `POST /batches/join {code}`, `GET /my/batches`, `POST /batches/:id/leave`. Public: `GET /unsubscribe?u&t`. `POST /auth/register` and `/auth/otp/verify` accept `ref`.
Teacher: `GET /teacher/overview` (totals, attention, top, recent, activity, weakTopics, batches), `GET /teacher/batches`, `/teacher/batches/:id`, `/teacher/batches/:id/students/:uid`, `/teacher/batches/:id/export.csv`.
Admin: `/admin/announcements` (CRUD, `/audience`, `/:id/end`, `/:id/duplicate`), `/admin/notifications` (`GET`, `PUT /config`, `POST /run`, `POST /test`), `/admin/referrals` (`GET`, `PUT /settings`), `/admin/batches` (CRUD, teachers, students), `/admin/quality`.

## Notebook, live windows and exams
Student: `GET /notebook?tab=mistakes|bookmarks&section&topic&offset`, `GET /bookmarks/ids`, `PUT /bookmarks/:questionId {attemptId, note?}`, `DELETE /bookmarks/:questionId`, `GET /mocks/:id/live` (window, your rank after close, top 10), `POST /practice {source: "mistakes"|"bookmarks", size}`. `GET /mocks` items now carry `examId, kind, paperYear, paperLabel, live, upcoming, segments, cfg`; `GET /config` carries `exams` and `patterns`. Starting a live mock before it opens returns 403 `NOT_OPEN`.

Admin: `GET|POST /admin/exams`, `PUT|PATCH|DELETE /admin/exams/:id`. `POST /admin/mocks` and `/admin/mocks/build` accept `examId`; `PATCH /admin/mocks/:id` accepts `examId, kind, paperYear, paperLabel, liveUntil`.

## v9 additions
Student: `GET /api/fixes` (public corrections); `GET/PUT /api/attempts/:id/errors` (reason tags); `GET /api/errors/summary`. Result adds `segments`, `expected`, `teacherNotes`; live info adds `integrity`, `removedCount`; attempt state and `/config` exams carry `interface {style, calculator}`.
Teacher: `GET/POST /api/teacher/students/:uid/notes` (`{attemptId, note}`), `DELETE /api/teacher/notes/:id`.
Admin: `GET /api/admin/cohorts`, `POST /api/admin/cohorts/nudge` (`{segment,title,body,link}`), `GET /api/admin/alerts`, `POST /api/admin/alerts/:qid/dismiss`; `PATCH /api/admin/integrity/:id` accepts `excluded`; `PUT /api/admin/questions/:qid` accepts `publicNote` and returns `{rescored, keyChanged}`.

## v10 additions
- `GET /api/r/:id/:sig`, `GET /api/o/:id/:sig.gif` – tracked click/open for notifications.
- `GET /api/inbox?category&unread&before&limit`, `POST /api/inbox/read` {keys|category}, `POST /api/inbox/unread`, `POST /api/inbox/n/:id/click`, `DELETE /api/inbox/n/:id`.
- `PATCH /api/notifications/prefs` now accepts `whatsapp`, `digest`, `events`.
- `GET/POST /api/share-links`, `DELETE /api/share-links/:id`; public `GET /api/public/progress/:token` (404 invalid, 410 expired).
- Admin: `GET/POST /api/admin/messages`, `GET /messages/preview`, `GET /messages/:id`, `POST /messages/:id/cancel`, `POST /messages/test`.
- Admin content: `POST /admin/import/parse`, `GET /admin/duplicates`, `POST /admin/duplicates/ignore`, `POST /admin/questions/similar`, `GET /admin/drafts`, `POST /admin/questions/:qid/draft`, `POST /admin/drafts/batch`, `POST /admin/drafts/:qid/approve|reject`.
- Env: `WHATSAPP_*`, `TWILIO_*`, `ANTHROPIC_API_KEY`, `MOCKDESK_AI_MODEL`, `MOCKDESK_PUBLIC_URL`.

## v11 additions
- Permissions: staff (`role=editor`) carry `perms` (`content` always, plus `students`, `messages`, `accounts`, `data`, `contacts`). `PATCH /admin/users/:id` accepts `perms` (admin only). Forbidden calls return 403 `{code:'NO_PERMISSION', need}`.
- Removed in v22: `/admin/anomalies*` (Copy check).
- `POST /admin/students/import/preview` and `POST /admin/students/import` `{csv, batchId, invite}`.
- `GET /admin/backups`, `PUT /admin/backups/config`, `POST /admin/backups`, `GET|DELETE /admin/backups/:name` (admin only).
- `GET /admin/export` and `GET /admin/export/:kind` (students, results, answers, questions, audit).
- Header `X-Device-Id` on requests; stored on attempts at start.

## v12 (admin only)
- `GET|PUT /admin/controls` maintenance `{mode, message}`, signups `{open, domains, message}`, features, blockedIps.
- `GET /admin/security?only=failed`, `POST /admin/security/sign-out-all {who:'students'|'everyone'}`, `POST /admin/security/clear-log`.
- `GET /admin/monitor?minutes`, `POST /admin/monitor/reset`.
- `GET /admin/jobs`, `POST /admin/jobs/:name/run`, `PUT /admin/jobs/:name {paused}`.
- `GET /admin/integrations`, `POST /admin/integrations/test-email {to}`.
- `GET /admin/attention`, `POST /admin/users/bulk {ids, action: suspend|activate|sign-out}`.
- `GET /admin/config/export`, `POST /admin/config/import`.
- Students get `503 {code:'MAINTENANCE'}` or `403 {code:'FEATURE_OFF'}`; `/public/site` includes `maintenance`, `maintenanceMessage`, `signupsOpen`, `features`.

## v14 (admin only)
- `GET /admin/credentials` groups and fields (secrets show only a hint). `PUT /admin/credentials {values, clear}`. `POST /admin/credentials/test/:group {to}` for email, sms, whatsapp, ai.
- `/admin/site` limits now include `sessionDays, sessionHours, otpMinutes, otpPerHour, otpMaxWrong, minPassword`; `/public/site` includes `minPassword`.


## v18 admin endpoints

All under `/api/admin`, admin only unless noted.

- `GET /server/info`, `POST /server/restart {confirm:"restart"}`
- `GET /server/db`, `POST /server/db/optimize`, `POST /server/db/check`
- `GET /server/logs?level=&q=&limit=`, `GET /server/logs.txt`, `DELETE /server/logs`
- `POST /backups/:name/restore {confirm:"restore"}` (staged until restart), `DELETE /server/restore`
- `GET /calendar` (staff with the content permission): `{events, unscheduled}`
- `GET /users/:id/export`, `POST /users/:id/erase {confirm}`, `GET /users/:id/sessions`, `DELETE /users/:id/sessions/:sid`
- `POST /users/:id/view-as`: starts a read-only session for a student. `POST /api/view-as/exit` (any signed-in view session) returns to the admin.
- `POST /users/bulk` actions: `suspend`, `activate`, `sign-out`, `add-to-batch`, `remove-from-batch` (`batchId`), `message` (`title`, `body`), `set-target` (`target`)
- Support inbox (staff with the support permission): `GET /tickets?status=open|answered|closed&q=&mine=1`, `GET /tickets/:id`, `POST /tickets/:id/reply {body, note?, close?}`, `PATCH /tickets/:id {status?, priority?, assignedTo?}`

Student side: `GET /support`, `POST /support {subject, category, body}`, `GET /support/:id`, `POST /support/:id/reply`, `POST /support/:id/close`, `POST /support/:id/rate {rating}`.

## v19 endpoints
Admin: `GET /admin/alert-center[?all=1]`, `GET /admin/alert-center/summary`, `POST /admin/alert-center/check`, `POST /admin/alert-center/read {id|'all'}`, `POST /admin/alert-center/:id/snooze {hours}`, `PUT /admin/alert-center/prefs`, `POST /admin/alert-center/test`, `GET|PUT /admin/auto-build`, `POST /admin/auto-build/run`, `GET /admin/assignments`.
Teacher: `GET|POST /teacher/assignments`, `GET /teacher/assignments/:id`, `POST /teacher/assignments/:id/remind`. Student: `GET /my/assignments`.

## v20 endpoints
Admin only: `GET /admin/team`, `GET /admin/team/:id`, `POST /admin/team/:id/lock {reason}`, `POST /admin/team/:id/unlock`, `POST /admin/team/:id/signout`, `POST /admin/team/lock-all`. `PUT /admin/site` accepts `logoUrl`, `accent`, `footerText`; `GET /public/site` returns them.


## v21 endpoints
Student: `GET/POST /attempts/:id/tips`, `POST /tips/:id/vote`, `POST /tips/:id/report`, `DELETE /tips/:id`. The `GET /attempts/:id/result` response now includes `stamina`.
Teacher: `GET/POST /teacher/tips`, `POST /teacher/tips/:id/verify`, `DELETE /teacher/tips/:id`, `GET /teacher/tips/mocks`, `GET /teacher/tips/mocks/:id/questions`.
Admin: `GET /admin/tips`, `PUT /admin/tips/config`, `POST /admin/tips/:id/{hide|unhide|verify|delete}`.
Admin load test: `GET /admin/loadtest`, `POST /admin/loadtest/start` (body needs `confirm:"start"`), `POST /admin/loadtest/stop`, `DELETE /admin/loadtest/history`.
Admin help: `GET /admin/help`, `POST /admin/help/ask`, `GET /admin/help/topic/:id`, `GET /admin/help/area/:name`, `GET /admin/help/page?path=`, `POST /admin/help/feedback`, `GET /admin/help/gaps`, `DELETE /admin/help/history`.

Load test additions: `GET /admin/loadtest/report/:id`, `PUT /admin/loadtest/report/:id` (label, note, pinned), `DELETE /admin/loadtest/report/:id`, `GET /admin/loadtest/compare?a=&b=`, `GET/POST /admin/loadtest/presets`, `DELETE /admin/loadtest/presets/:id`. `POST /admin/loadtest/start` also accepts `pattern` (steady|spike|ramp), `rampSec`, `jitter`, `saveSize`, `markPct`, `pollPct`, `resultPct`, `submitSpreadPct`, `errStopPct`, `label`, `note`. `DELETE /admin/loadtest/history` keeps pinned results.

`POST /admin/loadtest/start` also accepts `browsers`, `browsePerMin`, `browserPerMin`, `reviewPct`, `pdfPct`, `pages` (keys from the `pages` list returned by `GET /admin/loadtest`) and `custom` (`[{path, perMin}]`, max 6, GET only).

### v22
- `GET /admin/administrators` (people, invites, rules, presets, counts), `POST /admin/administrators/invite {contact, role, perms|preset}`, `DELETE /admin/administrators/invites/:id`, `PUT /admin/administrators/:id {role, perms, preset, name}`, `DELETE /admin/administrators/:id`, `PUT /admin/administrators-config`, `POST /admin/administrators-lock-inactive`.
- `GET /admin/help/checks` (tone-coded quick checks), `GET /admin/help/pages?q` (page finder).

### v24
- Teacher: `GET /teacher/batch-health`, `POST /teacher/batch-health/nudge {batchId, userIds, message?}`, `GET /teacher/desk?status=open|answered|closed|all`, `POST /teacher/desk/:id/answer {answer, share}`, `POST /teacher/desk/:id/close`.
- Admin: the same under `/admin/batch-health` and `/admin/desk`, plus `GET /admin/certificates?q&page`, `PUT /admin/certificates-config`, `POST /admin/certificates/issue {contact, title, detail}`, `POST /admin/certificates/:code/revoke {undo}`, `GET|PUT /admin/mock-reminders`.
- Student: `GET /attempts/:id/desk`, `POST /attempts/:id/desk {questionId, text}`, `GET /my/certificates` (issues anything newly earned).
- Public: `GET /public/certificate/:code` (name, title, date, valid; no contact details).

Load test v25: `POST /admin/loadtest/preflight` (same body as start; returns `blockers`, `warnings`, `est`), `GET /admin/loadtest/live` (light poll of the running test), `POST /admin/loadtest/signin-bench` (`count`). `start` also accepts `pattern` steps|waves, `stepCount`, `warmupSec`, `integrityPerMin`, `homePerMin`, `sectionMoves`, `sectionAtPct`, `targets`, and custom requests with `method`/`body`.

Help v26: `POST /admin/help/ask` now also returns `data` (`kind` profile|list|stats, `title`, `summary`, `stats`, `table`, `go`, `follow`) for data questions; `GET /admin/help/suggest?q=` returns type-ahead items.

Load test v28: `GET/PUT /admin/loadtest/limits` (PUT `{reset:true}` restores defaults; 409 while a test runs), `PUT /admin/loadtest/baseline {id}`, `GET /admin/loadtest/report/:id/csv`. `GET /admin/loadtest/report/:id` returns `{report, baselineId, vsBaseline}`; `GET /admin/loadtest` includes `baselineId` and `info.ceil`, `info.real`; `/live` adds `totals`, `errors`, `setupPct`. Config gains `timeoutSec`.

### v30
- `GET /admin/abuse` (summary, addresses, events, `yourIp`), `PUT /admin/abuse/config` (`{reset:true}` restores defaults), `POST /admin/abuse/block {ip, minutes, reason}` (`minutes` 0 = until removed; own and trusted addresses refused), `POST /admin/abuse/unblock {ip}`.
- Limited requests: 429 `{code:'RATE_LIMITED'}` with `Retry-After`. Blocked: 403 `{code:'BLOCKED'}`. `/admin/*` is counted, never throttled.
- `GET /admin/quality?grade=good|fair|poor&sort=worst|score|best` adds `grades`, `avgScore`, `mockScores`, `sectionScores`; each question has `score`, `grade`, `scoreParts`, `disc`, `early`.
- `GET /admin/server/info` returns `changelog` (latest 30 versions with tagged items) and `changelogTotal`.

### v31 load test
- `POST /admin/loadtest/start` accepts `focus`: `exam` (default), `results`, `signin`, `browse`, `practice`, `staff`, `mixed`. For `signin`, `browse`, `practice` and `staff`, `users` means people on the site and no mock is needed. New fields `signinPerMin`, `staff` (0 to 300) and `staffPerMin`.
- Reports gain `focus`, `people`, `areas` (status card per tested part), `simple` (`level`, `title`, `text`, `room`, `numbers`, `fixes`) and `admin` (staff page timings). Kind `login` and kinds `staff:<path>` appear in `kinds`.

### v32
- Load test reports gain `scoreWhy` (`score`, `band`, `mean`, `caps`, `small`, `parts`) and `scoreV: 2`. `score` is the Readiness score (0 to 100). Older reports are rescored when read.

### v33 laptop load test
- `POST /admin/loadtest/remote {test: signin|browse|both, people (1-500), seconds (20-300), base}` returns the script (`script`, `filename`, `expiresAt`). `GET /admin/loadtest/remote` returns `state` (`idle`, `waiting`, `running`, `done`, `expired`) and `reportId`. `DELETE /admin/loadtest/remote` cancels.
- Key-protected, used by the script: `POST /api/lt/join {key}` creates temporary accounts and returns sessions and page paths; `POST /api/lt/finish {key, result}` saves the report and removes the accounts. The key is single-use and valid for one hour. The key header `x-loadtest` bypasses the per-IP limits for that run only.
- Reports from a laptop carry `remote: {from, os, node, rttMs}`.
- Reminder settings are `reminders` in `/admin/settings`; v34 adds `reminders.daily { enabled, hour, whatsapp, email }` (the Daily brief; notification kind `daily`).
- `GET/PUT /admin/controls` now also carry `featureBatches` (`{ key: [batchId] }`) and the GET adds `batches`. `/me` returns `user.features` (`{ key: true|false }`) for the signed-in student. A blocked request returns 403 `FEATURE_OFF`.
- `GET /admin/administrators` adds `roles` (with `members`) and returns custom roles inside `presets` (`custom: true`). `PUT /admin/administrators-roles { roles: [{ key?, label, note?, perms }] }` replaces the list (admin only) and returns `updated` and `detached` counts. `POST /admin/administrators/invite` and `PUT /admin/administrators/:id` accept `preset: 'r_<name>'`.
- `GET/PUT /admin/site` now carry `site.theme` (`{ radius: sharp|soft|round, font: system|serif|rounded|mono, scale: normal|large, mode: auto|light|dark }`); `/public/site` returns `theme`. `GET /admin/wording` lists messages with placeholders and current text; `PUT /admin/wording { wording: { key: { title, body } } }` saves the overrides (unknown placeholders return 400).
- Institutes: `GET /admin/context`; `GET/POST /admin/institutes`, `PUT/DELETE /admin/institutes/:id`, `POST /admin/institutes/:id/staff { contact, role: admin|editor }`, `DELETE /admin/institutes/:id/staff/:uid`, `PUT /admin/institutes/mocks/:mockId { institutes: [ids] }` (platform admins only). The app sends `X-Institute: <slug>` (or the request's Host is matched to an institute's address) and platform admins may send `X-Institute-Scope: <id>`. `/public/site` returns the institute's branding and `institute`; `/me` returns `user.instituteId`, `instituteSlug`, `scopeInstitute`. A scoped staff member gets 403 `PLATFORM_ONLY` outside their pages.

## v39
- `site.theme` gains `examLook: clean|hall` (`GET/PUT /admin/site`, `/public/site`). Default `clean`. No other API change.

## v40
- No new endpoints. The progress card uses `GET /attempts` and `GET /referral`; the numbers are worked out in the browser (`src/lib/progressFacts.js`).

## v43
- `GET /admin/side` returns `{ online, inTest, newToday }`. Online means a student seen in the last 5 minutes; newToday is sign-ups in the last 24 hours. Institute staff get their own institute's numbers. Allowed for any staff with the content permission.
