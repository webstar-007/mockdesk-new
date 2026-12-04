# Admin dashboard

Open `/admin` while signed in as an admin (an "Admin" link appears in the top bar).

## Becoming an admin
- The first admin: `admin@gmail.com` is built in (see `DEFAULT_ADMINS` in `server/lib/admins.js`). Sign up with it, and keep it private until you do. To add others, put an email or mobile number in `admins.txt`, one per line, before you deploy (or set `MOCKDESK_ADMIN_EMAILS`). Whoever signs up with it becomes an admin.
- After that, manage people in the console: Users > the user > Change role (admin, staff, teacher or student). Staff roles can be limited to the tools you tick.
- Admins can also change the site name, contact details, limits and time zone in Settings > Site configuration. No file editing is needed.

## Admin accounts are separate from student accounts
- An admin only sees the admin console. Student pages (home, profile, toolkit, tests) redirect to `/admin`, the student top bar is not shown, and the student API returns 403 for admins.
- Admins are not counted in student totals, funnels or leaderboards.
- Use a separate email for the admin account. To preview a mock as a student, use a normal student account (publish the mock, or keep it as a draft and test after publishing).

## Pages
| Page | What you can do |
|---|---|
| Overview | Totals, new students, live tests, 30-day charts, popular mocks, recent activity, questions most students get wrong |
| Users | Search, filter, sort, export CSV. Open a user for score trend, section and topic strengths, all attempts; rename, suspend, sign out everywhere, set a password, change role, delete |
| Attempts | All attempts with filters (mock, status, dates, score range), CSV export. Open one to see every answer, time per question and explanation |
| Mocks | Create (empty or copy of another), difficulty tag plus free tags, description, order, schedule, draft / published / archived. Builder: add, edit, delete, drag to reorder, copy a question to another mock, import CSV, validation checks, leaderboard |
| Question editor | Section, difficulty, topic, tags, passage, data table, question image, SVG figure, four options each with text and/or an image, correct answer, why-wrong notes, explanation, steps, shortcut, trap, solution image, custom marks, live student preview |
| Question bank | Every question across mocks with real % correct and average time; filter by too hard, too easy or slow |
| Analytics | Score distribution, signup funnel, daily trends, weakest and strongest topics, hardest, easiest and slowest questions, completion per mock |
| Reports | Questions students flagged from the review screen; open the question to fix it, then resolve |
| Settings | Site name, contact and home page text, limits and time zone, administrators, the exam pattern, the audit log |
| Announcements, Notifications, Referrals, Batches, Question quality | See "Growth and coaching tools" below |

## Newer tools
- **Preview as student** (mock builder): the home card, the instructions and the real exam screen with palette and timers. Nothing is saved or counted. Tick "Show correct answers" to check your keys.
- **Question bank**: add questions without a mock (they go to the question pool), see when and by whom each was added, filter by date added, select many and add them to a mock, tag, set difficulty or delete in one go. In a mock, use "Add from question bank".
- **Correct answer**: in the question editor, Options tab, tick "Correct answer" under the right option. A question cannot be saved until one is chosen.
- **Search** (Ctrl+K), **Live tests** (who is taking a test right now), **student segments** on the Users page (new, never tested, inactive 7+ days, top performers, struggling), and a **database backup** download in Settings.

## Editors, Integrity, Builder, Coverage and System

**Editor role.** An editor can only work on content: Mocks, Question bank, Coverage and Reports (student names and emails are hidden). Editors cannot see students, attempts, analytics, settings or the audit log. Make someone an editor in `admins.txt` with `email editor` (or `editor: email`), or from Users > open a person > Change role.

**Integrity.** Lists attempts that look unusual: leaving the test (4+ times is medium, 10+ high), leaving fullscreen 3+ times, answering 30+ questions faster than 10 s each, 90%+ correct at under 20 s per question, and 3+ accounts on one network address. A flag is a reason to look, not proof. Use *Mark reviewed* to hide a checked attempt. Data is collected only for attempts started after this version is installed. Behind a proxy or load balancer set `MOCKDESK_TRUST_PROXY=1` so network addresses are the students', not the proxy's.

**Build from the bank.** Mocks > Build from bank. Choose how many questions per section and difficulty (the exam pattern button fills 30/30/45/25/20), preview, then create a draft. Picks are random and spread across topics. Questions from the bank move into the new mock; questions taken from other mocks are copied. If there are not enough questions you see exactly which section/difficulty is short and can create the draft anyway.

**Coverage.** Per section and topic: questions in the bank, in mocks, in published mocks, difficulty mix and gaps (thin or low). Use it to decide what to write next.

**System.** Uptime, database and disk size, memory, last backup, sign-in code setup, HTTPS, recent server errors and a database check. Orange items need attention before real students use the site.

## Ask your data, doubt help and plain summaries

**Ask your data.** Admin > Ask your data. Type a question in plain English, such as "How did Mock 3 go?", "Which mock is the hardest?", "Top 5 students this week", "How is Priya Sharma doing?", "What are the weakest topics in maths?", "How many new students today?", "Who is taking a test right now?" or "Which questions are students getting wrong most?". It understands mock numbers, student names or emails, sections and times like today, this week and this month. Answers are calculated from your database, so nothing is guessed. If it does not understand, it says so and shows examples. Editors cannot use it.

**Doubt help for students.** After finishing a test, each question in Review has "Ask about this question". It is free and rule based: it answers from the question's own explanation, steps, shortcut, common mistake and notes, and it only talks about that question. Limits and locks:
- Off for any student who has a test running, and never available before submitting.
- 20 questions per hour and 80 per day per student (change with `MOCKDESK_DOUBT_PER_HOUR` and `MOCKDESK_DOUBT_PER_DAY`).
- Switch it off per mock: Mocks > open a mock > Settings > "Let students use doubt help". Turn it off while the mock is a live test, then back on.
- `MOCKDESK_DOUBT_CHAT=off` switches it off for everyone.
Better explanations make better answers, so keep the explanation, steps and shortcut fields filled in. An AI model can be added later behind the same screen.

**Plain-language summary.** Every result page starts with "Your result in plain words": the score against the student's target, strongest and weakest section, topics to fix, time habits, change since the last attempt and up to three next steps.

## Growth and coaching tools

**Announcements.** Admin > Announcements replaces the old single banner. Each message has an optional title, a style (information, good news, warning, urgent), an audience (everyone, new students, students who never started a mock, students inactive for 7 days, or one batch), an optional button link, a start and end time, pin-to-top and "students can close it". It shows as a banner and in the student's bell. Each message shows how many students saw it, clicked it and closed it. You can also send it once as a push or email when it goes live. Drafts, scheduling, duplicate and end-now are built in.

**Notifications and reminders.** Admin > Notifications. The server checks every 10 minutes and sends three kinds of reminder: "you haven't practised in N days", a nudge for new students who have not started a mock, and "Mock X opens tomorrow at 10:00 AM" (uses each mock's "Available from" time). Nobody gets the same reminder twice, a weekly limit and quiet hours apply, and students can turn email or push off in their profile (emails carry an unsubscribe link). Push is free but only works when the site is opened over https. Email needs the same SMTP settings as email sign-in codes plus `MOCKDESK_PUBLIC_URL` (your site address); it costs about $0.10 per 1,000 emails, and the page shows a running estimate. `MOCKDESK_EMAIL_DAILY_CAP` (default 2000) stops a runaway send. `MOCKDESK_TZ` (default Asia/Kolkata) sets the clock for quiet hours. `MOCKDESK_SCHEDULER=off` turns the background sender off. Optional: `MOCKDESK_VAPID_PUBLIC` and `MOCKDESK_VAPID_PRIVATE` fix the push keys; otherwise they are generated once and stored.

**Referrals.** Admin > Referrals. Every student has an invite code and link in their profile. A friend who signs up with it and finishes a first mock (at least 5 questions answered) gets a reward, and so does the inviter (for every N friends, set on the page). The reward is a locked mock: open any mock > Settings > tick "Referral reward". It stays locked until its release date, or forever if it has none, and students open it early by inviting a friend.

**Practice sets.** Students tap "Build my practice set" on the dashboard (10, 20 or 30 questions). It uses their weak topics, prefers unseen questions, and draws from the question bank and mocks they have already finished, never from a mock they have not taken. Practice attempts are labelled practice and never count in averages, leaderboards, rank, "previous attempt" comparisons or admin statistics. Default limit is 5 per student per day (`MOCKDESK_PRACTICE_PER_DAY`).

**Question quality.** Admin > Question quality (editors can use it too). For each question with enough attempts: percentage right, wrong and skipped, average time against the section average, and how students split across options A to D. It flags: answer key may be wrong (a wrong option beat the key), ambiguous (two options each drew 30% or more), reported by students, harder or easier than its tag, often skipped, slow, and no explanation. "Open to fix" jumps to the question.

**Batches.** Admin > Batches. Create a batch (for example a coaching centre's class), add a teacher by email or mobile number (this makes the account a teacher), and add students by pasting emails or numbers, or share the join code or link (`/?batch=CODE`). Students can also enter the code in their profile, and can leave at any time. A teacher signs in and sees only the Teacher view. The dashboard shows totals across all their batches, a 14-day activity chart, recent submissions, a Needs attention list (inactive students, sharp score drops, low averages), top performers, weakest topics and a card per batch. Each batch page adds a score-spread chart, mock averages, and a student table with trend lines and filters (All, At risk, Inactive, Top). Each student page shows a score trend, focus areas, results and notes. A CSV download is available per batch. Teachers cannot take mocks or reach other batches or the admin console. Use a separate email for a teacher.

**Share cards.** After a result, "Share score" draws a picture in the student's browser ("I scored 212/390 on Mock 2") with the site link and their invite code, ready for WhatsApp or an Instagram story. It costs the server nothing.

## Rules worth knowing
- Students only see **published** mocks. Publishing is blocked until validation passes (sections full, one correct answer, no duplicates).
- Attempts keep a snapshot of their questions, so editing a mock never changes past results.
- A mock that has attempts is archived instead of deleted.
- Images are stored in `data/uploads` (override with `MOCKDESK_UPLOADS`). PNG, JPG, WebP or GIF up to 4 MB, checked by file signature.
- Role changes and deletions ask you to type the user's email to confirm.
- Question CSV columns: section, difficulty, topic, subtopic, tags (`;` separated), question, option_a..option_d, correct (A to D), explanation, steps (`|` separated), shortcut, trap, revise, passage. The editor has a template download.
- The API behind this is under `/api/admin/*` (admin role required, checked on the server).

## Exams, previous-year papers and live windows
- **Exams** (sidebar): create an exam from the SSC CHSL or Bank Prelims template or from scratch. Choose sectional timers or one overall timer, marks, negative marks and qualifying sections. Pick an existing subject to reuse its question bank. Hide an exam to remove its tab; delete it only when it has no mocks. After students attempt a mock, marks and timings are locked.
- **Mocks**: choose the exam when creating a mock or using "Build from bank". In Settings choose the type (mock or previous-year paper) and optionally a live window.
- **Live window**: needs "Available from". Students can start any time until the closing time; only the first finished attempt counts for rank; ranks appear after closing. The leaderboard page shows the top 10 with names shortened.
- New exams ship with no questions. Add them through the bank, CSV import or the builder.

## Cohorts, alerts, corrections and exam screens (v9)
- **Cohorts**: funnel from signup to 5 finished tests, weekly cohorts, and four win-back groups. "Send a nudge" edits the message and sends an in-app notice and push, at most one per student per day.
- **Alerts** (Overview): questions with strong wrong-key, ambiguity or report signals. Dismiss once reviewed.
- **Fixing an answer key**: edit the question and change the correct answer. Every attempt of that mock is re-scored and the affected students are notified. The optional note appears on the public corrections page. Drafts are not listed.
- **Integrity → Remove from leaderboard** excludes an attempt from live ranks; restore reverses it.
- **Exams → Test screen style / Calculator** control how the exam page looks for that exam.

## v10: Messages, Content tools, Notifications
- **Messages**: compose, pick channels (in-app/push/email/WhatsApp), audience or batch, preview reach and WhatsApp cost, send now or schedule, test-send to yourself, cancel scheduled. "Urgent" ignores student caps. Each sent message shows reached/opened/clicked.
- **Content tools**: Import (Word/paste), Duplicates, AI solutions (review and approve).
- **Notifications**: toggles and timings for unfinished, streak, live-closing, digest, events, WhatsApp, daily/weekly caps.

## v11: Staff access, Copy check, Import students, Data and backup
- **Staff access:** Users > person > Change role > Staff, then tick permissions. Use Change access later to edit them. Presets: Content editor, Analyst, Support.
- **Copy check:** review pairs with identical wrong answers and shared devices or networks. Open both attempts before deciding. Use Integrity to exclude an attempt from leaderboards.
- **Import students:** download the template, fill it, Check the sheet, then Create. Re-running the same file is safe.
- **Data and backup:** export CSVs; set backup frequency and number of copies; copy backups off the server regularly.

## v12: Control room
The admin menu is grouped (Students, Tests and content, Insights, Communicate, Server and control). Everything below is admin-only.
- **Control room > Switches:** maintenance mode (Off, Pause tests, Lock out), sign-up rules (close sign-ups or allow only some email domains), feature switches (practice, invite rewards, parent links, notebook) and blocked network addresses. Changes apply within seconds. You cannot block your own address.
- **Control room > Background jobs:** reminders, broadcasts, campaigns, backup and tidy-up. Run any now or pause it (until restart). **Settings file** downloads or imports branding, limits and rules between servers; keys are never included.
- **Monitoring:** students online, requests per second, server load, memory, response times, errors and the slowest endpoints. Refreshes every 10 s. Counters restart with the server.
- **Security:** sign-in log (90 days) with failures and noisy addresses, admin/staff list, sign out all students or everyone else.
- **Integrations:** shows email, SMS, WhatsApp, browser push and AI as connected or not, and sends a test email.
- **Users:** tick students for bulk Suspend, Reactivate or Sign out. **Overview** shows a strip of things that need attention (maintenance on, errors, failed sign-ins, stale backup, paused jobs, low disk).

## v13: Menu map
The menu has eight sections. Each has tabs at the top. All old page addresses still work.

| Section | Tabs |
|---|---|
| Dashboard | Greeting, live count, key numbers with trends, things that need you, quick actions, recent activity |
| Students | All students, Batches, Cohorts, Import, Referrals |
| Tests | Mocks, Exams, Live now, Attempts |
| Questions | Question bank, Import and AI, Quality, Coverage, Student reports (red number = open reports) |
| Insights | Analytics, Ask your data, Integrity |
| Messages | Send a message, Announcements, Reminder rules |
| Server | Monitoring, Control room, Security, Integrations, Data and backup |
| Settings | Site, limits and everything else |

Staff only see the sections and tabs their access allows. The dashboard's "Needs your attention" merges server alerts, student reports, suspect questions and inactive students into one list.

## v14: Keys and settings from the admin panel
- **Server > Integrations:** type the details for Email (SMTP), SMS (Twilio or MSG91), WhatsApp (Meta or Twilio), AI model (Anthropic or OpenAI, plus model name) and browser notification contact. Save applies at once, no restart. Use **Send a test** or **Test the key** to check.
- Secrets are encrypted, never shown again (only the last 4 characters), and **Remove** deletes one. Leave a secret box empty to keep the saved value. A value saved here overrides the server setting; delete it to fall back.
- The encryption key is `data/.mockdesk-key`. Copy it with your backups (or set `MOCKDESK_SECRET_KEY`). Without it a restored database cannot decrypt saved keys; just type them again.
- **Settings > Site configuration > Sign-in and security:** stay-signed-in days, short session hours, code validity, codes per hour, wrong tries, shortest password.

## v15: Student dashboard
One page, no tabs. A large "next step" card (resume or start the next mock, with progress ring). Below it, the mock cards on the left, and a side column on the right: snapshot (readiness, best score, average, accuracy, target progress), focus topics, this week's streak and recent results. Weak-topic practice sits under the mocks. "Detailed analysis" (skills, study plan, trend, activity, full history), "Exam guide" and the toolkit are one click away. New students see a short "How it works" card instead of empty charts.


## v18: Server tools, calendar, support and people tools

All of these are in the admin console. Open **Server** for the tools, **Tests > Calendar** for the calendar, and **Messages > Support inbox** for questions.

**Server > Server tools** (admins only)
- *Overview.* Uptime, memory, load and the database size. **Restart now** restarts the app (type `restart` to confirm). It works when the app runs under a service manager, which it does on the AWS kit (systemd). If the server is not supervised the button is disabled and explains why; set `MOCKDESK_SUPERVISED=1` for pm2 or Docker.
- *Database.* Size of each table, free disk space, **Optimise now** (packs the file and refreshes indexes) and **Check for damage** (integrity check).
- *Logs.* The most recent 1,000 log lines since the last restart. Filter by level, search, refresh automatically, download as a text file. Keys, tokens and passwords are hidden.
- *What's new.* The version running and what each release changed (from `CHANGELOG.md`).
- *Restore a backup.* In **Server > Data and backup**, press Restore next to a copy and type `restore`. The copy is checked and staged. It is swapped in the next time the app starts, so press Restart afterwards. The database you had is kept next to it as `mockdesk.db.before-restore-<time>`. Cancel a staged restore from Server tools.

**Tests > Calendar.** A month view of when mocks open, live windows start and end, and when messages and announcements go out, plus the next 14 days and drafts with no opening date. Click an item to edit it. Dates are set on the mock (Available from, Live until).

**Messages > Support inbox.** Students open **Help** in the app and write a question. Staff see it here, reply, add private notes, mark high priority, assign to themselves and close. The student gets the reply in their inbox, by email and as a phone alert if those are on. Students can rate the help after it is closed. Staff need the *Support inbox* permission (the Support preset has it). Switch the whole feature off in Control room > Feature switches.

**On a student's page**
- *View as student.* Opens the student's own screens in a read-only session (one hour). A banner shows who you are viewing as, and Exit takes you back to your admin session. Nothing you open counts as the student being active, and nothing can be changed. It is recorded in the audit log.
- *Signed in on.* Every device with its browser, address and sign-in time. Sign out of one device or all of them.
- *Download their data.* One JSON file with everything held about that person.
- *Erase their data.* Removes the account and everything linked to it (attempts, notes, bookmarks, messages, support questions, devices, sign-in history). Type their email to confirm. It cannot be undone.

**Students list, bulk actions.** Tick students, then: Suspend, Reactivate, Sign out, Add to batch, Remove from batch, Send message, Set target score or Download list (CSV of the selected rows).

## v19: Alerts, quality loop, auto-build and assignments

**Alerts.** The bell in the top bar and **Server > Alerts** list problems found automatically: disk space, error spikes, backup failures or no recent backup, failed or paused jobs, server downtime, questions needing review, assignments past due, and auto-built mocks ready to publish. Mark read, hide for a day, or open the related page. Under *Delivery and thresholds* set the limits and turn on email and/or WhatsApp (set up under Integrations); use *Send a test* to check. Each problem is sent once, not repeatedly.

**Question quality.** *Questions > Quality* adds the filters *Nobody got it right* and *Toppers got it wrong*. Flagged questions raise an alert; review or replace them from there.

**Mock builder and auto-build.** In *Tests > Build from bank* pick sections, topics and difficulty, preview, and save as draft or schedule it. *Weekly auto-build* makes a mock on its own every N days (draft or scheduled) and alerts you when it is ready, or when the bank is short.

**Assignments.** Teachers use *Assignments* in the teacher portal. Admins see everything under *Students > Assignments*.

## v20: Team activity and branding

**Team activity** (*Settings > Administrators*). Lists admins, staff and teachers with last activity, devices signed in and changes in the last 7 days. Click a name for their recent changes and sign-ins. *Sign out* ends their sessions; *Lock* also stops them signing in until you *Unlock*. *Lock all staff and teachers* is the emergency button; it never touches admins. You cannot lock yourself or the last active admin.

**Branding** (*Settings > Site configuration > Logo and colour*). Logo (PNG, JPG, WebP or GIF, uploaded here), brand colour (a dark colour such as #0f766e) and a footer line. Clear a field to go back to the default. Changes show within a minute.


## v21: Help, Tricks and Load test
**Help.** Top bar button or Help in the side menu. Type a question; use `/` to jump to the box. Staff with content access can use it. The Missing answers tab lists questions it could not answer.
**Tricks (Questions > Tricks).** Review student shortcuts: hide, restore, verify or delete, and set who may post (top percent, minimum students, tips per question, per day, reports to auto-hide).
**Load test (Server > Server tools > Load test).** Choose students, length, autosave interval, mock. Needs the platform out of maintenance mode. Start requires confirmation; Stop ends it early. Reports and history are kept; "Clear history" removes them. Test accounts end in `@loadtest.invalid` and are deleted automatically.

**Load test round 2.** Saved results: Server > Server tools > Load test > Saved results. Tick two and press Compare the two. Pin keeps a test beyond the last 15; Clear unpinned removes the rest. Presets (More settings) store a setup for reuse. "Gradual climb" gives a measured limit.

**Load test: what students do.** Step 4 lists every action with its own rate (0 = off). Extra browse-only students and the pages they open are set in steps 4 and 5; step 6 adds your own read-only pages. Custom pages are GET only; admin, teacher and sign-in paths are refused. Errors from custom pages are shown separately from exam errors.

## v22: Administrators, Site configuration, Help
- **Settings now has three tabs:** Site configuration (was Site and limits), Administrators (replaces Admins and editors and Team activity) and Audit log. Exam pattern was removed.
- **Administrators:** filter by role, online or locked; search; Invite by email or phone (existing users are promoted at once, new people when they sign up); Manage role, preset (Content, Analyst, Support) or ticked areas; Remove access; Activity per person; Lock, Unlock, Sign out; Lock all. Rules: most admins allowed, notify other admins, default staff preset, idle days before staff are flagged, Lock idle staff. `admin@gmail.com` stays built in. At least one active admin always remains.
- **Server > Server tools:** first tab Health and restart now includes the old System checks. The System page is gone.
- **Insights:** Copy check was removed.
- **Help:** quick checks (alerts, errors, backup, disk, waiting replies) with colour, a page finder, new topics for admins, rules, Site configuration, Server tools and Audit log, and live answers such as "how many admins do I have".

## v23: Motion
Loading uses a top progress line, a self-drawing tick and skeleton screens; numbers count up; toasts show a timer bar. All motion is disabled when the device asks for reduced motion. Code: `src/components/Motion.jsx`, `src/lib/motion.js`, section "v23 motion system" in `src/styles/global.css`.

## v24: Batch health, Doubt desk, mock reminders, certificates
- **Batch health** (*Students > Batch health*). Levels: Needs attention (4+ points), Keep an eye (2-3). Points: scores down 8+ points (3), not seen 7+ days (3, or 4 at 14+), no mock after 3 days in the batch (2), overdue mock assignments (1 each, up to 3), recent average under 35% (2). Staff need the Students permission to view and Messages to nudge.
- **Doubt desk** (*Messages > Doubt desk*). Needs the Support permission. Sharing an answer shows it under that question on other students' review pages.
- **Scheduled mocks** (*Messages > Reminder rules*). Reminders respect quiet hours and each student's notification settings, and run with the other automatic reminders.
- **Certificates** (*Students > Certificates*). Rules: mocks for Completion (default 5), percent for Merit (default 80). A withdrawn certificate is never re-issued; restore it instead. Public check page: `/c/CODE`.

## v25: Load test rework
Setup now has a live preflight (blockers stop Start, warnings are advice), pass/fail Targets, a warm-up period excluded from results, Staircase and Waves arrival patterns, section-move, tab-switch and home-page actions, custom requests with GET/POST/PUT and bodies (`{attempt}`, `{question}`; only safe write paths are allowed), up to 1000 students and 15 minutes, and a Sign-in speed check card. Reports show Targets, per-step results and a trend across saved tests.

## v26: Help
Help is one search box. Ask about people (by name or email), lists (top, lowest, inactive, new, online), teachers and batches, mocks, tests finished in a period, tickets, reports, sign-ins and admin activity. Tables sort, filter, copy and export to CSV. Questions starting with how/where/what is go to the step-by-step guides.

## v28: Load test, up to 10,000 students
Setup is four steps (scenario, size and length, what students do, pass/fail targets) with Advanced collapsed. **Limits** (top right) sets the largest students, length, warm-up, steps and custom requests the form accepts; the ceiling is 10,000 students and 24 hours. Scenario cards include ones sized from your real students and biggest batch. The live view shows p95/p99, failures, requests waiting, meters, charts and a filterable feed. In Saved results or a report choose **Use as baseline**; later reports show how they compare with it.

## v29: Interactive layer
Live tests: choose Floor view (tiles that glow when a student needs a look) or Table. Teachers: batch pages have a heat map of students by topic. Students can customize the dashboard (Customize layout) and the quick-action button. Deleting a saved load test or preset can be undone for 7 seconds.

## v30: Question scores, abuse and limits, edge button

**Question score.** Questions > Quality gives each question 0 to 100 (Good 80+, Fair 60 to 79, Poor below 60). Click the score for the lost points. Questions under 15 attempts are marked early read.

**Abuse and limits.** Server > Abuse and limits. See traffic, the busiest addresses and anyone slowed down. Block an address for 15 minutes, 1 hour, 24 hours or until removed. Under Rules edit the limits, trusted addresses and auto-block. Admin pages are never throttled. Behind Nginx or Caddy set `MOCKDESK_TRUST_PROXY=1`.

**What's new.** Server > Server tools > What's new: timeline, audience filters, search and copy buttons.

**Edge button.** The lightning tab on the screen edge: drag to place, Alt+Q to open, 1 to 9 to pick, Customize for your own shortcuts. Saved per device.

## v31: Load test redesign

Server > Server tools > Load test. Step 1: pick what to test (live exam, sign-in rush, results rush, everyday browsing, practice pages, admin dashboards, or a busy day). Step 2: how many people and how long. Step 3: what they do. Targets and advanced settings are folded away. The result shows one verdict, four numbers, a card per tested part and up to three fixes; All the numbers holds the detail. Sign-in and admin tests use virtual accounts that are deleted afterwards.

## v32: Readiness score

The load test score is the average of the tested parts (waits and failures). Red caps it at 49, amber at 74, a server out of room at 74, a safety stop at 25. Bands: Excellent 90+, Good 75 to 89, Shaky 50 to 74, Poor under 50. Open How this score is worked out for each part's points.

## v33: Quick starts and testing from your laptop

Load test > New test shows four quick starts. **Test from my laptop** creates a script: download it, run `node mockdesk-loadtest.mjs` on your computer (Node 18 or newer), and watch the state on the page. Open the admin page from your public address first, because the script uses the address you are on. The result appears under Saved results and includes the round-trip time to your server. If the abuse page blocks your laptop's address, unblock it there.

## Daily brief (v34)
Settings > Notifications > Daily brief. Off by default. When on, every student who practised in the last 30 days gets one short message after the hour you choose: streak, one weak topic, work due in 2 days and a tip. Tick WhatsApp or email to add those routes (WhatsApp needs the WhatsApp setup and the student's opt-in). It is sent once per day and is not counted in the weekly reminder limit. Stored under `reminders.daily` in settings: `{ enabled, hour, whatsapp, email }`.

## Feature switches (v35)
Server > Control room > Features. Each student feature is On for everyone, Some batches, or Off. "Some batches" lists the batches that get it; students in no ticked batch do not see it. Changes apply within a few seconds. Staff are never blocked. Stored under `controls.features` (on/off) and `controls.featureBatches` (`{ practice: [3, 7] }`).

## Custom roles (v36)
Settings > Administrators > Roles. Add a role with a name, an optional note and ticked permissions (content tools are always on). Up to 20 roles; names cannot repeat or match the built-in Content editor, Analyst and Support. Choose a role when inviting or managing staff. Staff stay attached to the role until you change their ticks by hand. Editing a role updates everyone on it at once; removing it detaches them without changing their access. Stored under `staffRoles` in settings, with `users.staff_role` pointing to the role key.

## Look and wording (v37)
Settings > Look and wording. **Look** is stored in `site.theme` (`radius`, `font`, `scale`, `mode`) beside the brand colour in `site.accent`; pick a ready-made look or set each part. "Starts in" applies only to people who never chose light or dark. **Wording** overrides the built-in text of a message; stored under `wording` in settings as `{ key: { title, body } }`. Placeholders are listed under each message; an unknown placeholder is refused when you save. Text you leave unchanged keeps following the built-in wording.

## Multiple institutes (v38)
Settings > Institutes (platform admins only). **Add an institute** with a name, short name (used in `/?i=short-name`), optional web address and its own name, tagline, colour and support email; empty boxes follow the main site. A student belongs to the institute whose link or address they signed up on and keeps it. Email addresses are unique across the whole install, so one email cannot be in two institutes.
**Staff.** Under an institute, add an existing account as Admin or Staff. They are tied to that institute (`users.scope_institute`) and can only use: dashboard, students, attempts, batches, import, announcements, the mocks list and help. Everything else returns "for the people who run the whole platform".
**Switching.** Platform admins see a Viewing menu. Choosing an institute sends `X-Institute-Scope` and limits the students, attempts, batches, announcements and dashboard figures. Analytics, messages, support and server pages always cover everyone.
**Mocks.** Questions and mocks are shared. "Who can take each mock" hides a mock from chosen institutes; a hidden mock is not listed and cannot be started.
**Data.** `institutes` table; `users.institute_id`, `users.scope_institute`, `batches.institute_id`, `announcements.institute_id` (empty = every institute), `mocks.institutes` (empty = all). Existing data belongs to the main institute.

## Exam hall mode (v39)
Settings > Look and wording > Test screen sets `site.theme.examLook` (`clean` or `hall`), the starting view of the test screen. Students switch with the Exam hall view / Clean view button in the test header; their choice is kept on their device (`md-exam-look`) and wins over your default. Only the look changes; scoring, timing and saving are identical.

## Progress share card (v40)
Students see "Share my progress" on the dashboard once they have finished a test. It draws a week card or a score gain card in the browser, using the site name and brand colour, plus the student's referral link and code. Nothing is stored or sent to the server beyond the existing referral lookup.

## Admin sidebar (v43)
The left bar shows live numbers (students in a test, online, new today), expandable sections, badges, pinned and recent pages, a page filter, a slim icon mode and keyboard shortcuts (press ? to list them). Pins, recent pages, open sections and slim mode are stored in the browser per person (`md-ad-<id>-*`), so they follow the person on that device, not the account.
