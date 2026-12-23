# XR PM Checklist Portal

A small internal web app for BS23's fixed-budget XR project governance — replaces
`PM_Checklist_Tracker.xlsx` and generates the standard `PMP_Template.docx` Project
Management Plan, per project. Not a task tracker: sprint/task-level work stays in Jira.

Stack: Next.js 16 (App Router, React 19) + TypeScript, Prisma + Postgres (Supabase), NextAuth
(email/password), Recharts, docxtemplater. Single deployable app, self-hosted via Docker.

## Modules

Per project: Dashboard · Checklists (PM, QA & Testing, DevOps, Creative & XR,
Development, plus the QMS Audit view) · Milestones & Payments · Risk & CR ·
Dependencies · Delivery (Tasks/WBS, Sprints, Retros, Code reviews, Releases, UAT) · PM Plan
(editable form, exports back to `.docx`) · Decisions & Action Items · Reports ·
Team & Resourcing · Setup · Activity. Portal-wide: Projects, Presales (pipeline
plus a dashboard at `/presales/dashboard`), Portfolio, Clients, My
Work, Alerts, My Engagement, Admin (Portal accounts, People) and Settings (one
page with a tab per section: `lib/settings-sections.ts`). Budgets are tracked in a separate portal;
the testing-only Budget Tracker was removed in the December 2026 cleanup.

**Clients** (`Client`, `ClientContact`, `lib/clients.ts`, roadmap P1.1):
projects and presales deals point at a client record through `clientId`. Their
own `client` text keeps a copy of its name, which reports, exports, emails and
lists still read, so their output didn't change. Everything that sets a client
goes through `linkClient` (one record per name, ignoring case and spacing), and
a rename or merge on the client pages (Super Admin) rewrites the copies. The
migration made one record per distinct name; merging "Acme" and "ACME Ltd" is
left to an Admin. A later release can switch readers to the record and drop the
text column. The client pages (`/clients`, roadmap P2.4) show each client's
projects, money and deals to the Portfolio's roles and to PMs. Without the Sees
money tick a viewer sees money and projects only for the projects they manage
(`lib/client-summary.ts`).
One list and one page per client: the list's search, filters, sorting and
totals are `lib/client-list-core.ts` (unit-tested). Super Admin, Admin and PM
add clients and keep contacts and notes; only Super Admin renames, merges and
deletes (`app/clients/actions.ts`). A new name that looks like an existing
client (typo, initials, extra words: `similarClientNames` in
`lib/client-core.ts`) must be confirmed as a different company. The old `/admin/clients` screens redirect.

Every new project gets a fresh copy of each checklist from the Admin-editable
Checklist Template. Two concepts are kept deliberately separate (see
`docs/USER_GUIDE.md` §2):

- **Milestones** — client-facing delivery commitments, the only thing that
  carries payment %, invoice status, and client sign-off (Milestones &
  Payments tab; everything else reads them).
- **Gates (G0–G6)** — the PMO stage-gate framework in the PM Plan.

Health and progress have one definition each, in `lib/project-health.ts` and
`lib/milestones.ts`: **Governance %** (checklist), **Delivery %** (story
points), **SPI** (earned ÷ committed story points), and a Red/Amber/Green
rating from open high risks, SPI, and overdue milestones — or a grey **No
data yet** when there's no started sprint, milestone, or risk to judge. Recurring cadence
checklist items are excluded from progress. Full formulas:
`docs/USER_GUIDE.md` §24. Audit fixes and their status: `docs/FIX_PLAN.md`. The planned
redesign of user levels and project roles: `docs/USER_ACCESS_PLAN.md`.

## Resourcing (People & Engagements)

A `Person` registry is the single source of truth for a real person — name, title, contact info,
and (optionally) a linked portal account. Checklist/Risk "Owner" and PM Plan Stakeholder rows can
reference a `Person` instead of re-typing a name each time (the old free-text field is kept as a
fallback for anything not yet linked — nothing is deleted). Each project has a `Resourcing` tab
listing who's engaged on it: role on that project and an optional date range — a reference
roster, deliberately not a scheduling, timesheet, capacity or cost tool.

- **Admin > People** creates/edits the registry (Super Admin only, to keep it from fragmenting
  into duplicates). A project's **Resourcing** tab (Admin or that project's PM) assigns *existing*
  people to that project.
- A Person linked to a portal account (typically **Limited**) sees only their own assignments at
  **My Engagement** — never anyone else's, resolved by their linked account, not by project
  membership.
- **TPM** sees every person's engagement everywhere (read-only); a **PM** sees engagement only for
  people on their own project(s), including full detail on any *other* project a shared person is
  also stretched across. **Client** has no resourcing access at all.


## Roles & access

Five portal levels, enforced server-side (not just hidden UI): **Super Admin**
(full control), **Admin** (reads every project; assigns people to projects,
manages Project user and Guest accounts, escalates and overrides — always
logged), **Management** (the `/portfolio` rollup plus read-only drill-down
into every project, except Decisions/Action Items/Activity), **Project user**
(BS23 staff: the projects they're on, through their project role) and
**Guest** (clients and outside people: only the projects and areas picked for
them, read only).

`lib/rbac.ts` is the single authorization module every page and server action goes
through — `Admin > Portal accounts` sets a user's level and ticks; a project's `Team`
tab assigns them to specific projects with a project role and per-module access.
What a user may do across the portal is one table in `lib/access-core.ts`:
code asks `can(user, "presales.write")` and never compares a level's name (step 1
of `docs/USER_ACCESS_PLAN.md`; `lib/access-core.test.ts` pins each level's list).
The answers come from:
- `User.level` (`PortalLevel`: Super Admin, Admin, Management, Project user, Guest);
- the `User.presalesAccess` tick (Presales and Clients), given automatically the first
  time a Project user is made a project's PM (`lib/project-pm.ts`);
- the `User.viewAllProjects` tick (step 2b): a Project user reads every project like
  Management without money — `READ_LIMITED` everywhere, Decisions and Action items
  hidden (`viewAllAccess`), the higher of that and their membership on their own projects;
- the `User.seesMoney` tick (step 2c, `money.seeAll`): always on for a Super Admin, never
  for a Guest; Admin and Management start with it and a Super Admin may take it away
  (`money.give`). Without it, Admin, Management and View all projects read every project
  at `READ_LIMITED`; with it, `withMoney` lifts any `READ_LIMITED` a membership gives to
  `READ_FULL`. The Portfolio, its Summary and their exports leave money out
  (`withoutMoney`, `summaryWithoutMoney`, `SummaryView`), the projects list shows money
  only on projects the viewer is PM of, and the closing report download needs Read full
  on the Dashboard (`seesProjectMoney`). Deal values follow `presales.money`: Sees money
  or the Presales & clients tick;
- whether the user is PM on at least one non-deleted project (`ProjectMembership.accessRole`
  = `PM`, the `LEADS_PROJECTS` filter), which opens My Work, Lessons, People, QMS and the
  other PM pages.

`ProjectMembership.accessRole` (`ProjectAccessRole`: PM, Tech Lead, Member, Viewer — not
the staffing `ProjectRole` list) is the project role. A Guest can only be a Viewer, and a
Viewer only reads, so a `WRITE` row gives them `READ_FULL`. A new membership starts from
`startingPermissions` in `lib/rbac-core.ts` (`TECH_LEAD_PERMISSIONS` for a Tech Lead; a
Viewer starts as Standard Client or read-limited everywhere); a PM and a Tech Lead with the
Project user level also read the Team and Activity tabs (`isProjectOwner`). Staffing creates
and updates only Member memberships. The old `User.role` and `ProjectMembership.role`
columns are still written as derived values (`legacyRoleFor`, `legacyMembershipRole`) and
read by nothing that decides access; a later cleanup PR removes them. The step 2b migration
(`20261230120000_portal_levels_screens`) dropped the update triggers that kept the new
columns in step with `role`, and keeps insert-only triggers so a row inserted with only
`role` (seeds, scripts) still gets a level and project role.
Presales data (the `/presales` pages, its sidebar link and the Portfolio's
pipeline section) is limited to Super Admin, PM, Admin and Management by
`canViewPresales` in `lib/presales-pipeline.ts`; Super Admin, Admin and PM
add and edit deals (`canWritePresales`). Every write is recorded in
`AuditLog`, visible per-project (`Activity` tab) and globally (`Settings → Audit Log`).

```bash
npm test               # DB-free unit tests only (lib/) — safe anywhere
npm run typecheck      # tsc --noEmit
npm run test:db        # integration tests — WRITE [TEST] rows; staging only (see below)
npm run smoke          # role smoke crawler: every route as every role, fails on HTTP 5xx
```

Integration tests run only with `RUN_DB_TESTS=1` (set by `test:db`) **and** a
`DB_TEST_ALLOWED_REF` that matches `DATABASE_URL`, so they can't hit
production by accident:

Staging is set up and refreshed as described in [docs/STAGING.md](docs/STAGING.md).

```bash
set -a; . ./.env.staging; set +a          # staging DATABASE_URL etc.
DB_TEST_ALLOWED_REF=<staging project ref> npm run test:db
BASE_URL=http://localhost:3001 npm run smoke   # against a local build pointed at staging
```

CI (`.github/workflows/ci.yml`) runs typecheck, lint and unit tests on every
push, plus the smoke crawl when the `STAGING_*` secrets are set.

## Automation (zero-cost plan, Phases 0-4)

No paid service is involved; everything runs in the app and its database.

- **Background jobs** (`lib/jobs/`): a daily **overdue check** (07:30) alerts
  PMs when a client milestone or a High/Extreme dependency goes overdue, and a
  **daily digest** (08:00, skipping Fri/Sat) emails each person their overdue
  and due-soon items. Times are in `APP_TIME_ZONE` (default Asia/Dhaka).
  The **jobs worker** runs them in its own process (see "Background jobs"
  under Deploying), so restarting the web app never stops a job half way.
  `JOBS_ENABLED=true` also runs them inside the web app, the old way:
  `instrumentation.ts` starts a ticker that calls `POST /api/jobs/tick` with
  `JOB_SECRET` (default `NEXTAUTH_SECRET`), which a system cron can call
  instead. Each run is claimed in `JobRun`, so two instances or the worker and
  the web app never double-send; failures retry up to 3 times. **Settings → Jobs
  & Email** shows who runs the jobs, the runs, runs a job by hand and sends a
  test email.
- **Email** (`lib/email.ts`): the company SMTP relay or a Microsoft 365 mailbox
  via `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`,
  `EMAIL_FROM`. Without `SMTP_HOST`, email is off and alerts still appear in the
  portal.
- **Alerts** (`Notification`, `lib/notify.ts`): in-app alerts under the sidebar
  bell, also emailed to people who keep alert emails on. A risk or issue that
  becomes an open high alerts the project's PMs and its owner at once.
- **Global search** (Ctrl+K / ⌘K, `components/layout/global-search.tsx`,
  `/api/search`): projects, deals, clients, people, risks, change requests and
  tasks, by name and a few related fields.
  - `searchableTypes` in `lib/search-core.ts` decides which types a role can
    search, with the same checks as the pages they open; other types aren't
    queried. A new type needs its check there and a loader in `lib/search.ts`;
  - PMs, Team members, Clients and Guests only find projects they can open:
    `memberProjectWhere` in `lib/project-visibility.ts`, shared with the Projects
    list. Keep it in step with `getMembership` in `lib/rbac.ts`;
  - risks, change requests and tasks come only from projects where the person can
    open that module (`computeModuleAccess`). Search only text that every access
    level can see: never notes, CR rates or document links, which Read Limited
    hides;
  - their links carry `?item=<id>`: the list page unfolds, unfilters and turns to
    that row, and highlights it (`components/ui/use-focused-item.ts`);
  - it uses `ILIKE`, with no index or Postgres extension: about 20 ms with 20,000
    tasks and 5,000 risks. Match project names in memory, not with a join per
    word, which was several times slower. Escape words with
    `escapeLike`: Prisma's `contains` treats `%` and `_` as wildcards.
- **Saved views** (`SavedView`, `components/saved-views/`): each person's saved
  filters on the task, risk, presales and people lists. `lib/saved-views-core.ts`
  says what a view holds per list; `readViewState` checks it on every read and
  write, so a view saved before a filter changed still opens. For a new filter,
  add it there (with its standard value) and to the list.
- **In-app help** (the **?** next to Search, `components/layout/help-panel.tsx`,
  `/help`): `docs/USER_GUIDE.md`, built into the app as text, for staff only
  (`canReadGuide` in `lib/help-core.ts`: not Clients or Guests).
  - A new page needs a line in `PAGE_TOPICS` (`lib/help-core.ts`) pointing at a
    guide heading. `lib/help.test.ts` fails when a page has none, or when a
    renamed heading breaks a link;
  - write "§21" in the guide to link to section 21. Guide changes show in the
    portal after the next build.
- **Settings** (`/settings`, tab "My preferences"): each person changes their
  password, turns the digest and alert emails on or off and creates a private **calendar link** (`/api/calendar/<token>.ics`)
  that puts their due dates in Outlook.
- **Project setup** (`lib/schedule.ts`, `lib/project-setup.ts`): every
  checklist template item has a due rule (days from the project start or end),
  a default owner role and the project types it's N/A for — edited under each
  item on Settings → Checklist Template. The New Project dialog and each project's
  **Setup** tab turn these into planned dates and owners, move not-started items
  when the dates move, mark items N/A for the project type, and copy milestones,
  WBS, risks or PM Plan text from a past project.
- **First-week steps** (`lib/first-week-core.ts`, `lib/first-week.ts`,
  `components/first-week/`): Setup → Team → Milestones → PM Plan with a progress
  bar, on the Dashboard and the four pages, for the project's PM and Super Admins
  in its first 30 days. Worked out from the project's data, so there's nothing to
  store; "Hide" is a cookie for that project's pages. To add a condition, add a
  part to its step in `firstWeek`.
- **Estimate benchmarks** (`lib/benchmarks-core.ts`, `lib/benchmarks.ts`): actual
  against estimated days of finished WBS tasks, by project type and kind of work,
  on open deals (Estimate check). Worked out on each visit; nothing is stored.
  The kind comes from the title through the ordered rules in `KINDS`: the first
  match wins, so put a specific one above a general one and add a case to the
  test.
- **Lessons library** (`Lesson`, `lib/lessons-core.ts`, `lib/lessons.ts`,
  `/lessons`): written on Reports → Closing, read by Super Admin, Admin,
  Management and PMs, and suggested on a similar new project's Dashboard.
  `internal` keeps a lesson out of the closing report, which goes to the client.
  The old closing form's text was copied to one untagged lesson per line;
  `ProjectClosure.lessonsLearned` still holds the original and is no longer used.
- **Presales hand-off**: Mark as Won also carries over the deal owner as PM,
  the start date, practice area, technology (and a guessed project type), the
  presales folder as initiation evidence, and the description as the PM Plan's
  in-scope text. A BDT value is converted to USD at the pipeline rate.
- **Presales lead from a source** (`lib/presales-lead-source*.ts`, roadmap
  P2.5): a change request (CR Log) or a closed project (Reports → closing)
  opens the new-deal form prefilled from it; the deal keeps
  `sourceProjectId` and `sourceChangeRequestId` and links back. Super Admin or
  the project's PM only; the create action re-checks the source.
- **Presales dashboard** (`/presales/dashboard`, `lib/presales-dashboard.ts`):
  funnel, won and lost by month, forecast by close month, open value by stage,
  source, lead type, practice area, industry, owner and client, lost reasons,
  time in each stage and deal ageing. Built from the stage history
  (`PresalesStateChange`); the period filter is a `?period=` link (6, 12 or 24
  months, or all time). The pure calculations are unit-tested.
- **Portfolio Summary** (`/portfolio/summary`, `lib/portfolio-summary*.ts`):
  a period report (this or last month, this or last quarter, or a custom range
  up to a year) against the period before: health from the weekly snapshots,
  milestones met, late and missed, releases, payment tranches, presales in
  brief, new high risks, escalations, code reviews, and the projects that got
  worse. Same roles as the Portfolio; the presales part follows
  `canViewPresales`. Prints cleanly and downloads as Excel
  (`/api/portfolio/summary/export`, same query). It replaces the Portfolio's
  copy of the presales dashboard; `/portfolio/presales` now redirects to
  `/presales/dashboard`. The calculations are pure and unit-tested
  (`portfolio-summary-core.ts`).
- **PM Plan auto-fill**: fills only empty fields and tables from the team,
  dates, milestones and sprints plus BS23's standard text.

Phase 2:

- **System account** (`lib/system-actor.ts`): automatic changes are signed by
  "PM Portal (automatic)" in the audit log. The account can't log in, is hidden
  from Users and People, and refuses every admin edit.
- **Auto-complete rules** (`lib/checklist-rules-core.ts`, job
  `checklist-rules`, every 30 minutes): complete a checklist item when its
  evidence is already in the portal. The rules cover the PMP (PM Plan charter
  and methodology complete), estimation, the WBS, the backlog/release plan, and
  the production deploy. Items are matched by QMS reference. A rule only
  completes, never reopens, and keeps a snapshot for **Undo**. An undone item, or
  one the PM reopens, is never auto-completed again. A purple **System** badge
  says why the item is done.
- **Auto-logged evidence** (`lib/auto-evidence.ts`): starting a sprint logs
  sprint planning (Q19), and closing it logs the sprint review (Q25). Closing a
  retro logs the retrospective (Q28), and generating a status report logs the
  weekly report (Q24). Each lands as an occurrence on the recurring item,
  de-duplicated per date and link.
- **Automatic flags** (`lib/auto-flags-core.ts`, job `auto-flags`, daily
  07:45):
  - a schedule risk when cumulative SPI drops below 0.90 after two closed
    sprints;
  - an action item to chase an overdue dependency (High/Extreme at once, others
    after 7 days);
  - an action item to invoice a completed milestone whose payment is Not
    Invoiced.

  Each flag has a unique `autoKey`, so it's raised once. Action items close
  themselves when the cause goes away; risks are left for the PM to close.
- **Status reports** (`lib/status-report*.ts`, project **Reports** tab):
  - the report is a `.docx` built from scratch (pizzip). It covers health,
    progress and SPI, what was completed in the period, what's coming up, key
    risks, overdue dependencies, open action items, CRs and the PM's commentary;
  - no money figures and no internal notes;
  - reports are stored in `StatusReport` and downloaded from
    `/api/projects/<id>/reports/<reportId>`;
  - the job `weekly-status-report` makes one per active project, by default
    on Thursdays at 17:00 (`STATUS_REPORT_WEEKDAY`, 0 = Sunday;
    `STATUS_REPORT_TIME`, `HH:MM`). It emails the report to the PMs as an
    attachment;
  - a missed weekly run catches up for 2 days only.
- **Health snapshots** (`lib/health-snapshot*.ts`, table `HealthSnapshot`):
  - the job `health-snapshot` stores each active project's RAG and reasons,
    stage, SPI, Effort Index, Governance %, Delivery %, open high risks and
    overdue milestones, dependencies and checklist items, on Thursdays at
    18:00, after the status reports;
  - the figures come from the Portfolio's own code (`buildPortfolioRow` in
    `lib/portfolio-data.ts`), so a snapshot always says what the Portfolio
    said that day. Don't compute health anywhere else;
  - one row per project per week (the week starts on Sunday in
    `APP_TIME_ZONE`). **Run now** in the same week replaces that week's row;
  - history starts with the first run: past weeks can't be rebuilt, because
    risks and checklist items keep no history.
- **Health trends and early warnings** (`lib/health-trend*.ts`,
  `lib/jobs/health-warnings.ts`):
  - the Portfolio and each project's Dashboard compare live health with last
    week's snapshot: an arrow (worse, better, same), and the Portfolio's
    "Worse than last week" tab. A worse colour is worse; with the same colour,
    more reasons is worse. No arrow without last week's snapshot;
  - the daily job `health-warnings` (07:50, working days, skipping
    `DIGEST_SKIP_WEEKDAYS`) alerts the project's PMs and every Super Admin,
    Admin and Management user when cumulative SPI has fallen three closed
    sprints in a row (at two decimals; last sprint ended within 30 days), or
    health was worse two weeks running in three consecutive snapshots. Once
    per sprint and once per week; alert type `HEALTH_WARNING`.
- **Code reviews** (Delivery → Code reviews): BS23's code review checklist, one
  per pull request, uploaded as Excel or filled in on the portal's form.
  - the form (`readReviewForm` in `lib/code-review-core.ts`) makes the same
    review an upload does, without a file; its Excel copy is built on download
    (`/api/projects/[id]/code-reviews/[reviewId]/excel`). Only form reviews are
    edited in place, and an edit reopens only the items for checks it newly fails;
  - `lib/code-review-template.ts` builds the blank file and
    `lib/code-review-core.ts` reads a filled one, matching checks by wording,
    not by row. A test fills the first and reads it with the second;
  - the newest upload per pull request counts. Its failed Required checks are
    action items (`autoKey` `code-review:<pull request>:<check>`), raised and
    closed in `lib/code-reviews.ts`;
  - approving a release with failed Required checks needs a written reason
    (`Release.codeReviewReason`). Nothing blocks deploying;
  - reading needs `READ_FULL` on Delivery, and is never open to clients or
    guests (`codeReviewAccess`). The uploaded file is never tied to
    its release, because clients can open a release's files.
- **Sprint retros** (Delivery → Retros):
  - the PM picks a format (Went well/To improve/Ideas, Start/Stop/Continue, 4Ls,
    Mad/Sad/Glad) and shares a private link, `/retro/<token>`. Middleware lets
    that path through without login; the token is the credential, and the PM can
    replace it;
  - participants are identified only by a random httpOnly cookie. They add
    cards (names optional), vote (3 each) and rate the sprint 1–5;
  - the PM watches the board live, hides cards and turns cards into action
    items;
  - closing the retro keeps a summary;
  - the next retro shows the last one's action items and their status.

Phase 3 (faster data entry and the closing report):

- **Evidence files** (`lib/evidence-files*.ts`, `EvidenceFile`): files up to
  10 MB (documents, images, mail, zip; no HTML or SVG) attached to a checklist
  item or a recurring log.
  - Storage (`lib/file-storage*.ts`): see **File storage** below.
  - Downloads always go through `/api/projects/<id>/files/<fileId>`, which
    checks access to that checklist.
  - Server actions accept up to 12 MB (`next.config.mjs`).
- **Complete with evidence**: one dialog sets Completed, the date and you as
  owner, and attaches a link or a dropped file. The recurring-log form takes a
  file too.
- **Portfolio timeline** (`/portfolio/timeline`, `lib/portfolio-timeline-core.ts`):
  active projects' dates, milestones and releases on one axis, for whoever sees the
  Portfolio. Health comes from `buildPortfolioRow`, like the Overview. Nothing is
  stored. The team-load overlay waits for the heatmap (P3.4).
- **My Work** (`/my-work`, `lib/my-day-core.ts`, `lib/my-day.ts`): the landing
  page for Super Admin, Admin and PMs (`app/page.tsx`).
  - The reminders (`lib/notifications.ts`) are split by owner; the steps waiting
    for someone are read from change requests, milestones, releases and
    escalations. Nothing is stored. To add a step, add its name to `STEP_SOURCES`
    and its rule to `steps`.
  - Each row has Complete (checklist items), Done, Reschedule and Snooze; a step
    has only Snooze, and leaves when its record changes.
  - Done and Reschedule go through each item's own update action.
  - Snoozes (`ReminderSnooze`) are per person and also keep the item out of the
    badge and the daily digest.
- **Jira CSV import** (Delivery → Tasks → Import from Jira,
  `lib/jira-import.ts`):
  - tasks match by Jira key = WBS#;
  - status sets % complete (Done 100%, To Do 0%, in progress keeps the PM's
    figure or 50%);
  - Time Spent sets actual hours;
  - the latest sprint moves the task into the portal sprint of the same name;
  - story points come from whichever points field is filled in, and the
    assignee from people on the project's team;
  - unknown keys can be added as tasks with all of that at once; epics are left
    out unless asked for;
  - the project's PM can add missing people to the team (through the Team tab's
    own `addStaffingRow`) and choose which in-progress statuses count as
    complete. That list is `doneStatuses` in the project's Jira settings, so the
    live sync uses it too;
  - closed sprints are never touched;
  - a preview lists every change, and apply re-reads the file;
  - every uploaded CSV is read as UTF-8 (`readWorkbook` in `lib/upload-rows.ts`).
- **Paste from Excel / import templates** (`lib/register-import.ts`): risks,
  dependencies, UAT cases, UAT defects and releases.
  - Input is pasted rows (with the heading row) or the downloadable `.xlsx`
    template.
  - Headings match loosely; values are checked against the page's own lists.
  - Duplicates of existing rows or earlier rows are skipped.
- **Meeting notes import** (Decisions tab, `lib/meeting-notes.ts`): lines
  starting `Action:`, `Decision:` or `Risk:` become drafts. `@name` sets the
  owner and `by <date>` the due date. The PM confirms them before saving.
- **Bulk edit**: tick rows to set status, owner or planned date (checklist
  items), sprint or assignee (tasks), status or owner (risks), and status,
  owner or executed date (UAT cases). Each row goes through its normal update
  action.
- **Project closing report** (Reports tab, `lib/closing-report*.ts`):
  - a `.docx` built from the whole project: planned and actual dates, scope,
    milestones with sign-off and payment, contract value against collected,
    CRs, final SPI and Effort Index, releases, UAT, risks, team, QMS and the
    closing checklist;
  - a closure form adds the summary, lessons learned, satisfaction result and
    completion certificate link. The certificate link completes Q43;
  - generating the report files it on Q41 as In progress; "Mark sent"
    completes Q41;
  - the layout is a standard closure report until the PMO template is shared;
    only `closingReportBody()` would change.

Phase 4 (free integrations, `lib/integrations/`): each project connects tools
on **Setup → Integrations** (PM or Super Admin). Everything is off until
configured.

- **Integration settings and sync log** (`ProjectIntegration`,
  `IntegrationSyncLog`):
  - every sync, webhook and pipeline call writes a log line with its changes
    or errors; failed outbound steps have Retry, and the PMs get one alert a
    day while one keeps failing;
  - synced changes are recorded as the System actor in the Activity log;
  - the Jira token is encrypted (AES-256-GCM, key `INTEGRATION_SECRET_KEY`,
    else derived from `NEXTAUTH_SECRET`; changing it means re-entering
    tokens). Pipeline and webhook tokens are shown once and kept as a SHA-256
    hash;
  - Settings → Integrations shows what IT has set (never the values) and every
    project's connections and recent failures.
- **Jira live sync** (`jira-api.ts`, `jira-sync.ts`): Cloud (email + API token,
  `/rest/api/3/search/jql`) or Server/Data Center (personal access token,
  `/rest/api/2/search`).
  - Runs every 15 minutes (job `jira-sync`), on "Sync now", and on a Jira
    webhook (`/api/hooks/jira?token=…`; an issue event re-reads that issue, a
    sprint event re-runs the sync in the background).
  - Issues become the same rows as the CSV import and go through the same
    plan and task operations (`lib/jira-apply.ts`, `lib/delivery-core.ts`), so
    closed sprints stay untouched and sprint snapshots are kept.
  - Jira sprints missing from the portal are added as drafts and draft sprints
    follow Jira's dates. Starting and closing stay with the PM; the PM is told
    when Jira's state differs.
  - The story points and sprint field ids are found once per site. Issues
    without a task are added only if "Add new issues as tasks" is on, and epics
    never are. Assignees not on the team are named in the sync log.
- **Microsoft sign-in** (`lib/auth.ts`, `microsoft-auth*.ts`): on when
  `AZURE_AD_TENANT_ID`, `AZURE_AD_CLIENT_ID` and `AZURE_AD_CLIENT_SECRET` are
  set. Redirect URI: `<NEXTAUTH_URL>/api/auth/callback/azure-ad`.
  - An existing account with the same email is linked (by Entra object id).
    Otherwise the first sign-in creates one at the level in `MICROSOFT_DEFAULT_ROLE`
    (Guest by default, or Project user; `PM` adds Presales & clients), links or
    creates the Person, and alerts the Super Admins.
  - Refused: other tenants, domains outside `MICROSOFT_ALLOWED_DOMAINS`,
    deactivated and client accounts. Clients and guests keep email login.
- **Teams and SharePoint set-up** (`ms-workspace.ts`, Graph app-only):
  creates the channel in `MS_TEAMS_TEAM_ID` and a folder in
  `MS_SHAREPOINT_SITE_ID`/`MS_SHAREPOINT_FOLDER`, or uses the channel's own
  Files folder. Completes Q1 with the channel link (System badge, undoable)
  and puts the folder on Q2's link. Offered in the New Project dialog and
  re-runnable without duplicates.
- **Meeting evidence from Outlook** (`outlook-meetings.ts`, hourly job): reads
  the last 14 days of the PM's calendar (or a chosen mailbox). A finished,
  non-cancelled meeting whose title names the project and a ceremony
  ("Sprint review – Acme VR") is logged on the recurring item for Q16, Q19,
  Q25, Q28 or Q32. It is skipped if that day already has a log, and the same
  meeting is never logged twice.
- **Releases from the pipeline** (`pipeline*.ts`):
  - `POST /api/hooks/pipeline/releases` with `Authorization: Bearer <project
    token>` and JSON `{version, environment, status, build, …}` creates or
    updates the release. A production release marked succeeded completes Q39
    through the Phase 2 rule;
  - `POST /api/hooks/pipeline/evidence` (multipart `version`, `kind`, `file`)
    attaches a report to the release; a security scan also completes the
    DevOps scan item (Q36);
  - an example GitHub Actions step is on the integrations page.
- `api/hooks/` is outside the session check (`proxy.ts`); each route checks its own
  token. Graph permissions IT grants: Channel.Create,
  ChannelSettings.Read.All, Files.ReadWrite.All (or Sites.Selected),
  Calendars.Read.

## Local development

Needs Node.js 20.9 or newer; 24 is recommended (see "Node.js version" below).

> **Warning:** point `.env` at **staging**, never at the live database. Local
> dev, integration tests, migrations and scripts all act on whatever database
> `.env` names. Staging holds a scrubbed copy of the live data; setting it up
> and refreshing it is in [docs/STAGING.md](docs/STAGING.md).

```bash
cp .env.example .env      # set DATABASE_URL/DIRECT_URL from Supabase, NEXTAUTH_SECRET, seed admin creds
npm install
npm run db:migrate        # applies the schema to your Supabase database
npm run db:seed           # creates the first admin user from .env
npm run dev
```

`DATABASE_URL` and `DIRECT_URL` come from Supabase → **Connect** button → **Direct**
tab. Use the **Session pooler** string (port 5432) for both — it's IPv4-compatible
(the plain "Direct connection" option is IPv6-only and often unreachable) and suits
this app's single long-running container better than the Transaction pooler, which
is tuned for serverless. If you'd rather use the Transaction pooler (port 6543) for
`DATABASE_URL`, add `?pgbouncer=true` to it and keep `DIRECT_URL` on a non-pgbouncer
connection — `prisma migrate` needs that.

**Default reset password.** Put `DEFAULT_RESET_PASSWORD` in the server's
`.env` (or `.env.production.local`) and restart with `pm2 restart <app> --update-env`.
New accounts (Create portal account, Import Users, People → Create account)
and Reset password then get it instead of a random password, and it's never
shown in the browser. Either way the account must choose its own password at
the next sign-in (`User.mustChangePassword`; every page, action and API route
sends it to `/change-password` until then). A Microsoft sign-in before that
switches the given password off (Microsoft only) and clears the flag. Keep the
value out of every committed file.

**Database connections.** Each copy of the app (every pm2 instance, every
`npm run dev`) keeps its own pool. All copies share Supabase's session
pooler, which refuses new sessions once its pool size is reached
(`EMAXCONNSESSION`). The app always caps its pool (`lib/db-pool.ts`):

1. `connection_limit` in `DATABASE_URL`, if it's there;
2. otherwise `DB_CONNECTION_LIMIT`;
3. otherwise 5 per copy on a server, and 2 in development.

Without a cap, Prisma would open up to 2 × CPU cores + 1 per copy (17 on an
8-core machine). To choose the number:

- **Limit per copy** = (Supabase pool size − 5) ÷ the number of copies in
  `pm2 list`. Find the pool size under Supabase → Database → Settings →
  Connection pooling.
- The 5 kept free cover the dashboard, migrations, the nightly backup and
  dev servers.
- For example: with a pool of 20 and 2 copies, the limit is 7.

Set `DB_CONNECTION_LIMIT` in the server's `.env` and restart the app. Settings →
Jobs & Email shows the limit in force. In tests, 5 connections handled 48
page loads at once as fast as 17 did.

Stop the dev server with Ctrl+C. If only `npm` or `next dev` is killed, the server
they started notices within a few seconds and exits too
(`lib/dev-leftover-guard.ts`); it used to run on unseen and hold its database
connections until the pooler ran out (`EMAXCONNSESSION`).

Log in at `http://localhost:3000/login` with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`
from `.env`.

To add another PM:

```bash
npm run create-user -- someone@bs23.com "Their Name"   # or Admin > Users in the app
```

This prints a one-time temporary password. There's no self-serve signup; a Super Admin
creates accounts and resets passwords from **Admin > Users**, matching the "handful of
PMs, no enterprise auth" requirement.

Wrong passwords are limited per account and per client address
(`lib/login-limit.ts`, counted in the `LoginAttempt` table). The address is read
from the last `X-Forwarded-For` entry, the one our own proxy adds. Set
`TRUSTED_PROXY_HOPS` to the number of proxies in front of the app (default `1`),
or to `0` if it's reached directly, where that header can be faked; the
per-address limit is then off. nginx must pass the header on:
`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`. Private and
loopback addresses are never limited, only the accounts tried from them.

### Error messages

In production Next.js hides the text of an error thrown in a server action, so
people would see "Minified React error #441". `lib/user-error.ts` carries the
messages meant for them:

- **Server actions**: `throw new UserError("Pick a role from the list.")`. Any
  other error stays hidden, so never put secrets or raw technical errors in one.
- **Screens**: `errorText(err, "Couldn't save the link.")`. For a hidden error it
  shows that text and a reference, which is the `digest` beside the full error in
  the server's log.
- **Calls with nowhere to show an error**: `useActionTransition()` instead of
  React's `useTransition()` (`components/ui/action-errors.tsx`). It shows the
  reason over the page; without it React replaces the whole page.

`lib/user-error.test.ts` fails when code goes back to the plain versions.

## Deploying to the server

The server's update script runs `git pull`, `npm i`, `npx prisma generate`,
`npm run build` and `pm2 restart`. `npm run build` (`scripts/build.mjs`)
applies pending migrations with `prisma migrate deploy` before `next build`,
so a deploy never runs new code on an old database; if a migration fails, the
build stops and the previous build keeps running. Before deploying a release
that contains migrations, run a fresh backup (Actions → Nightly backup → Run
workflow).

Backups run nightly on GitHub Actions. Each one is restore-checked,
encrypted, and kept for 30 days. Setup, the monthly restore drill and the
disaster restore steps are in [docs/BACKUPS.md](docs/BACKUPS.md).

It migrates only on a Linux machine building `main`. It skips CI, builds with
no database configured (the Docker image), other branches, and macOS/Windows,
so a developer's `npm run build` never changes the shared database.
`MIGRATE_ON_BUILD=1` forces it on (not in CI); `MIGRATE_ON_BUILD=0` turns it off.

**Uptime monitoring.** `GET /api/health` needs no sign-in and returns 200 with
`{"status":"ok"}` when the portal can reach its database and the database has
every migration of the running build. Otherwise it returns 503 with a `reason`,
and the server log has the details:

- `database`: it can't be reached, or took more than 5 seconds to answer.
- `migrations`: the code is newer than the database; run `npx prisma migrate deploy`.

Point an uptime monitor at `https://<portal>/api/health` and alert on anything
but 200 (no answer means the app itself is down). The result is reused for 10
seconds, so checking every minute is fine.

The experimental AI assistant is on for `next start` servers: the committed
`.env.production` sets `AI_ASSISTANT_ENABLED=true`. Next.js reads that file
ahead of the server's `.env`, so to turn it off change it there in a PR, or on
the server put `AI_ASSISTANT_ENABLED=false` in `.env.production.local` or the
pm2 environment and restart (`pm2 restart <app> --update-env`). Docker stays
off unless the variable is passed in (see below). It shows only to Super Admin and each
project's PM, and needs Chrome or Edge with WebGPU. Settings → Jobs & Email shows
whether it's on.

### Node.js version

Next.js 16 needs **Node.js 20.9 or newer**. Use 24, the version CI and the Docker
image run on; 18 and 20 no longer get security fixes. `npm run build` checks this
first: on an older Node.js it stops before migrating or building anything.

**Upgrade the server's Node.js before the update that brings in Next.js 16**, not
after. That update's `npm i` replaces the installed Next.js before the build stops, so
on an old Node.js the running portal carries on but couldn't start again after a
reboot. The build before the upgrade (Next.js 14) runs on Node.js 24 too:

1. `node -v` on the server. 20.9 or newer: nothing to do.
2. Otherwise install Node.js 24 the way the current one was installed (nvm, the
   NodeSource package, …).
3. pm2 keeps the Node.js it was started with. Run `pm2 save`, then `pm2 update` (with
   nvm, reinstall it first: `npm i -g pm2`), and check the **node.js version** line of
   `pm2 show <app>`.
4. Open the portal, then run the update as usual.

### File storage

Evidence files, status reports and closing reports are kept in a private
Supabase Storage bucket once it's set up (`lib/file-storage.ts`), so the
database and its backups stay small. Until then they're kept in the database,
which needs no setup.

1. In the Supabase dashboard, create a **private** bucket (default name
   `evidence`).
2. Add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (and
   `SUPABASE_STORAGE_BUCKET` if the bucket has another name) to the server's
   `.env`, and the same two as secrets of the backup workflow
   (`docs/BACKUPS.md`). Restart the app and the jobs worker.
3. New files go straight to Storage. The job **Move files to Storage** moves
   the ones already in the database, up to 100 every 15 minutes, oldest
   first. It reads each copy back and compares it before clearing the
   database's copy; a file that fails stays in the database for the next run.
4. Settings → Jobs & Email → File storage shows how many files are in each
   place. The database's space comes back as Postgres reuses it (or after a
   `VACUUM FULL` of `EvidenceFile`, `StatusReport` and `ClosingReport`).

Downloads always go through the portal's own routes, which check access
first; the bucket is never public. Deleting a report, an evidence file or a
project (permanently) also removes its files from Storage.

### Background jobs

The scheduled jobs (alerts, digests, status reports, Jira sync and the rest)
run in the **jobs worker**, a process of their own: `dist/jobs-worker.cjs`,
built by `npm run build` from the same code (`scripts/jobs-worker.ts`,
`lib/jobs/worker.ts`). Restarting or redeploying the web app no longer stops
a job half way.

- It reads the same `.env` files as `next start` and checks for due jobs once
  a minute.
- On `pm2 stop`/`restart` (SIGINT or SIGTERM) it lets the running job finish,
  up to 10 minutes, and leaves the rest for its next start. A job cut off
  anyway is retried after 30 minutes.
- It records a heartbeat every 30 seconds. Settings → Jobs & Email shows whether
  it runs, on which machine, and warns when it runs an older build than the
  web app.
- While the heartbeat is recent, the web app's own scheduler
  (`JOBS_ENABLED=true`) stands aside; if the worker stops, the web app takes
  over within about 3 minutes. Either way each run is claimed once.
- It refuses to start on macOS or Windows, where `.env` points at the shared
  database, unless `JOBS_WORKER_ALLOW_LOCAL=1`.

**On the pm2 server, Run update is enough.** When `npm run build` builds
`main` on a Linux machine that has pm2, it starts or restarts the worker as
`portal-jobs` (`scripts/pm2-jobs.config.cjs`, 10-minute kill timeout) and runs
`pm2 save`. No `.env` change is needed. After the first update, Settings → Jobs &
Email should say the jobs worker runs them.

- `JOBS_WORKER_ON_BUILD=0` turns this off; `JOBS_WORKER_ON_BUILD=1` turns it
  on elsewhere (another branch, or a Mac with `JOBS_WORKER_ALLOW_LOCAL=1`).
  CI builds never start it.
- If pm2 fails, the build only warns. Start it by hand from the app folder:
  ```bash
  pm2 startOrRestart scripts/pm2-jobs.config.cjs && pm2 save
  ```

**Docker:** `docker compose up` starts the worker as the `jobs` service, with
a 10-minute stop grace period. `JOBS_ENABLED` is off for the web app there.

### Error tracking

Server and browser errors can be sent to Sentry (sentry.io) or a
self-hosted GlitchTip. Both use the Sentry SDK, so the portal works with
either; the DSN decides where errors go. It is off until you set a DSN.

**What gets reported:**

- Errors in pages, server actions and API routes.
- Errors in people's browsers.
- Failed background jobs.
- Anything the server logs with `console.error`, such as a failed alert email.

**Privacy:**

- Only the method and the path of the page are sent. Cookies, headers,
  request bodies, query strings and IP addresses are not.
- Email addresses, database passwords and bearer tokens in error messages
  are masked.
- No performance tracing and no session replay.
- The rules are in `lib/error-tracking-core.ts`, with tests.

**Choosing where errors go:** error messages and stack traces leave the
company network.

- **GlitchTip, self-hosted**, keeps them in-house but needs a small server.
- **Sentry's free plan** needs no server. Pick the EU region if data should
  stay in the EU.

**Turning it on:**

1. Create a project (platform: Next.js) and copy its DSN.
2. Put the DSN in the server's `.env` as `NEXT_PUBLIC_SENTRY_DSN`. Optionally
   set `NEXT_PUBLIC_SENTRY_ENVIRONMENT` too, for example `production`.
3. Run the usual update: `npm run build`, then `pm2 restart`. The DSN is
   read when the app is built, so changing it means a rebuild. With Docker,
   `docker compose up --build` passes it into the build.
4. Open Settings → Jobs & Email. It should say error tracking is on. Click
   **Send a test error**: it says whether the error tracker accepted the
   test.

**Without a DSN**, the build leaves the error-tracking code out entirely.
With a DSN, each page loads about 66 kB more JavaScript, gzipped. Browsers
cache it after the first visit.

**Readable stack traces (optional):** set `SENTRY_AUTH_TOKEN`,
`SENTRY_ORG` and `SENTRY_PROJECT` before building. For GlitchTip or a
self-hosted Sentry, also set `SENTRY_URL`. The build then uploads source
maps, so stack traces show the real code. Without these settings, browser
stack traces point into minified code, and no source maps are made.

Each error is tagged with the commit the server runs, so you can tell which
release it started in. Ad blockers can stop some browser errors from being
sent; server errors are always sent.

## Docker

```bash
cp .env.example .env      # set DATABASE_URL/DIRECT_URL, NEXTAUTH_SECRET, seed admin vars
docker compose up --build
```

Data lives in Supabase, not in the container, so there's no local volume to manage.
Migrations and the initial admin seed run automatically on container start
(`docker-entrypoint.sh`).

## Regenerating the PM Plan docx template

`templates/pmp-plan-template.docx` is a **generated file** — `../PMP_Template.docx`
(the original BS23 template) with its bracket placeholders (`[Project Name]`, etc.)
turned into `docxtemplater` merge tags (`{project_name}`), and its three sample
tables (Stakeholders, Communications, RACI) turned into row-loop templates. It's
committed to the repo so the running app has no Python dependency.

If the upstream `PMP_Template.docx` changes, regenerate it:

```bash
python3 -m pip install python-docx
python3 scripts/prepare_pmp_template.py
```

Then check the paragraph/tag mapping in the script still lines up (it asserts on
run counts and will fail loudly if the template's structure changed).

## Deliberate deviations from the spreadsheet

- **Timeline sheet** — folded into the Dashboard as a small per-stage timeline
  strip instead of a 9th module (it's derived Gantt data, not something PMs enter
  directly).
- **Total Contract Value** — the spreadsheet had two independent entry cells that
  weren't linked to each other. The portal uses a single `Project.contractValue`
  field, edited on Milestones & Payments.
- **Communications Plan escalation note** — the template's instructional sentence
  ("Include escalation path...") is now a labeled `Escalation Path` field,
  consistent with the other labeled fields in Charter/Methodology/Test
  Plan/Deployment Plan.
