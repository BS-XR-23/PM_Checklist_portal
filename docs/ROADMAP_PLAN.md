# Portal Roadmap Plan

Source: roadmap discussion, 2026-12-15. Scope: the current team's portal. This plan is not
about rolling out to the whole company. It covers presales insight, team management,
backend/infra hardening, client collaboration and day-to-day usability.

Each item has an ID (e.g. `P2.3`) so dependencies can point at it. Sizes are rough:
**S** ≤ 1 day · **M** 2–4 days · **L** 1–2 weeks.

> Every schema change is verified on staging or a throwaway PGlite first, and every prod
> migration gets a `pg_dump` backup and a dry run (see `FIX_PLAN.md` Phase 0).

## Status (2026-12-21)

**23 of 39 done, 4 partly done, 12 to do.** Done means merged into `main`, not
necessarily deployed. Each item below is ticked when its pull request is merged.

Merged but waiting on the server (README and the linked docs say how):

- **First, Node.js 20.9 or newer on the server** (24 recommended), before the update that
  brings in #64 (README, "Node.js version").
- Then Run update deploys #41–#65 and their migrations; take a backup first.
- Files move to Storage once `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set (#46).
- Error tracking turns on once `NEXT_PUBLIC_SENTRY_DSN` is set before a build (#38).
- Backups run once the `backup` environment's secrets are set (#36, `docs/BACKUPS.md`).

Also merged, outside the plan:

- CSV and Excel imports keep dates and digits as typed (#28).
- The Jira file import keeps the portal's hours when Jira has none (#32).
- The Jira file import can create missing sprints and update titles (#33).

---

## Architecture breaks: read before starting

These items change an existing design decision, a shared data shape, or a framework
contract. Each one needs a short agreement before coding.

| # | Change | What breaks or changes | How to handle it |
|---|---|---|---|
| A1 | **Client becomes a record** (P1.1) | `Project.client` and `PresalesProject.client` are free text, used in 21 files (~53 places): the status and closing `.docx` reports, the Portfolio table and its Excel export, AI client emails, reminders, the Teams channel set-up, and the presales and project lists | Expand and contract: add `Client` and a nullable `clientId`, backfill with an Admin "merge duplicates" screen (Acme / ACME Ltd), switch reads, keep the text column as a fallback, and drop it only in a later release. Report output must stay identical. |
| A2 | **Clients sign off without module Write** (P4.1, P4.2) | `CLIENT` is read-only *by default* (`DEFAULT_CLIENT_PERMISSIONS` in `lib/rbac-core.ts`), but a Super Admin can already set any module to Write for a client, and nothing in `computeModuleAccess` caps it. Using that for sign-off would also let the client edit the milestones themselves. | Add dedicated sign-off server actions with their own check ("client member of this project, this item awaiting sign-off"), not module WRITE. Check production for clients who already hold Write, and decide whether to cap clients at Read. Extend `tests/isolation.integration.test.ts` to cover both. |
| A3 | **Sign-off becomes its own record** (P4.1) | Sign-off is a status the PM sets, in three places: `MilestonePayment.clientSignoff`, `ChangeRequest.clientSignoff` and `Release.uatSignoffStatus`. The two `clientSignoff` fields are used in 11 files, including the milestone and CR pages, the CR export, the QMS view, CR warnings and the closing report. A signed UAT release also completes a checklist item (`lib/uat-signoff.ts`). The milestone status sits on the payment row, although a client with Read Limited access can't see payments (the default client access can). | New `SignoffRecord` table (item type, item, decision, who, when, comment, evidence). The three existing fields stay and are set from the latest record, so current readers and the UAT checklist rule keep working. |
| A4 | **Staffing gains allocation %** (P3.1) | Reverses the documented decision "a reference roster, not a capacity tool" (README, `lib/overload.ts`). `SprintAllocation.allocationPct` already exists, which risks two sources of truth. | The engagement % is the *planned* default and the sprint allocation is the *actual* for that sprint (prefilled from the engagement). Allocation never affects access: `lib/staffing-access.ts` stays date-based only. Update the README and comments. |
| A5 | **Files leave Postgres** (P1.5) | `StatusReport.docx` and `ClosingReport.docx` are required `Bytes` columns, and `EvidenceFile.bytes` is the fallback. pg_dump no longer contains the files. | Make the columns nullable and add `storageKey`. A one-off job moves existing rows. Download routes read from either place. **Backups must now include the storage bucket** (P0.6). |
| A6 | **Jobs leave the web process** (P1.6) | `instrumentation.ts` starts the ticker inside Next.js, so `pm2 restart` stops jobs mid-run. | A separate `worker` entry (pm2 app / compose service) calls the same `lib/jobs/runner.ts`. `JobRun` claims already prevent double runs, so both can run during the switch-over. Then set `JOBS_ENABLED=false` on the web app. |
| A7 | **Health is stored, not only computed** (P1.4) | README rule: health has *one* definition (`lib/project-health.ts`). | The snapshot job must call the same functions as the dashboard and portfolio. Never copy the formula. |
| A8 | **Search crosses modules** (P5.1) | A single search box could leak risks or CRs to clients and guests. | Every result type is filtered through `lib/rbac.ts` module access. Measured with P5.1: plain `ILIKE` is fast enough, so no `pg_trgm` extension or migration. |
| A9 | **Teams messages need a different route** (P4.4) | Graph app-only permissions (used by `ms-workspace.ts`) **cannot post** channel messages. Classic O365 incoming-webhook connectors are being retired. | Use a Teams **Workflows** webhook URL per channel, stored encrypted like the Jira token (`lib/integrations/secrets.ts`), and add it as another delivery channel in `lib/notify.ts`. A Teams bot is the heavier alternative. |
| A10 | **Next.js 16 / Prisma 6** (P6.x) | Next 15 and 16: `params`, `cookies()` and `headers()` become async (~45 pages) and React 19 is required (check tiptap, recharts, next-auth v4). Prisma 6: `Bytes` becomes `Uint8Array` instead of `Buffer`. | Do it last, on its own branch. Do Prisma 6 **after** P1.5 so fewer `Bytes` paths remain. |

---

## Dependency map

```
P0 Safety & infra ─────────────────────────────── needed before any schema change
 │
 ├─ P1.1 Client record ──────┬─ P2.4 Client page
 │                           ├─ P2.5 Lead from delivery
 │                           └─ P2.1 Presales dashboard (revenue by client)
 ├─ P1.2 Presales history ───┬─ P2.1 Presales dashboard (funnel, cycle time)
 │   P1.3 App settings (FX)  └─ P2.2 Portfolio pipeline / P2.3 revenue outlook
 ├─ P1.4 Health snapshots ───── P2.6 Trends & early warnings
 ├─ P1.5 Files out of DB ────── P6.2 Prisma 6
 └─ P1.6 Worker process ─────── runs the new jobs (P1.4, P2.6, P4.3)

P3.1 Allocation % ─┬─ P3.4 Team heatmap ─┬─ P3.5 Availability / bench
P3.2 Skills        │                     ├─ P3.6 Tentative bookings ← P2.x presales
P3.3 Leave/holiday ┘                     ├─ P3.7 Resource requests
                                         └─ P3.8 Cross-project timeline (overlay)

P4.1 Client sign-off (A2, A3) ── P4.2 CSAT survey ── P2.4 Client page (scores)
P5.6 Lessons library ── P5.7 Estimate benchmarks ← P1.1 (by client), WBS/SPI data

P1.1 Client record ───── P5.1 Search (client results)
P3.7 Resource requests ─┬─ P5.2 My Work (approvals and sign-offs)
P4.1 Client sign-off ───┘
```

---

## Phase 0: Safety and infra hardening (do first)

Small changes that remove real risk. No new features. Phase 1 needs P0.1.

- [ ] **P0.1** Restore staging (or create a new Supabase project); point local `.env` at it, never at prod. Supersedes the open item in `FIX_PLAN.md` Phase 0. **M**
  - [x] Scrubbed refresh from the nightly backup (#40, `docs/STAGING.md`). It refuses the live database.
  - [ ] Create the new Supabase project and fill it.
  - [ ] Point local `.env` at it.
- [x] **P0.2** Login rate limit and lockout for email/password (`lib/auth.ts` `authorize`): per account and per IP, with backoff. Use a DB table (`LoginAttempt`), not memory, so it still works with more than one instance. Audit-log lockouts. **S**
  Done in #30 (adds the `LoginAttempt` table; deploy after a backup). Set `TRUSTED_PROXY_HOPS` on the server if there isn't exactly one proxy.
- [x] **P0.3** Replace `xlsx` 0.18.5, which has known prototype-pollution and ReDoS flaws and parses user uploads. Prefer SheetJS 0.20.x from its own CDN tarball (same API, 9 files touched) over a rewrite to exceljs. Run the import/export tests. **S**
  Done in #29. Installs now need access to `cdn.sheetjs.com`, and `npm audit` no longer reports on this package.
- [x] **P0.4** Prisma connection limits: `connection_limit` / `pool_timeout` on `DATABASE_URL`. Fix the dev-restart leak behind EMAXCONNSESSION. **S**
  - [x] Dev leak (#34): a force-killed `npm` or `next dev` left the server running with its connections. In development the server now stops within 2 seconds of losing its launcher. Not in production builds.
  - [x] Connection limit (#39): 5 per copy on a server unless `DATABASE_URL` or `DB_CONNECTION_LIMIT` says otherwise. The total is the limit × copies; the README shows how to choose it from the Supabase pool size.
- [ ] **P0.5** Monitoring: `/api/health` (app plus DB ping, no auth, no data), error tracking (Sentry free tier or self-hosted GlitchTip), and an uptime check that alerts the team. **S**
  - [x] `/api/health` (#31): also fails when the database is missing a migration of the running build.
  - [ ] Uptime monitor pointed at `/api/health`, and who gets the alerts.
  - [x] Error tracking (#38): Sentry or GlitchTip, whichever the DSN points at. Off until the DSN is set.
- [ ] **P0.6** Automated daily backups (DB **and** storage bucket) to a separate location with retention. Move the `prod-backup-*.dump` files out of the project folder. Test one restore. **M**
  - [x] Nightly encrypted backups of the database and Storage files on GitHub Actions, checked by a restore in the job, kept 30 days (#36, `docs/BACKUPS.md`).
  - [ ] Test one restore by hand (the monthly drill), then move the `prod-backup-*.dump` files out of the project folder.

## Phase 1: Foundations (shared building blocks)

Mostly backend. Phases 2–5 build on these.

- [x] **P1.1** `Client` record: name, contacts, industry, notes, `clientId` on Project and PresalesProject, an Admin merge-duplicates screen, and a client picker in the new-project and new-deal forms. See **A1**. **L**
  Done in #47: Admin → Clients (Super Admin). The migration makes one record per distinct name and links existing projects and deals; their `client` text stays in step (A1, expand step).
- [x] **P1.2** Presales data fixes: **M**
  - `PresalesStageChange` table (from, to, at, by), written on every stage, outcome or hold change;
  - `closedAt` for won/lost;
  - `lostReasonCategory` (Price, Timeline, Competitor, Scope, No decision, Other) plus the existing note;
  - **backfill** from `AuditLog`: stage moves from the `diff: { before, changes }` on edits, and `closedAt` from the time of the "as Won" / "as Lost" entries, which store only a summary and no diff. History goes back only as far as the audit log does.

  Done in #42. The migration reports deals whose history it could not match.
- [x] **P1.3** `AppSetting` table plus an Admin screen: FX rate (now hard-coded at 122 in `lib/presales-stage.ts`), and later thresholds and working calendar defaults. **S**
  Done in #41: Admin → Portal settings (Super Admin only). Thresholds and calendar defaults come with the items that need them.
- [x] **P1.4** `HealthSnapshot` table and a weekly job: RAG, SPI, Governance %, Delivery %, open high risks and overdue items per project. See **A7**. **M**
  Done in #43: job "health-snapshot", Thursdays 18:00, built by the Portfolio's own row code.
- [x] **P1.5** Move all files to Supabase Storage: status reports, closing reports, fallback evidence. Migrate existing rows. See **A5**. **M**
  Done in #46: job "file-storage" moves existing files, 100 every 15 minutes, checking each copy first. Without the Storage settings, files stay in the database.
- [x] **P1.6** Separate worker process for jobs. See **A6**. **S**
  Done in #44: `dist/jobs-worker.cjs`. #45 makes Run update start it under pm2, and the web app's scheduler stand aside while it runs, so `JOBS_ENABLED` needs no change.

## Phase 2: Presales and Portfolio insight

Requires P1.1–P1.4.

- [x] **P2.1** Presales dashboard: **L**
  - funnel with conversion % per stage;
  - value by stage, source, lead type, practice area, industry, deal owner and client;
  - win rate over time, top lost reasons, average deal size;
  - average sales cycle and time in stage;
  - forecast by close month, split into Commit / Best case / Pipeline;
  - deal ageing (deals stuck in a stage).

  Done in #48: `/presales/dashboard`, same roles as `/presales`.
- [x] **P2.2** Pipeline section on the Portfolio: open leads, value, weighted value, expected wins in the next 90 days. Same role rules as `/presales` (never Client or Guest). **S** The full dashboard is under Presales; the Portfolio's Summary tab has presales in brief.
  Done in #49, under Billing & Cash.
- [ ] **P2.3** Revenue outlook on the Portfolio: contracted billing forecast plus weighted pipeline, month by month. **M**
- [x] **P2.4** Client page:
  - all projects (past and current) and open deals;
  - contract value, collected, outstanding;
  - satisfaction scores (once P4.2 lands).

  **M**
  Done in #50: `/clients` and `/clients/[id]`, for the Portfolio's roles. Satisfaction scores still wait for P4.2.
- [x] **P2.5** "Create presales lead" from a change request or a closed project, carrying over the client, context and value, linked back to its source. **S**
  Done in #51: from a CR on the CR Log, or from Reports → closing tab. A project's PM or a Super Admin starts it; one live lead per CR.
- [x] **P2.6** Health trends and early warnings: trend arrows on the Portfolio and Dashboard, plus an alert when SPI falls three sprints in a row or health worsens two weeks running. **M**
  Done in #53: arrows compare with last week's snapshot; job "health-warnings" alerts the PMs, Super Admin, Admin and Management on working days.

## Phase 3: Team management

Requires agreement on **A4**. P3.6 also needs Phase 2.

- [ ] **P3.1** Allocation % on staffing rows (planned); prefill sprint allocations from it. **M**
- [ ] **P3.2** Skills on Person (tag list, managed by Admin) and search by skill. **S**
- [ ] **P3.3** Leave and public holidays: person leave and a BD holiday calendar. Centralise the working-days rule (now `DIGEST_SKIP_WEEKDAYS`). Sprint capacity uses real working days. **M**
- [ ] **P3.4** Team page: person × week heatmap (over-booked / partly free / bench), filtered by role, skill and project. **L**
- [ ] **P3.5** Availability: "free from date X", "leaving a project in 30 days", and a bench list. **S**
- [ ] **P3.6** Tentative bookings on presales deals (shown hatched on the heatmap) that turn into staffing rows on Win. **M**
- [ ] **P3.7** Resource requests: the PM asks for a role, dates and %, and the resource owner assigns someone or declines. Notifications included. **M**
- [ ] **P3.8** Cross-project timeline on the Portfolio: projects, milestones and releases, with the team-load overlay from P3.4. The plain timeline can ship earlier, without the overlay. **M**
  - [x] The plain timeline: Portfolio → Timeline (#63).
  - [ ] The team-load overlay, after P3.4.

## Phase 4: Client collaboration and communication

Requires agreement on **A2**, **A3** and **A9**.

- [ ] **P4.1** Client sign-off in the portal for milestones and UAT, and for change requests if agreed (clients can't see the CR log by default): Approve or Reject with a comment and timestamp, plus a reminder email to the client. The record becomes evidence for QMS and invoicing. **L**
- [ ] **P4.2** Satisfaction survey after each signed-off milestone (two questions plus a comment). Results go to the Client page, the closing report and the Portfolio. **M**
- [ ] **P4.3** Sign-off chasing: an auto-flag action item when a deliverable waits more than N days for the client. Uses the worker (P1.6). **S**
- [ ] **P4.4** Teams channel notifications: high risk raised, milestone overdue, sprint closed, report generated, sign-off received. Configured per project on Setup → Integrations. **M**

## Phase 5: Usability and knowledge

P5.3–P5.5 have no dependencies beyond Phase 0 and can run alongside other phases. P5.1 and P5.2
can start early too, but each has a part that waits:

- **P5.1** client results need the Client record (P1.1).
- **P5.2** resource requests (P3.7) and in-portal client sign-off (P4.1) join its lists when they're built.

- [x] **P5.1** Global search plus a Ctrl+K quick jump across projects, deals, clients, people, risks, CRs and tasks. See **A8**. **L**
  - [x] Ctrl+K search over projects, deals, clients and people, by role (#54). Plain `ILIKE`: names are few enough not to need `pg_trgm`.
  - [x] Risks, CRs and tasks, filtered by each project's module access (#55). `ILIKE` again: about 20 ms with 20,000 tasks and 5,000 risks, so no `pg_trgm`.
- [x] **P5.2** My Work as a daily home page: today / this week / waiting on me / waiting on others, plus pending approvals and sign-offs. **M**
  - Uses the states the portal already has (change requests, milestones, releases, UAT, escalations). P3.7 and P4.1 add resource requests and in-portal client sign-off to the same lists.
- [x] **P5.3** Saved filters and views on large tables (tasks, risks, presales, people), per user. A new `SavedView` table. The risk register also gets search, level and owner filters. **M**
- [x] **P5.4** Guided first-week wizard for a new project: setup → team → milestones → PM Plan, with a progress bar. **M**
- [x] **P5.5** In-app help: a "?" on each page that opens the matching `USER_GUIDE.md` section, and the full guide at `/help`. Staff only: the guide explains how client and guest access is limited (#56). **S**
- [x] **P5.6** Lessons-learned library: lessons tagged (estimation, client, technical, team, process) across all closed projects, searchable, and suggested when a similar project starts. **M**
- [x] **P5.7** Estimate benchmarks: estimate vs actual by project type and feature, from WBS and SPI history. Shown on presales deals (not in SRS to WBS as first planned: that was removed, since the WBS comes from the tech team or Jira). **L**

## Phase 6: Platform upgrades

Last, each on its own branch. See **A10**.

- [x] **P6.1** Next.js 16 plus React 19 (async request APIs; check tiptap, recharts and next-auth v4) (#64). **L**
  - Planned as Next.js 15, but its security fixes end on 31 Jan 2027. The server needs Node.js 20.9 or newer **before** this is deployed (README, "Node.js version").
- [x] **P6.2** Prisma 6 (`Bytes` → `Uint8Array`); after P1.5 (#65). **M**
  - Stay on 6 for now. Prisma 7 replaces the database driver and connection pool, so it needs its own item once 8 is stable.

---

## Suggested order

1. **Phase 0** (all of it).
2. **Phase 1**, then **Phase 2**: the most visible result for management.
3. **P5.1–P5.5** alongside, filling gaps between larger items. Client results in P5.1 follow P1.1; approvals and sign-offs in P5.2 follow P3.7 and P4.1.
4. **Phase 3**, once **A4** is agreed.
5. **Phase 4**, once **A2**, **A3** and **A9** are agreed.
6. **P5.6–P5.7**, then **Phase 6**.

## Decisions needed before the phase starts

| Phase | Decision | Owner |
|---|---|---|
| 1 | Who merges duplicate clients (Admin only?) | Product owner |
| 2 | Who sees revenue outlook (same as Portfolio, or Super Admin and Management only)? | Management |
| 3 | Agree to reverse "not a capacity tool" (**A4**); who is the resource owner who approves requests | PMO |
| 4 | May clients sign off in the portal (legal/contract weight of a click-approval)? Does that include change requests? Should clients be capped at Read otherwise (**A2**)? Teams Workflows webhook allowed by IT? | PMO + IT |
