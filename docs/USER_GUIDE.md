# PM Checklist Portal — User Guide

A knowledge-transfer reference for BS23's XR Project Management Portal. It
explains **every feature**, **who can see and do what**, and **how the
numbers on screen are calculated** — written so a PM can onboard a new
teammate without reading code.

---

## Table of Contents

1. [What this portal is for](#1-what-this-portal-is-for)
2. [Two concepts to get right](#2-two-concepts-to-get-right)
3. [Roles & Permissions](#3-roles--permissions)
4. [Getting started](#4-getting-started)
5. [Projects list](#5-projects-list)
6. [Inside a project — Dashboard](#6-inside-a-project--dashboard)
7. [Checklists](#7-checklists)
8. [Milestones & Payments](#8-milestones--payments)
9. [Risk & CR](#9-risk--cr)
10. [Dependencies](#10-dependencies)
11. [Delivery (Tasks, Sprints, Code reviews, Releases, UAT)](#11-delivery)
12. [Budget Tracker (removed)](#12-budget-tracker-removed)
13. [PM Plan](#13-pm-plan)
14. [Decisions & Action Items](#14-decisions--action-items)
15. [Team & Resourcing](#15-team--resourcing)
16. [Escalations](#16-escalations)
17. [Activity Log](#17-activity-log)
18. [Presales pipeline](#18-presales-pipeline)
19. [My Engagement](#19-my-engagement)
20. [Portfolio](#20-portfolio)
21. [My Work](#21-my-work)
22. [Admin tools](#22-admin-tools)
23. [Login & account](#23-login--account)
24. [Cheat sheet: how the numbers are calculated](#24-cheat-sheet-how-the-numbers-are-calculated)
25. [Quick answers to "why can't I see X?"](#25-quick-answers-to-why-cant-i-see-x)
26. [Setup tab](#26-setup-tab)
27. [Alerts, email digest and calendar](#27-alerts-email-digest-and-calendar)
28. [Reports: status, sprint, UAT and CPI](#28-reports-status-sprint-uat-and-cpi)
29. [Sprint retros](#29-sprint-retros)
30. [What the portal does by itself](#30-what-the-portal-does-by-itself)
31. [Entering data faster](#31-entering-data-faster)
32. [Closing report](#32-closing-report)
33. [Integrations: Jira, Microsoft 365 and the pipeline](#33-integrations-jira-microsoft-365-and-the-pipeline)
34. [AI assistant (experimental)](#34-ai-assistant-experimental)

---

## 1. What this portal is for

A **daily working tool for a Project Manager** on fixed-budget XR projects —
it replaced the old `PM_Checklist_Tracker.xlsx` and generates the BS23
`PMP_Template.docx` Project Management Plan. It is **not** a task tracker for
the whole team: day-to-day engineering tasks stay in Jira; the portal holds
the governance, delivery, and commercial picture.

- **Checklists** — the standard stage-by-stage governance process (PM,
  QA & Testing, DevOps, Creative & XR, Development).
- **Milestones & Payments** — what the project delivers to the client, when,
  and how it gets paid.
- **Delivery** — WBS tasks, sprints, releases, and UAT, with schedule
  tracking (SPI).
- **PM Plan** — the formal plan, exported back to Word.
- **Risks, CRs, Dependencies, Decisions, Action Items** — the PM's registers.
- **Presales** — deals before they become projects; a won deal becomes a
  project automatically.
- **Portfolio** — one health picture across every project for management.
- A full **audit trail** of every change.

## 2. Two concepts to get right

These are the ideas people most often mix up. Each has exactly one home.

| Concept | What it is | Example | Where it lives |
|---|---|---|---|
| **Milestone** | A client-facing delivery commitment. Carries dates, status, owner, **payment %, invoice status, client sign-off**. | "Phase 1 MVP delivered" | **Milestones & Payments** tab (everything else only reads it) |
| **Gate (G0–G6)** | The PMO stage-gate framework — formal sign-off evidence per phase. | "G4 UAT Ready" | **PM Plan** → PMO Health & Control Gates |

And two progress numbers, always shown side by side:

| Number | Meaning | Calculated from |
|---|---|---|
| **Governance %** | How much of the process has been followed | Checklist items completed ÷ tracked items |
| **Delivery %** | How much of the actual product work is done | Story points done ÷ total WBS story points |

## 3. Roles & Permissions

What someone can do comes from two layers: their **level** across the portal,
and on each project they're on, their **project role** there.

| Level | Opens projects | Can change | Notes |
|---|---|---|---|
| **Super Admin** | Every project | Everything | Only level that creates/archives/deletes projects, changes settings, the Checklist Template and People, sees the global Audit Log and Jobs & Email, reopens closed sprints, sees competency figures, and makes someone Admin or Super Admin. |
| **Admin** | Every project (read) | Who's on each project and their project role; Project user and Guest accounts and their ticks; **Escalate** risks, issues and action items; the audited **Override** on checklist items; sprint names | Can't change a Super Admin's, an Admin's or Management's account, and can't make anyone Admin or Super Admin. Competency figures hidden. |
| **Management** | Every project (read) | Nothing | Read-only drill-down into every project except Decisions, Action Items and Activity. Sees the Portfolio, Presales and Clients (read-only) and People (read-only). No Portal accounts, My Work or My Engagement. |
| **Project user** | The projects they're on (every project with **View all projects**) | What their project role allows on each project | BS23 staff: PMs, leads, developers, designers, BAs. Being on a project's staffing plan puts them on it as a Member. |
| **Guest** | Only the projects they're added to, only the areas picked for them | Nothing: guests only read | Clients and other outside people. The staffing plan never gives a Guest access. Sees My Engagement (§19). |

**Ticks** add to a level. A Super Admin, or an Admin for Project user and
Guest accounts, sets them on Portal accounts (§22); only a Super Admin gives
or takes away **Sees money**:

| Tick | What it adds | Who can have it |
|---|---|---|
| **Presales & clients** | Add and work presales deals (§18); add clients and keep their contacts and notes (§20) | Admin, Management, Project user. Fixed on for Super Admin. Ticked automatically the first time a Project user is made PM on a project; untick it if they shouldn't have it. |
| **View all projects** | Read every project, like Management: every area **Read Limited** (money and Notes hidden; **Read Full** with **Sees money**), Decisions and Action items hidden. On their own projects they keep whichever is higher, this or their project role. | Project user (the levels above see every project already) |
| **Sees money** | Contract values, payments, rates and deal values on everything they can see: the Portfolio and its Summary, the projects list, client pages, the closing report, and inside projects (every **Read Limited** area becomes **Read Full**). | Admin and Management start with it; Project user. Always on for Super Admin, never for a Guest. A PM sees their own project's money without it. |

**Without Sees money:**
- Admin and Management read every project at **Read Limited**: money and Notes hidden.
- The Portfolio, its Summary and the Excel exports leave money out. Counts, health, stages and dates stay.
- The projects list and client pages show money only for the projects they're PM of.
- Presales deal values (and pipeline totals) stay for anyone with **Presales & clients**, who works deals. Without either tick, Presales and the client pages show deal counts instead.
- The closing report (Reports) can't be downloaded: it has the contract and payments.

**Project roles**, set on each project's Team tab (§15):

| Project role | Who | What they get on that project |
|---|---|---|
| **PM** | Project user | Everything, including the Setup, Team and Activity tabs. A Project user who is PM on at least one project also gets My Work, Lessons, People (read-only), QMS, retros, staffing and the daily reminder email. |
| **Tech Lead** | Project user | The co-owner. **Write** on the Dev, DevOps, QA & Testing and Creative & XR checklists, Delivery, Risks, Action items, Dependencies, Releases and UAT; **Read Full** on the Dashboard, PM Plan (with its budget) and Change requests (with rates); **Read Limited** on the PM checklist, Decisions and Milestones (dates, no money), so never the contract value or payments. Reads the Team and Activity tabs. Setup stays with the PM. Tech Leads added before this change started with the PM Plan and Change requests Read Limited and keep that until it's changed on the Team tab. |
| **Member** | Project user | What the staffing plan gives (below). |
| **Viewer** | Guest (or a Project user who should only read) | Only the areas picked for them; never writes. |

**Access from the staffing plan.** A Project user whose People record is on a
project's staffing plan (§15) gets that project as a Member, with no one
adding them: **Read Full** on the Dashboard (without the money), Delivery,
every checklist, Risks, Releases and UAT; **Write** on each checklist that has
items their roles own (a QA Lead edits the QA & Testing checklist); nothing on
Milestones & Payments, Change requests, PM Plan, Dependencies, Decisions or
Action items. It counts from when they're added, even with a later start date,
and **ends the day after their end date**. A Delivery Manager gets the same on
every project they oversee. Someone who's already PM or Tech Lead on the
project keeps that role.

**Per-area access** (Tech Lead, Member and Viewer), set on a project's Team tab:
`NONE` → `READ_LIMITED` → `READ_FULL` → `WRITE`. `READ_LIMITED` hides
financial fields and Notes. Presets: **Standard Client**, **Full Visibility
(Read-Only)**, **Tech Lead**, **No Access**. **Guests and Viewers only read:**
the Team tab doesn't offer them `WRITE`, and any `WRITE` a client or guest had
became `READ_FULL` in December 2026.

**A new Viewer** starts as one of these, picked when they're added:
- **Standard Client:** Dashboard, checklists and **Milestones** read-limited
  (the client sees each milestone's dates, status and sign-off, but not the
  contract value, payment amounts, invoice status or payment notes),
  Releases/UAT/Development checklist read-limited; Risk, CR, PM Plan,
  Decisions, Action Items, Delivery, Dependencies hidden. It used to give
  Milestones read-full, which showed the payments: clients added before
  this change keep that until someone changes their Milestones area on the
  Team tab.
- **Read limited everywhere:** every area read-limited.

"BA" isn't a separate level: Business Analysts running presales are Project
users with **Presales & clients**.

## 4. Getting started

- **No self-signup.** A Super Admin creates accounts (Admin → Portal accounts), one at
  a time or bulk-imported from CSV/XLSX. An Admin can create Project user and
  Guest accounts the same way.
- **Your first sign-in, and the first after a password reset,** opens on
  **Choose a new password**: type your own twice (at least 8 characters, not
  the one you were given), then it carries on as usual. Staff who sign in
  with **Microsoft** instead skip this: the password they were given stops
  working, and they keep using Microsoft.
- **Sidebar** shows only what you can reach.
- **Search** from any page: press **Ctrl+K** (⌘K on a Mac), or use Search at the
  top of the sidebar (the magnifier on a phone). Type at least 2 letters, choose
  with the arrow keys and press Enter; Esc closes it.
  - It finds **projects** and **deals** (by name or client), **clients** (by name,
    industry or contact person) and **people** (by name, title or email).
  - It also finds **risks and issues** (by description or mitigation), **change
    requests** (by code, title or description) and **tasks** (by WBS number or
    title). Add part of the project's name to narrow it down: "atlas login".
    Opening one takes you to it on its project's page, highlighted.
  - The words can be in any order, and all of them have to match.
  - Archived projects, won or lost deals, closed items and done tasks are
    included, with a tag. Deleted ones aren't.
  - You only find what you can open: clients are for Super Admin, Admin and
    Management; deals and people also for PMs; everyone else finds just their
    own projects. Risks, change requests and tasks follow your access to each
    project's tabs.
- **Help:** the **?** next to Search opens the part of this guide about the page
  you're on. It stays open while you work, and closes when you go to another
  page. **Open the full guide** shows all of it. Clients and guests don't have
  it.
- **Change your password** in **Settings** at the bottom of the sidebar (needs
  your current password; the new one needs at least 8 characters). If your
  account only signs in with Microsoft, there's no portal password to change.
- **When something can't be saved**, the portal says why, next to the field or in
  a message at the bottom of the page. If the message ends with a **reference
  number**, reload and try again; if it happens again, send that number to your
  Super Admin, who can find the cause in the server's log.
- **My Work** badge — how many of your own items are overdue or due today (§21). The **bell** at the top is for urgent alerts (§27).

## 5. Projects list

PMs see only their own projects. Management lands here after signing in; Super
Admin, Admin and PMs who lead a project land on My Work (§21).

Opens on **Active** projects, sorted **worst health first** (Critical → At
Risk → No data yet → Healthy), so what needs you is at the top. Archived
projects always sort below live ones.

**Top stats (active projects only):** **Active projects** with a health
split bar · **Needs attention** (Critical + At Risk, plus overdue items;
click it to filter) · **Contract value in flight** with paid to date ·
**Avg. Delivery** (mean Delivery % across projects with WBS story points).

**Filters:** Active / Needs attention / Completed (every tracked checklist
item done) / Archived / All / Deleted (Super Admin only), a search box
(project, client, or PM), a **Filters** panel (PM, client, stage, health),
and **Sort** (health, name, delivery %, next milestone, contract value).
**Cards** or **Table** view; your choice is remembered in this browser. In
the table, click a column header to sort, click again to reverse.

**Each card:** a coloured left edge for health, name, client, PM, a
**health label** with its reasons (e.g. "3 open high risks · SPI 0.50"),
the current **stage**, a red **"⚠ N overdue"** badge (overdue checklist +
action items), **Governance** and **Delivery** bars, **SPI**, the **next
milestone** (red when overdue), and contract value with % paid.
Client and Guest viewers see health, stage and progress only — no health
reasons, money, or milestones.

**Super Admin actions** (card "…" menu): Archive/Unarchive, Delete (soft —
goes to the Deleted tab), Restore, and Permanent Delete (only from the
Deleted tab).

**New Project** (Super Admin) opens a dialog: name, client, contract value,
and optionally the **PM** (must be an active user with the PM role; others
are added on the Team tab). Its **Schedule and team** part (optional) takes
the start and end dates, the project type and who fills the main roles
(Delivery Manager and the roles that own checklist items: Project Manager,
Tech Lead, QA Lead, DevOps Engineer, Creative Lead): every checklist item then
gets its planned date and owner straight away, the people picked go on the
project's staffing plan, the roles a project of that type usually needs are
added as roles to fill, and items that don't apply to the project type are
marked N/A with the reason. All of it can be set later on the Setup tab (§26). Seeds every checklist from the Checklist
Template (the dialog shows the live item counts) and a PM Plan with default
stakeholder/comms/RACI rows. **No milestones are created** — the PM adds
the real client milestones on Milestones & Payments. The project then opens
with its **first-week steps** at the top of the Dashboard (§6).
Winning a presales opportunity uses the same creation path.

## 6. Inside a project — Dashboard

The first tab, ordered by question: where are we → what needs me → how far
along → money → detail. A read-limited viewer (Client default) sees the
status strip (health without reasons), Governance and Delivery % only.

- **Status strip:**
  - **Health** — Critical / At Risk / Healthy / No data yet, with its
    **reasons** (e.g. "3 open high risks"). Reasons only for viewers who
    can see risks and money. See §24 for the rule. Underneath, how it
    compares with **last week's health snapshot**: ↓ worse, ↑ better or
    → the same, and what it was (same viewers as the reasons).
  - **Stage** — the current PM checklist stage, e.g. "Planning · Stage 2
    of 6".
  - **Current sprint** — the running sprint's points earned of committed
    and days left (or the next draft sprint and its planned dates).
  - **Next milestone** — the next milestone due **today or later**, any
    overdue ones counted underneath, and the planned end (latest milestone
    date).
- **Needs attention** — data problems that make other figures wrong, each
  with a **Fix →** link: a milestone that's invoiced or paid but not
  completed, milestones with no date, contract value not assigned to any
  milestone payment (or payments over 100%), no client milestones yet, and
  open high-severity risks. Below them, overdue and due-soon checklist and
  action items (recurring items excluded). Green line when there's nothing.
- **Recent decisions** — last 5 Decision Log entries.
- **Governance** — the gauge with per-checklist bars and item counts.
- **Delivery** — Delivery % as story points done of total, plus **SPI**
  and **Effort Index** (closed sprints).
- **Contract & payments** — one bar: collected · invoiced, awaiting payment
  · on milestones, not invoiced · not on any milestone; plus the next
  payment and any active change-request man-days. Only for people with
  **Read Full** on Milestones & Payments (the PM, Super Admin, **Sees
  money**); a Tech Lead or Member doesn't see it.
- **Detailed reporting** (expand): checklist stages table (done, first
  planned, last actual), the project Gantt from PM Plan → Timeline (flags
  phases still on their default names), the client milestones table, .

### First-week steps

A new project shows four steps to its **PM** and **Super Admins**, with a
progress bar: at the top of the Dashboard, and on each step's own page with
what's left there and **Back** / **Next**. Nothing is ticked by hand: a step is
done when the project's data says so.

| Step | Page | Done when |
| --- | --- | --- |
| **1. Setup** | Setup (§26) | the start and end dates and the project type are set, and no checklist item is waiting for a date it could get |
| **2. Team** | Team → Staffing plan (§15) | the Project Manager role is filled, someone else is on the plan too, and no role on it is empty |
| **3. Milestones** | Milestones & Payments (§8) | there's at least one client milestone, each has a date and an owner, and payments add up to 100% of the contract (skipped when there's no contract value) |
| **4. PM Plan** | PM Plan (§13) | the rationale and every charter field are written, and at least one stakeholder is linked to a person. **Auto-fill from project data** does part of it |

- You can do them in any order, and nothing is blocked while they're open.
- **Hide** removes them for you, in this browser, on this project. **Show the
  first-week steps** on the Setup tab brings them back.
- They show for **30 days** after the project is created, and not on archived
  projects. Projects older than that don't get them.
- While they show, the Dashboard's "Not filled on the staffing plan" notice is
  left out, because step 2 says the same.

## 7. Checklists

The governance backbone. Five checklist types, each seeded from the
Checklist Template when a project is created:

| Checklist | Stages / categories | Where |
|---|---|---|
| **PM** | (Presales) · Initiation · Planning · Kickoff · Development · Release · Closing | Checklist tab |
| **QA & Testing** | Test Planning · Functional Testing · Device Testing · Regression · UAT | Checklist tab |
| **DevOps** | Infrastructure · CI/CD · Security · Monitoring | Checklist tab |
| **Creative & XR** | Storyboard · 3D · UX · Assets · XR Validation | Checklist tab |
| **Development** | Development Readiness · Development Execution · Quality Gate · Development Completion | Checklist tab |

The **Presales** stage only exists on projects won from a presales
opportunity (its items are copied from the deal).

The PM stages follow the project lifecycle, in the same order as the QMS
checklist. Each check lives in one checklist only: PM = governance, planning,
approvals, money and closure; Development = the dev gate; QA & Testing =
test planning and test passes; DevOps = environments, pipelines, security
and operations; Creative & XR = creative direction, 3D, UX, assets and
on-headset validation. Per-sprint activities (sprint planning, test
execution, device testing, …) are Ongoing cadence items.

**Each item:** text, status, owner (from
the People registry), planned date, actual date, link, notes (hidden at
read-limited). Status: Not Started · In Progress · Completed · At Risk ·
Delayed · Blocked · Not Applicable.

- **Tiles:** Overall Progress · In Progress · Not Started · **Due this week**
  (planned within 7 days) · **Overdue** (planned date passed, not done; due
  today isn't late yet). Click **Overdue** (or the red **Overdue** pill) to
  show only those items; click again for everything.
- **Flags under an item:** "N days late" (red) · "Due today" / "Due in N
  days" (amber, within a week) · "Done N days late" (grey, completed after
  its planned date). The same overdue rule drives the Dashboard, Portfolio
  and My Work.
- **Completing** an item fills today as its Actual Date when it's empty;
  reopening a completed item clears it. The date stays editable.
- **Links** must be web addresses — a bare `drive.google.com/…` gets
  `https://` added; anything else (e.g. `javascript:`) is refused.
- **Not Applicable** removes an item from Governance % entirely.
- **Ongoing cadence** — recurring activities (weekly CPI/SPI report, monthly
  retro, status meetings, sprint demo, daily scrum) sit in their own block
  below the stages with **Owner**, **Last done** ("8 days ago") and
  **Evidence**. Click **Log** each time one happens: date, evidence link
  (required) and optional notes. The running sprint is filled in for you, and
  **N logs** opens the history. Last done follows the newest log. How often is
  guidance only: nothing is flagged as overdue. They never count toward
  Governance %, current stage, or reminders. Any item can be moved in or out of
  the block, or marked Not Applicable, from its row menu (•••) — moving in asks
  first.
- **QMS badge** — the item feeds the QMS Audit tab; hover to see which criterion
  and what evidence is expected. A completed item missing its owner, actual date
  or link shows **Not counted yet**. **QMS items only** filters the list. Not
  shown to Client or Limited viewers.
- **Explain (AI, experimental):** when the server has the AI assistant
  switched on, the project's PM and Super Admin (with write access to that
  checklist) see **Explain** next to the QMS badge. It opens a panel with:
  - the item's QMS criteria and the evidence each expects;
  - the QMS manager's guidance steps that bear on it;
  - how the QMS Audit counts it;
  - the portal rule that can tick it by itself, if one does.

  All of that comes straight from the QMS checklist, not from AI. **Explain in
  plain words** adds a short paragraph written by the same small in-browser
  model as the other AI drafts (§11). Sentences with a number, a name, a
  frequency or evidence the QMS text doesn't have are dropped. The paragraph
  is kept in this browser, so opening it again is instant; **Explain again**
  writes a new one. Nothing is saved on the item. Only items linked to a QMS
  criterion have it, since the others have no guidance to explain from. Read
  the QMS text in the panel too: that is what the audit checks.
- **Stage pills** show completed/tracked per stage and turn green when
  done. The page opens on the **current stage** — the first stage with
  unfinished tracked items.
- **Planned dates and owners** come from the item's due rule and default owner
  role (Settings → Checklist Template): the date once the project has dates, the
  owner from whoever fills that role on the staffing plan (§15), or the
  Project Manager while nobody does. Nothing someone set by hand is
  overwritten.
- **Add** — type into "+ Add a project-specific item to …" at the bottom of
  a stage. Only custom items can be deleted (it asks first). Only a Super
  Admin can reword a template item.
- An **Admin (TPM)** sees an **Override** button instead of edit controls —
  status, owner, dates, link and notes, with a typed reason; the change is
  tagged "TPM Override" in the Activity log.

### QMS Audit
Checklist tab → **QMS Audit**. The QMS Audit Checklist (Fixed Budget) for this
project: 45 acceptance criteria by stage and topic, with the QMS process steps as
expandable guidance. **It fills itself in and nothing is edited here**: each row
links to the item or CR that answers it, so that's where you make changes.

| Status | When |
|---|---|
| Not started | The item hasn't started; a recurring item has no log yet |
| In progress | The item is started, or only some of a criterion's items are done |
| Evidence missing | Completed, but owner, actual date or link is empty; or N/A with no reason in its notes |
| Done | Completed with owner, actual date and link; a recurring item has at least one log |
| N/A | Not Applicable with a reason in its notes; left out of the percentage |

- A criterion answered by several items is Done only when all of them are. "Upload
  KT and TD", for example, needs the PM's domain KT and two Development checklist
  items.
- The two change request criteria read from the **CR Log**. They're N/A until a CR
  is agreed (Approved, In Progress or Completed). Then every agreed CR needs client
  sign-off and a CR document link, and WBS Updated = Yes.
- One recurring log counts as Done, and there's no time limit. The tab shows how
  many logs exist and the latest date, so check the count at audit.
- Nobody validates the evidence: the portal checks that a link is a web address,
  not what it contains.
- **Export .xlsx** downloads the QMS sheet's columns and row order, filled in.
- Visible to Super Admin, TPM, Program Manager and PM; hidden from Client and
  Limited, on the page and the export.

## 8. Milestones & Payments

The single home of the project's **client-facing milestones**. Dashboard,
Delivery, Portfolio, PM Plan, health, and the `.docx` export all read this
list.

- **Money** (hidden from Read Limited): the contract value (editable by a
  PM or Super Admin), how much of it is
  on milestones, and the same bar as the Dashboard: collected · invoiced,
  awaiting payment · on milestones, not invoiced · not on any milestone.
- **Tiles:** Delivered (done of applicable) · Next milestone · Overdue (past
  the due date — forecast if moved, else planned) · Need attention.
- **Timeline**, in date order (done ones by when they were done; undated
  last). Each milestone shows its status, when it's due or was done (with
  the original plan if it moved), type, owner, the tranche
  (amount and %) with its invoice status, client sign-off, description and
  acceptance criteria.
- **Flags** on a milestone: invoiced or paid but not completed · overdue by
  N days · no date · forecast after plan · client sign-off recorded but not
  completed · completed with no actual date · **Ready to invoice** (completed,
  has a payment, not invoiced).
- **Add** from the one-line box: name, then type, planned date and payment %.
  **Edit** opens every field, including description and acceptance criteria.
- Marking a milestone **Completed** fills in today as the actual date if
  empty; reopening clears it.
- **Invoice dates:** setting the invoice status to **Invoiced** fills in
  today as the invoice date and a payment due date 30 days later; **Paid**
  also fills in the paid date. Back to Invoiced clears the paid date; back to
  Not Invoiced clears all three. Dates already filled in are kept, and
  **Edit** lets you change any of them (Invoiced on, Payment due, Paid on).
  Due and paid dates can't be before the invoice date.
- Next to an unpaid invoice: **Due in N days** (amber) or **Overdue N days**
  (red) once past its due date; a paid one shows when it was paid. Payments
  invoiced before these dates existed were filled in from the activity log
  where it had the change, and are blank otherwise.
- Payment % must be 0–100% per milestone, and all of them together **can't
  pass 100%** — lower another milestone first.
- A milestone that's already **Invoiced or Paid can't be deleted** until its
  invoice status is set back to Not Invoiced.
- **Read Limited** viewers see milestones, dates, status and sign-off, but no
  contract value, payment, invoice status or notes.
- **Draft delay notice (AI, experimental):** when the server has the AI
  assistant switched on, the project's PM and Super Admin see this on a
  milestone that isn't done and whose forecast is later than its plan. Say
  why it moved and, if you like, what you're doing about it, then **Draft the
  email**. The portal writes the subject and the opening line: the
  milestone, the new date, how much later it is, and the planned date. The
  small in-browser model writes one paragraph from your words only. The
  portal then removes any sentence that:
  - repeats a date or uses a number you didn't write;
  - apologises (the email already does), promises more than you said, or
    calls the milestone on schedule;
  - adds a step or cause you didn't mention.

  With no steps given, the email says you'll keep them updated. Edit the
  email, then **Copy email** or **Open in email app**. The portal doesn't send
  or keep it.

## 9. Risk & CR

### Risk Register
Risks (what could go wrong), issues (what already has) and opportunities
(what could go better), listed **worst first**: open items by score, closed
ones folded away. Search the description, mitigation and category, or filter
by type, level (High, Medium, Low) and owner. **Views** keeps your filters (§31).

- **Score** = probability × impact, each Low 1 · Medium 2 · High 3 (1–9):
  1–2 Low, 3–4 Medium, **6–9 High**. Opportunities get a blue badge — a high
  score is good news.
- **Open** = Open, Monitoring or Realized (it happened and is still being
  dealt with). **Closed** = Mitigated, Closed or Not Pursued.
- **Any open Risk or Issue scoring High makes the project Critical** — on the
  Dashboard, Projects list and Portfolio. Opportunities never affect health.
  The "Open — high" tile is exactly that count.
- Each item shows type, status, category, owner, dates and its mitigation
  plan; an open Medium/High risk or issue with no plan is flagged.
- **Add**: type the description in the one-line box, then pick type,
  probability, impact and owner. It's dated today. **Edit** opens every field;
  **Delete** is inside Edit and asks first.
- Changing the status to a closed one fills in **Date closed** (if empty);
  reopening clears it.
- **Read Limited** viewers don't see Notes (page and export).

### Change Request Log
Work asked for beyond the signed scope. Open CRs (Proposed, Approved,
In Progress) first, then Completed; Rejected folded away.

- Each CR shows code (auto), title, type (Paid · Free · Exchange), status,
  client sign-off, WBS updated, date raised, and the money line: man-days
  planned · billable man-days × rate = **amount**.
- Tiles: **Waiting for approval** (Proposed, with estimated man-days) ·
  **Approved & in progress** (billable man-days) · **Completed** ·
  **Paid CR value** — the amount of **Paid** CRs the client agreed to
  (Approved, In Progress or Completed); Proposed, Rejected, Free and Exchange
  add nothing · **Need attention**.
- An agreed CR is flagged when it has **no client sign-off**, the **WBS isn't
  updated**, or (Paid) there's **no billable man-days or rate**.
- **Add** from the one-line box (title, type, estimated man-days); it starts
  Proposed and is dated today. **Edit** opens every field; **Delete** asks
  first — set Rejected instead to keep a record.
- **+ Create presales lead** (Super Admin and the project's PM) puts the CR
  on the presales pipeline as a new deal, filled in from the CR (§18). Once
  it's there, the CR shows **Presales lead: name (stage)** to everyone who can
  see presales; clients and guests don't see it.
- **Edit** also holds the **CR document link** (with the customer's approval,
  which QMS needs) and the **Timeline effect**.
- **Read Limited** viewers don't see rate, amount, Paid CR value, Notes or the
  CR document link (page and export).
- **Check WBS impact (AI, experimental):** when the server has the AI
  assistant switched on, the project's PM and Super Admin see this on an
  open CR. It starts from the CR's title and description; edit them or paste
  the client's words. The portal shows the AI the WBS items that share words
  with the request (all of them for a WBS of up to 40 items), by number and
  title only. The small in-browser model (§34) lists the affected items with
  what changes, plus any new work, each sized S, M or L. The portal then
  checks the list:
  - WBS numbers that don't exist are left out;
  - an item whose title shares no word with the request starts unticked and
    is marked;
  - new work with a WBS item's exact title becomes that item; new work that
    reads like an existing item is marked, and starts unticked if that item
    is already listed;
  - up to five items the AI didn't pick but that share an unusual word with
    the request are added unticked, for you to consider.

  Tick and size the rows, and set the man-days per size (S 1, M 3, L 6 to
  start). **Save** sets the CR's **man-days planned** to the total and adds the ticked list to its description; a list
  saved before is replaced. It doesn't change the WBS itself: do that on
  Delivery → Tasks, then set **WBS updated**. The AI's picks and sizes are
  rough, so check every row.

## 10. Dependencies

What the project is waiting on from **outside the delivery team** — the
client, another internal team, or a third party. Category, description,
preferred format, responsible (organisation), priority (Low · Medium · High ·
Extreme), expected date, status (Due = still waiting · Blocked · Done =
received), notes.

- **Worst first:** overdue items on top, then by priority, then expected
  date; received items last.
- Under each expected date: **Overdue by N days**, **Due today**, or **N days
  left** (amber within 3 days). Received items show nothing.
- Tiles: Total · **Overdue** (with the oldest) · Due · Blocked · Done.
- **Overdue** = not received (Due or Blocked) and the expected date has
  passed. Overdue items show as a Dashboard warning and on Portfolio's
  attention list; overdue **High/Extreme** ones also turn project health
  **At Risk** and appear in **My Work**. Blocked items still show on
  Portfolio as before.
- Delete asks first — set Done instead to keep a record.
- **Read Limited** viewers don't see Notes (page and export). The export is
  in the same order and adds a "Days late" column.

## 11. Delivery

Sub-tabs: **Overview · Tasks · Sprints · Retros · Code reviews · Releases · UAT.** (The Development checklist is on the Checklist tab; Retros are in §29.)

### Overview
Nothing is entered here — everything is read from the other tabs.

- **Health** pill at the top — the same rating and wording as the Dashboard,
  with its reasons.
- **Scope:** % of story points done, and a bar splitting all WBS points
  into **done** · **in the running sprint** · **planned in later sprints**
  (draft sprints — not counted as in progress) · **not in any upcoming
  sprint**, with task counts.
- **When will it finish?** Points left ÷ the pace closed sprints delivered
  (earned points per calendar day across their dates) → an estimated finish
  date, e.g. "~Dec 25 — 101 pts left at ~10 pts/week". Compared with the
  **planned end = the last client milestone date** (same as the Dashboard):
  "about N weeks after the planned end" or "on track". No closed sprint, no
  forecast. Also SPI, Effort Index and schedule variance (closed sprints).
- **Current sprint:** the running one (else the next draft) — dates, days
  left (or "ended N days ago — close it"), points earned of committed, tasks,
  what's next.
- **Client milestones** (next, overdue, delivered), **Releases** (last
  *deployed* by release date, its build, the soonest planned/in-progress
  release, a warning if one failed or was rolled back) and **UAT** (cases
  passed, failed/blocked, open and critical defects, client sign-off of the
  last deployed release — else the next one).

### Tasks (WBS)
The project-wide WBS, defined once: WBS #, title, **story points** (the
estimate unit), default assignee, sprint. Import from Excel, export to
Excel, bulk select, duplicate-title warnings. **Done points** = story points
× % complete. The sum of all story points is the project's **baseline**.
**Views** above the active tasks keeps your filters and sorting (§31).

The WBS comes from the technical team; the PM uses it here to follow progress.
Bring it in from Jira, by sync (§33) or a file (§31), or import the Excel the
team sends. Everything measured on it (SPI, sprint reports, forecasts, project
health) is as good as the points and hours it brings.

### Sprints
Lifecycle: **Draft** (plan freely; numbers are zero) → **Open** (started;
PV/EV/AV tracked live) → **Closed** (numbers frozen permanently; only a Super
Admin can reopen). In an open sprint, update each task's % complete, actual
hours (e.g. from Jira), and assignee. **0/100 rule:** a task earns its story
points only at 100%. Closing a sprint with unfinished tasks asks you to move
them to another sprint or accept them as spillover. A task that leaves an
open sprint keeps its contribution to that sprint. Each sprint shows PV, EV,
AV, **SPI** and **Effort Index**; per-person allocation and Jira hours are
reference only. Sprint Playbook and Excel export are on this tab.

**Goal:** each sprint has a one-line goal (up to 500 characters) in its
header, editable by anyone who can edit Delivery, even after the sprint
closes. The sprint report leads with it (section 28).

**Suggest a goal (AI, experimental):** when the server has the AI assistant
switched on, the project's PM and Super Admin see **Suggest a goal** under
the goal of a Draft or Open sprint that has tasks. A small in-browser
model (§34) reads the sprint's task titles (no points, people or dates) and offers up to three one-line goals. The portal drops any that
are too long, read as a list of features, or mention a number not in the
titles, money, "all tasks" or a deadline. **Use** saves the one you pick, the
same as typing it; edit it afterwards as needed, or ignore them all.

**Explain these numbers (AI, experimental):** for the same people, an Open
or Closed sprint shows **Explain these numbers** under its PV, EV, AV, SPI
and Effort Index. The portal works out the facts: the figures and their
bands, how many tasks finished, the biggest unfinished ones (they earn
nothing until 100%), tasks whose logged days ran at least 20% over their
points, and finished tasks with no hours. The in-browser model puts them
into a short paragraph with one next step. It never sees people or
competency multipliers. The portal removes any sentence with a number that
isn't in the facts, one that calls a figure on track when its band is Off
Track (or the reverse), and talk of unfinished or overrunning tasks when
there are none. The explanation is for you only: it isn't saved or sent.
Check it against the figures.

**Renaming:** a PM renames a sprint while it's Draft or Open (Sprint
settings). Admin and Super Admin can rename any sprint, including a closed
one, from the **Admin — rename sprint** box. Only the name changes; a closed
sprint's dates and frozen numbers stay as recorded. An Admin (TPM) rename is
logged as an override in the Activity tab.

### Code reviews
BS23's code review checklist, one per pull request. Fill it in on the portal,
or in Excel and upload it: both end up the same.

**Fill in the portal:**

1. **Fill in the portal** opens the checklist as a form: the pull request (its
   link or number), branch, author, reviewers (you, to start with), date and
   review type (Draft or Final), then YES, NO or N/A for each check, with a
   comment. Test coverage can also take a percentage.
2. Answer every Required check (N/A if it doesn't apply), and say what's wrong
   for each one that fails: that text goes on its action item.
3. **Check** shows what the portal makes of it, the same as for an upload. Pick
   the release, then **Save review**.

A review filled in here downloads as the BS23 Excel sheet with your answers, so
the evidence is the same as an uploaded one. It can be edited later from its
**•••** menu, for example to change Draft to Final after the fixes. An edit
closes the items for checks that now pass, and reopens a finished item only if
the edit makes that check fail again. A review that came from an uploaded sheet
isn't edited here, so it always matches its file: upload a new version instead.

**Or in Excel:**

1. **Download blank checklist.** It has the project's name and today's date
   filled in, and the Guide Line tab.
2. Fill in the pull request, branch, participants (`Author: …; Reviewers: …`),
   review type, and a **Review Status** for each check: YES, NO, N/A, or a
   percentage for test coverage (0% counts as NO).
3. **Upload a review.** The portal shows what it read before anything is saved:
   the failed checks, anything worth a second look, and the release it goes
   into. Pick the release now or later, or leave it unlinked.

What happens then:

- **Each failed Required check becomes an action item** on the Decisions tab.
  Its owner is the author, if exactly one person in People has that name,
  otherwise the project's PM. It's due in a week, or on the release date if
  that's sooner. Failed Recommended checks are shown but raise nothing.
- **Review the same pull request again** after the fixes (a new review, or an
  edit of one filled in here). The newest review counts and the earlier ones
  stay in the list. Items for checks
  that no longer fail are marked Done; one that fails again reopens.
- Reviews are matched by pull request number (`#12`). If the project has more
  than one repository, put the full link in the sheet so two #12s aren't mixed
  up.
- **A release with failed Required checks can still go out.** The Releases tab
  marks it, and setting its approval to Approved asks for a written reason
  first. The reason is kept on the release and in the Activity log. A newer
  failing review asks again. Deployment status is never held back.

**Worth a look** lists what the numbers don't show: no reviewer recorded, a
draft or unsigned review, the author as the only reviewer, only an AI tool as
reviewer, Required checks left empty or taken out of the sheet, a NO without a
comment, and a YES whose comment suggests otherwise ("Merged without an
approving review"). The last one is a guess from the wording: read the comment.

People who can change Delivery (the PM, Super Admin, and anyone the PM gives
write access to Delivery, such as the tech lead) fill in, upload, edit, link and
delete.
Admin, Management and the project's team can read. Clients and guests can't see
reviews or their files, whatever access they're given.

### Releases
A shipped version/build ("1.4.0 deployed to UAT"): version, name, type
(Internal · Development · QA · Staging · UAT · Production · Hotfix),
environment, release date, owner, related milestone, build number, release
notes, deployment status (Planned · In Progress · Deployed · Rolled Back ·
Failed), approval (Pending · Approved · Rejected), rollback version,
post-release validation, known issues, and **UAT sign-off** (Pending · Signed
· Rejected) with date and feedback. The release's UAT sign-off is the one
record of client sign-off: marking a release **Signed** completes the PM
checklist's "Obtain UAT sign-off from client" item (date and release as its
evidence), and un-signing reopens it if the sign-off had completed it.

### UAT
Client acceptance testing, separate from internal QA.
**Test cases:** code, title, scenario, preconditions, steps, expected result,
priority, status (Not Started · In Progress · Passed · Failed · Blocked),
owner, executed date, actual result — optionally linked to a release and a
milestone. **Defects:** code, title, description, severity (Low · Medium ·
High · Critical), priority, status (Open · In Progress · Fixed · Retest ·
Closed · Rejected), owner, reported date, target fix date, retest result,
closed date.

**Draft with AI (experimental):** the project's PM and Super Admin (with UAT
write access) see a **Draft with AI** button above the test cases when the
server has the AI assistant switched on. Pick up to 25 WBS tasks (a task that
already has cases from an earlier draft says **has cases**) and, for each,
paste its requirement from the SRS or user story. Without one the model has
only the task title and its steps are guesses; those cases are flagged. The
small in-browser model (§34) writes 1 to 4 cases per task, main path first: title, preconditions, steps, expected result
and priority (High · Medium · Low). Nothing leaves your computer. Review every
case: edit any field (one step per line), untick the ones you don't want, and
check flagged ones (no requirement, or the same expected result as another
case for the task). Cases whose titles are already in the register start
unticked and are skipped on save. **Save to UAT** adds them as **Not Started**
under the release you pick, linked to the task's milestone, with the task
named in **Scenario**.

## 12. Budget Tracker (removed)

Removed in the December 2026 cleanup, with the role rate card and the
planned man-day/story-point fields it used. Budgets are tracked in BS23's
separate budget portal. Schedule is measured by SPI and effort by the Effort
Index on Delivery.

## 13. PM Plan

One plan per project, matching BS23's `PMP_Template.docx`, in 15 sections.
**Auto-fill from project data** (PM / Super Admin) fills only empty fields and
tables: prepared-by, plan date, timeline and budget lines, methodology, test
and deployment plans and the escalation path (BS23 standard text, adjusted for
the project type and naming the people in the main roles), links the default
stakeholder rows to those people, adds a Resource row per person on the
staffing plan, and
builds Timeline phases from the dated client milestones. Run it again any time;
it never changes what's written.

**Draft from a brief (AI, experimental):** when the server has the AI assistant
switched on, the project's PM and Super Admin see this link at the top of the
**Charter** section. Paste a brief (the RFP summary, proposal, kickoff notes or
the client's email, up to 5,000 characters) and **Draft**. The model drafts the
Objective, Scope (In), Scope (Out), Success Criteria, and Assumptions &
Constraints. It leaves Timeline, Budget and PM Authority alone, because those
come from the contract (Auto-fill covers Timeline and Budget). Code checks every
line against the brief. A line mostly in words the brief doesn't use, or with a
number the brief doesn't give, is flagged and starts unticked, and so is a Scope
(Out) line that's also in Scope (In). Edit or untick any line, and add your own.
An empty field is filled if you leave **Fill this field** ticked. A field that
already has text is kept unless you choose **Add below what's written** or
**Replace what's written**. Nothing is saved until **Save to the charter**, and
the result is ordinary charter text you can edit afterwards.

1. Rationale · 2. Stakeholders & Access (with influence/interest) ·
3. Charter · 4. Scope & Deliverables Baseline · 5. **Milestones** (read-only —
from Milestones & Payments) · 6. Timeline (phases with start/end) ·
7. Methodology · 8. Resource & Responsibility Plan · 9. **Risk & Issue
Management** (read-only — from the Risk Register) · 10. Test Plan ·
11. Deployment Plan · 12. Communications Plan (+ escalation path) · 13. RACI
Matrix · 14. **Dependency Management** (read-only — from Dependencies) ·
15. **PMO Health & Control Gates** (G0–G6, editable here).

Each section shows Completed / In Progress / Not Started — how much is really
filled in, not whether a row exists (every new project starts with template
stakeholder, communications and RACI rows):

| Section | Completed when |
|---|---|
| Text sections (Charter, Methodology, Test, Deployment) | Every field filled |
| Stakeholders | Every row linked to a real person |
| Scope & Deliverables | Every deliverable has acceptance evidence and a target |
| Timeline | Every phase has a real name (not "New phase") and both dates |
| Resource plan | Every role has an allocation |
| Communications | An escalation path, and at least one row aimed at a person |
| Milestones | Every milestone has a date and an owner |
| Risks | Every item has an owner and a mitigation |
| Dependencies | Every item has a responsible party and a date — and none overdue (the count shows "· N overdue") |
| Gates | Every gate **Approved** ("0/7 approved") |

Read-only sections link to their source tab. Long text fields are rich text
**Budget** is hidden
from read-limited viewers, on the page and in the export. Deleting a table
row asks first. Table edits update **Last Updated**. **Export .docx**
regenerates the Word plan, with risk owners and each stakeholder's linked
person.

## 14. Decisions & Action Items

One page (the **Decisions** tab), two columns. Each half is still its own
module with its own access, so a viewer only sees the half they can reach.
The old Action Items link redirects here.

- **Action items** — a to-do list. Tick the circle to mark done; open items
  are sorted by due date (overdue in red), done items fold away. Counts at
  the top: open · overdue · due this week · done. Items with **no owner or
  no due date** are flagged — they never reach My Work or the Dashboard.
  Add with the one-line quick-add (text, then owner and due date). Overdue
  action items feed My Work and the Dashboard.
- **Decision log** — a permanent, dated record: newest first, grouped by
  month, shown as text (decision · **Why** · notes · decided by). **Edit**
  on an entry opens its fields; **Delete** sits inside Edit and asks first.
  Search appears once there are more than three. **Log a decision** quick-
  add dates the entry today. "Decided by" is free text — often a client or
  team, not one person.
- **Export .xlsx** for each list.

## 15. Team & Resourcing

### Portal access
Which portal accounts can open this project, their **project role** here
(§3) and, for Tech Leads, Members and Viewers, which areas they see. Visible
to Super Admin, Admin, Management and the project's PMs and Tech Leads (who
only read it). A **Super Admin** or **Admin** adds and removes people, sets
their project role and sets anyone's areas; the **project's PM** sets its
Members' areas. Super Admin, Admin and Management see every project already
and don't need a row here.

- **Give a portal account access**: pick an existing account from the list
  (active Project user and Guest accounts not already on the project) and its
  project role: **PM**, **Tech Lead**, **Member** or **Viewer**. A Guest can
  only be a Viewer. For a Viewer, **Starts with** picks **Standard Client**
  (locked down) or **Read limited everywhere**. Someone new gets a portal
  account first (Admin → Portal accounts). Making a Project user PM for the
  first time also ticks their **Presales & clients**; the message after
  adding says so.
- **Change their role**: each Project user's card has a role list. Changing
  it restarts their areas from the new role's defaults (a Viewer picks how
  it starts again).
- **From staffing plan**: Project users on the staffing plan appear here by
  themselves as Members, tagged **From staffing plan** (§3). They can't be
  removed here; they leave when their staffing dates end or they come off the
  plan. Changing their areas by hand tags them **areas changed by hand**, and
  staffing changes then leave their areas alone; **Reset to staffing access**
  goes back to what their roles give. Making one of them Tech Lead or PM keeps
  that role: staffing stops changing their areas, but they still leave when
  they come off the plan.
- **Also email them the weekly status report** (Members and Tech Leads):
  sends them a copy of the Thursday status report the PMs get.
- A PM sees and edits every area — nothing to set.
- Each Tech Lead/Member/Viewer card shows a one-line summary ("Sees 12 of 16 areas ·
  read-only · all with details hidden"). **Change access** opens the
  settings, laid out by project tab (Checklist → PM / QA & Testing / DevOps /
  Creative & XR, Risk & CR → Risks / Change requests, Delivery → Overview,
  tasks & sprints / Releases / UAT, Checklist → … / Development, Decisions → Decision log /
  Action items, …). Levels: No Access · Read Limited (sensitive detail hidden)
  · Read Full · Write. Viewers don't get Write: they only read.
  A preset sets every area at once.

### Staffing plan
The roles this project needs and who fills each, with optional dates — no
intensity or capacity numbers. Editable by a Super Admin, or by the project's
PM for their own project; read-only for Admin and Management.

- **Each row is one role.** It's filled by a person from Admin → People, or
  left as **Nobody yet (a role to fill)**. One person can fill several roles
  (a BA who is also Project Owner gets two rows); a role can have several
  people (three Developers). The roles come from Settings → Project roles (§22).
- **Filling a role gives portal access** to a person whose account is a
  Project user account (§3), as a Member; the message after the change says who got it or
  lost it.
- **Checklist items go to whoever fills their role.** If several people fill
  it, the one added first. While nobody fills a role, its items go to the
  **Project Manager**; if nobody fills Project Manager either, they have no
  owner. A row shows how many open items its role owns.
- **Changing who fills a role moves its open items**: items with no owner, or
  still with the previous person, go to the new one. Items someone reassigned
  by hand keep their owner. The message after a change says how many moved.
- **Roles not filled** are listed in a yellow note at the top, on the project
  Dashboard and as a Portfolio attention item. A role counts as filled when
  someone is on it now or has a start date coming up.
- **"A WebXR project usually needs …"**: when roles that new projects of
  this type start with (Settings → Project roles) aren't on the plan, one click
  adds them as roles to fill.
- **Add a role** picks the role, the person (or nobody yet), and optional
  from/until dates. Picking a person for a role that's already on the plan as
  a gap fills that row. On each row the person, role and dates change in
  place; **Remove** asks first. To keep a record of who worked on it, set an
  end date instead.
- Rows whose end date has passed are folded under **N no longer on the
  project**. The end date counts as a working day.
- **Only people on this plan can be picked as assignees** on Delivery's Tasks
  and Sprints.

## 16. Escalations

An escalation is a flag on a risk or issue (Risk Register) or an action item
(Decisions tab), not a separate list. **Escalate** asks for an optional note;
the item then shows a red **Escalated** pill (hover for who, when and the
note), the project's PMs and the item's owner get an alert (§27), and the
Activity log records it. **De-escalate** clears it. The project's PM, an
Admin (TPM) and a Super Admin can escalate; for a TPM it's their write path
alongside Override.

## 17. Activity Log

Per-project history for Super Admin, Admin, and PM: the last 200 changes with
who, role, action, and summary. TPM overrides are tagged distinctly.

## 18. Presales pipeline

Deals that aren't projects yet. Visible to Super Admin, PM, Admin,
Management; Super Admin, Admin and PM add and edit them (Management only reads).
Deal values show to anyone with **Sees money** or **Presales & clients** (§3);
others see counts, stages and dates.

- **Tiles:** Open pipeline, **Weighted forecast** (each deal's value × its
  stage's win probability), Closing in 30 days, **Needs attention**, Win
  rate (won ÷ won + lost). Values are converted to USD at the rate a Super Admin sets in
  **Settings → General** (122 BDT/USD until changed).
- **Win probability comes from the stage** and is never typed in: Lead 10% ·
  Qualifying 25% · Proposal 50% · Negotiation 75% (`lib/presales-pipeline.ts`).
  **Owner's forecast** (Likely to Win / Possible / Long Shot) is the deal
  owner's own read on top of that.
- **Needs attention** = an open deal that is past its expected close date,
  **stale** (no activity for more than 10 days, unless on hold), or has **no
  next step** (no open action item, unless on hold).
- **Board view** (default): one column per stage with its count, value and
  win %. Each card shows value, owner, close date (red when past), the next
  step, and badges for Past close date, Idle Nd, On hold, forecast and POC.
  Super Admin, Admin and PM drag a card to another column to change its stage.
  Won and Lost deals are under **Closed deals**, with the lost reason and the
  date each closed. **Table view** has the
  Open / Won / Lost / All / Deleted filters, stage and owner filters, and
  sorting. The view you pick is remembered in your browser.
- **Deal page:** a header with value, win probability, close-date countdown,
  owner, a clickable **stage bar**, and warnings for anything that needs
  attention. Below it: **Next steps** (action items as a to-do list with
  quick-add; the earliest due one appears on the board card), **Decision
  log** (a dated timeline with quick-add), the **Presales checklist**, and
  **Deal details** grouped into Basics, Commercial, Timeline, People,
  Classification and Files (a Lost deal adds **Why it was lost** at the top).
  **Stage history** lists every stage move, Won, Lost, Reopened and hold
  change, with when and who. Entries marked * were rebuilt from the activity
  log when this was added, so older changes may be missing.
- **Estimate check** (open deals): how long finished work really took against
  its estimate on past projects. Pick a project type (guessed from the deal's
  technology, name and description) and type an estimate in man-days to see what
  it would come to at that rate. **By kind of work** splits it further. Nothing
  you type here is saved.
  - It uses every finished WBS task with story points and logged hours, on all
    projects except deleted ones: 1 story point = 1 man-day = 8 hours. Hours are
    as logged, without competency multipliers, so it differs from the Effort Index.
  - A group needs at least 5 tasks to show. With too few for the type you
    picked, it shows every type together and says so.
  - Tasks with no hours can't count, and ones over ten times their estimate
    (or under a tenth) are left out as typing mistakes. Both are counted
    under the figures. **The more hours are logged, the better this gets.**
  - The kind of work is read from each task's title, for example "Checkout page"
    is Payments & orders. **Other work** is what the titles didn't explain.
  - Super Admin, Admin and Management also see past work for the same client.
- **New opportunity** asks for six things (name, client, owner, value, close
  date, stage); everything else is under **More details** or can be added
  on the deal page.
- **A lead from a change request or a closed project:** **+ Create presales
  lead** on a CR (CR Log), or **+ Create follow-on presales lead** under the
  closing report (Reports), opens the new-opportunity form already filled in.
  Only a Super Admin or the project's PM sees these.
  - It brings the project's client, practice area, technology, the client's
    industry, the project's PM as deal owner (when their account is linked to
    a person), and Source = Existing client.
  - From a CR: the name is "Project: CR title", the value is billable man-days
    × rate (planned man-days while nothing is billable), and the description
    is the CR's, plus its code, estimate and timeline effect.
  - From a project: the name is "Project: follow-on", with no value, and the
    closing summary as the description.
  - Check and change anything before **Create opportunity**. The deal page
    then says "From CR-003 … on Project" or "Follow-on from Project", linking
    back. A CR keeps one live lead: clicking again opens it.
- **Mark as Won** creates a real project (same seeding as Create Project) and
  copies the deal's decisions and action items into it, and its checklist
  items into the PM checklist's **Presales** stage. The new project links
  back to the deal. It also carries over: the **deal owner as PM** (when their
  account is a PM), the **start date** (start-timed checklist items get dates),
  **practice area** and **technology** (and a project type guessed from them),
  the **presales folder** as the link on "Collect RFP, Proposal, Contract…"
  (evidence only; the item stays Not Started), and the **description** as the
  PM Plan's in-scope text. A BDT value becomes USD at the portal's dollar rate of that day; a later rate change doesn't alter it. **Mark as Lost** asks why: a reason
  (Price, Timeline, Competitor, Scope, No decision or Other, required) and
  optional details. A deal lost before reasons existed shows **Not recorded**;
  Super Admin, Admin and PM can pick one under Why it was lost. **Reopen** reverses
  it and clears the reason. Delete is soft; Permanent Delete is Super Admin only.

### Presales dashboard

**Dashboard** at the top of the pipeline opens it. The same people who see the
pipeline can see it. Super Admin, Admin and Management also have it as the
**Presales** tab of the Portfolio. Values are in USD at the portal's dollar rate.

- **Period:** 6 months, 12 months (default), 24 months or All time. It applies
  to won, lost, the funnel and stage times. Open pipeline, the forecast and deal
  ageing are always as of today.
- **Tiles:** Open pipeline, Weighted forecast, Win rate (won ÷ won + lost in the
  period), Average deal won (with the open-deal average), and **Sales cycle**
  (average and median days from creation to Won).
- **Funnel:** deals created in the period, how many reached each stage and Won,
  and what share went on from the step before. A deal created at a later stage
  counts as having passed the earlier ones. Each step also shows how many were
  lost there.
- **Won and lost over time:** by the month they closed (by quarter when the
  period is longer than 12 months). Hover for the win rate, or open **Show as
  table**.
- **Forecast by expected close month:** open deals' value by close month (past
  due, this month and the next five, later, no date), split by the owner's
  forecast. The weighted value is in the tooltip and table.
- **Expected to close in the next 90 days:** open deals by close date, soonest
  first (the first 8; each opens the deal), with their full value and
  **expected wins** (value × stage win %). An amber note counts the open deals
  left out: past their close date, or with none.
- **Open pipeline by…:** open value by stage, source, lead type, practice area,
  industry, owner and client. The six largest are shown; the rest are summed as
  **Other**. Spellings that differ only in capitals are counted together.
- **Why deals were lost:** count and value for each lost reason.
- **Time in each stage:** average and median days spent in a stage before
  moving on. Days on hold don't count.
- **Deal ageing:** the 15 open deals that have been in their stage longest.
  More than 30 days, and not on hold, is marked **Stuck**.

Closed deals without a close date (closed before close dates were recorded)
are left out of the win rate, cycle and charts. A note says how many.

The charts use the stage history. Deals from before it existed rely on the
rebuilt entries (marked * on the deal page), so their stage times may be
missing.

## 19. My Engagement

Your own assignments only — project, role and dates, plus how many projects
you're on right now. Needs your account linked to a Person (Admin → People).
Not shown to Management.

### My projects
Shown in the sidebar to anyone who is the **Delivery Manager** on at least one
project's staffing plan. Lists those projects with their health, stage, next
milestone (red when overdue), open risks (and how many are high) and the
roles nobody fills — no money figures. A project name links to its dashboard
when you have portal access to it, which the staffing plan gives Project user
accounts (§3); a Guest account doesn't get it.

## 20. Portfolio

Super Admin, Admin, and Management. Three tabs: **Overview** (below),
**Timeline** and **Summary**. On the Overview, **every figure is for active
projects only** (archived projects appear only under the table's "All" tab).
Without **Sees money** (§3) the money tiles, the billing section, the Contract
Value column and the Financial filter are left out, and so is the Summary's
Money section and the money in both Excel downloads.

- **Headline:** Active projects (health split: critical · at risk · no data
  yet · healthy) · **Needs attention** (Critical + At Risk) · Contract value
  with collected and awaiting payment · **To invoice, next 90 days** · Avg.
  SPI (closed sprints). Click a tile to filter the table or jump to billing.
- **Needs Management Attention** — first on the page: every active
  Critical or At Risk project with its reasons (high risks, overdue
  milestone, SPI, blocked or overdue dependencies, missing PM/contract value),
  and "Worse than last week" or "Better than last week" when it changed. A green
  line says so when there are none.
- **Billing & Cash** — built from each project's Milestones & Payments
  (tranche = contract value × payment %):
  - **Contract value bar:** collected · invoiced, awaiting payment ·
    scheduled on milestones, not invoiced · **not tied to any milestone**.
  - **Billing forecast:** not-yet-invoiced tranches by due month for the
    next 6 months, plus **Ready to invoice** (milestone completed, not yet
    invoiced), **Past due date**, and Later. Click a row to see its tranches.
  - **Can't be forecast yet:** projects whose milestone payment % doesn't
    reach 100% of the contract, and tranches with no date.
- **Presales Pipeline** — open deals from the presales pipeline (§18), in USD
  at the portal's dollar rate. Shown only to roles that can see presales:
  - **Open deals** with their value, and the **weighted value** (each deal's
    value × its stage's win probability).
  - **Expected wins** (next 90 days): the weighted value of open deals whose
    expected close date is within 90 days, with how many deals and their
    full value. Deals on hold are included.
  - Deals past their expected close date, or with none, aren't in the 90-day
    figure; an amber note counts them.
  - **Presales dashboard** shows the rest (§18).
- **Project table** — opens on Active; tabs for Needs attention, **Worse than
  last week**, Critical, At Risk, No data yet, Healthy, Completed, and All
  (incl. archived). Stage, health (hover for reasons) with its **trend arrow**,
  Gov/Del progress, contract value, SPI, Effort, risks, next milestone. Export
  to Excel.
- **Trend arrows** compare today's health with last week's snapshot (taken
  every Thursday evening): ↓ worse, ↑ better, → the same; hover for what it
  was. A worse colour counts as worse; with the same colour, more reasons
  count as worse and fewer as better. No arrow until a project has last
  week's snapshot, or while it has no data yet.
- **Upcoming Milestones** — not-done dated milestones across active
  projects, overdue ones badged.
- **Delivery trend** — portfolio average SPI and Effort Index by closed
  sprint (shown once there are at least two), and active projects by stage.

### Summary

The **Summary** tab is a report for a period, against the period before: what
to send or present at the end of a month or a quarter. The Overview is the live
picture; the Summary says what happened. Super Admin, Admin and Management.

- **Period:** This month (the default), Last month, This quarter, Last quarter,
  or a **Custom range** of up to a year. A period that hasn't ended says "so
  far". Each figure shows the period before under it, e.g. "3 in November
  2026".
- **Got worse** (at the top, when there are any): active projects whose health
  is worse at the end of the period than at the end of the one before.
- **Headline:** active projects, projects started, projects planned to end, and
  health: for a period that hasn't ended, today's; for a past one, its last
  weekly snapshot. Before snapshots exist for a period, it can't be compared,
  and a note says so.
- **Delivery:** milestones due by their **planned** date, and how many were done
  on time, done late, or missed (not done, date passed); how many are still to
  come and how many were re-forecast later; releases deployed, and how many went
  to production. **Coming up** lists the next 30 days' milestones.
- **Money:** payment tranches due in the period, and earned (milestone done in
  the period), with how much of that is invoiced or paid; ready to invoice and
  awaiting payment today. The portal keeps no invoice dates, so money earned is
  counted on the date the milestone was done.
- **Presales** (for roles that see presales): new leads, won and lost with
  their value, win rate, the top lost reason, and today's open, weighted and
  expected value and stuck deals. **Presales dashboard** has the rest.
- **Risk & quality:** new high risks (score 6 or more), escalations of risks and
  action items, overdue action items today, pull requests reviewed and those
  whose newest review fails a required check, and average governance.
- **Print** prints the page, or saves it as a PDF, without the menu; **Excel**
  downloads the same figures, with what's coming up and what got worse.

The Portfolio used to have a **Presales** tab, a copy of the presales dashboard.
Old links to it now open the [Presales dashboard](#presales-dashboard).

### Timeline

The **Timeline** tab shows every active project on one calendar, to spot what
ends together, what slips, and which month is full of releases.

- **The bar** runs from the project's start date to its end date (Setup). With no
  start date there, it begins at the first sprint or milestone; with no end date,
  it ends at the last milestone.
- **The striped part** means the last milestone falls after the end date. Red text
  under the name says by how many days, or that the project is still active
  after its end date.
- **Diamonds** above the bar are milestones; **circles** below it are releases.
  Filled is done, hollow is still to come, and red with **!** is late. A number
  is that many close together. Point at one, tap it or Tab to it for its
  name, date and a link.
  - A milestone sits at its actual date, else its forecast, else its plan.
    Not Applicable and undated ones aren't shown.
  - A failed or rolled-back release counts as late, because it still has to go
    out.
- Show **3, 6 or 12 months** and move with the arrows; **Today** comes back. A
  line says how many projects are outside those months.
- Filter by PM, client, health, or search; sort by end, start, health or name.
- **Table** lists the same projects as text with their next milestone and next
  release, whatever months the chart shows.
- **No bar yet** names the projects without enough dates (one milestone alone isn't
  enough), with a link to Setup. Their milestones and releases still show.

### Clients

**Clients** in the sidebar, for Super Admin, Admin, Management and PMs. A
client's name in the Portfolio table opens its page.

**A PM sees every client** and all its deals, but projects and money only for
the projects they manage. On the list, signed value, collected, unpaid and
to bill count only those projects (a note says so); the projects count and
open deals count everything. On a client's page the money card reads
**Contract value, your projects**, and the projects they don't manage are left
out, with a line saying how many there are.

- **The list:**
  - **Cards** at the top for the clients shown: how many (with a bar of
    active, prospect, past and no work yet), **Signed contracts**,
    **Collected** (with how much of the signed value), **Invoiced, unpaid**
    (how many invoices are overdue and how many still due) and **Remaining to
    bill** (signed, not invoiced yet). Prospects' deals aren't counted as
    signed.
  - **Where the money is:** one bar per client's signed work, largest
    first: collected (green), invoiced and due (amber), invoiced and overdue
    (red), still to bill (grey stripes). Below it, the **presales pipeline**
    of open deals, kept apart because it isn't signed.
  - **Collected per month:** the last six months, by the date each payment
    was marked paid. Money paid before paid dates were recorded is noted
    under the chart instead.
  - **Search** by name or industry as you type, and **filters**: All,
    **Active clients** (a live project), **Prospects** (open deals, no
    project yet), **Unpaid invoices** and **Overdue** (an invoice past its
    payment due date). Each shows how many it has. The cards and charts
    follow the search and filter.
  - Each client shows its status, signed value with the same bar,
    collected, invoiced and unpaid (with "Overdue 32 days" or "Due in 15
    days" under it), to bill, open pipeline and, on wide screens, when
    anything of it last changed, with a total row at the bottom. Click a
    column heading to sort by it; click again to reverse.
  - The address keeps the search, filter and sort, so a filtered list can be
    shared.
- **A client's page:**
  - **The badge** says what the client is to us: Active client, Past client,
    Prospect or No work yet.
  - **Money** (clients with projects): contract value of all its projects,
    past and current, collected and outstanding, and a bar of the whole
    contract: collected, invoiced and awaiting payment, on milestones but not
    invoiced, and not on any milestone.
  - **Pipeline:** open deals and their weighted value, the next expected
    close (with "in 5 days" or "12 days overdue"), and won and lost so far with
    the win rate. For a prospect it's the top of the page.
  - **Projects:** current ones first, then archived. Stage, health (current
    projects only), PM, next milestone, dates and money. A money column that is
    zero on every project is left out.
  - **Presales deals:** **Open** with stage and win %, owner, expected close,
    value and weighted value; **Won & lost** with the project a won deal became
    or the reason one was lost.
  - **Contacts** (people at the client, not portal accounts) and **notes**.
- Deleted projects and deals aren't counted.

**Super Admin, Admin and PMs** add clients and keep their contacts and notes;
only a **Super Admin** renames, merges or deletes a client. Management only
reads. Every change is in the Audit Log.

- **Add client** on the list. As you type the name it lists existing clients
  that look like it: a typo ("Akij Ceramic" for "Akij Ceramics"), initials
  ("DED" for "Dubai Economic Department"), or the same words with more or fewer
  ("Northwind" and "Northwind Rail"). Click one to open it instead. To add the
  new name anyway, tick **It's a different company**. A name that is the same
  as one that exists, apart from case, punctuation or Ltd/Limited, can't be
  added. Usually not needed: typing a client on a new project or deal suggests
  the existing ones, says when the name is new, and offers "Did you mean …?"
  when it looks like one that exists, with the same matching.
- **Possibly the same client** (Super Admin, on the list when there are any) groups names
  that differ only in case, punctuation or words like Ltd and Limited ("Acme",
  "ACME Ltd."). Pick the name to keep and merge: the others' projects, deals and
  contacts move to it, and they all show that name from then on, in reports
  too. Different companies with similar names? Leave them.
- On a client's page: **+ Add contact**, **Edit** and **Remove** on each
  contact, and **Edit notes**, work in place. For a Super Admin, **Edit**
  changes the name and industry (a rename shows on all its projects and
  deals), and the **⋯** menu has **Merge
  another client into this…** and, for a client with no projects or deals,
  **Delete client**.

### Lessons library

**Lessons** in the sidebar, for Super Admin, Admin, Management and every PM:
what each project learned, newest first. It covers every project that has
written any, whether it's finished or not, except deleted ones.

- **Search** looks in the lesson, the project's name and its technology. Filter
  by **tag** and by **project type**.
- The project's name is a link when you can open its reports. The client is
  shown to everyone who can open the client pages: Super Admin, Admin, Management and PMs.
- Lessons are written and changed on the project's **Reports → Closing** (§32).
- **No tag yet** finds lessons that came over from the old closing form, one
  for each line. Edit them on their project to add a tag.

**On a new project:** for its first 30 days the Dashboard shows the PM and Super
Admins up to three lessons from similar projects, and why each was picked: the
same client, the same project type, or a technology in common. It folds to one
line once the first-week steps (§6) are done or hidden.

## 21. My Work

For Super Admin, Admin and PMs who are the PM of at least one project (§3). It's where you land after signing in: what to do
today, who's waiting for you, and who to chase. A PM sees the projects they
manage; Super Admin and Admin see every active project.

**My day** has four lists. Each thing is in one of them only:

- **Today:** your own items that are overdue or due today, the oldest first.
  The number next to My Work in the sidebar counts this list.
- **This week:** the ones due in the next 7 days.
- **Waiting on me:** steps only you can take:
  - approve or reject a change request the client has signed off;
  - update the WBS for an agreed change request;
  - approve or reject a release planned within 7 days;
  - agree the fixes when the client rejects UAT;
  - look at something escalated to you.
- **Waiting on others,** grouped by who to chase, the most overdue first:
  - the client's sign-off on change requests, completed milestones that have a
    payment, and the newest UAT build they have;
  - dependencies that are overdue or expected within 7 days;
  - items on your projects that someone else owns.

**What counts as yours:** items you own, and items with no owner on a project
you're the PM of. For Super Admin and Admin, the rest waits on its owner or the
project's PM. A PM's risk or action item, when the PM escalates it, waits on Super
Admin and Admin; one that anyone else escalates waits on the PM. A PM sees only
their own deals here.

**If something seems missing,** check that your account is linked to your People
record (§22): that's how the portal knows an item is yours. The steps
leave the list by themselves when you update the record they come from.

**All items** is the full list, whoever owns it, by project or by type: checklist
items (not recurring ones), action items, overdue High or Extreme
dependencies, and open deals' close dates, actions and lack of activity. The
daily email uses this list.

**Done**, **Reschedule** and **Snooze** are explained in §31. An Admin can only snooze.

## 22. Admin tools

People and portal accounts are two different lists:

- **People** are everyone designated to work on projects. Only people can
  fill a role on a project's staffing plan or own checklist, risk and
  action items. They don't need a portal account.
- **Portal accounts** are who can sign in and what they can see. Someone who
  works on projects and signs in is in both lists, linked. Clients, guests
  and most management only need an account.

### Portal accounts

Accounts are grouped by level (§3). Super Admin edits every account; an
Admin creates, imports and changes Project user and Guest accounts; a PM
views read-only.

- **Create portal account** and **Import Users** take a level: a Super Admin
  picks any, an Admin picks Project user or Guest. An import's Role column
  may say a level or an old role name (a PM row becomes a Project user with
  **Presales & clients**); rows with a level you can't give are skipped and
  counted.
- Name and email change behind **Edit name & email** (Super Admin); emails
  must be valid and unique. **Reset password** asks first.
- **The password a new account or a reset gets** (Create portal account,
  Import Users, People → Create account, Reset password) is the portal's
  **default password** when the server has one (IT sets
  `DEFAULT_RESET_PASSWORD`; the portal never shows it), otherwise a
  temporary password shown once. Either way, at their next sign-in they must
  choose their own password before anything else opens, and they can't keep
  the one they were given. Signing in with Microsoft instead switches that
  password off.
- **Level** asks first and lists what follows. Moving someone to Guest makes
  them a Viewer on every project they're on, restarted at Standard Client,
  and takes away their ticks. Making someone a Project user gives them the
  projects they're on the staffing plan of; moving them to any other level
  ends that. Moving to Admin ticks **Presales & clients** and **Sees
  money**; moving to Management ticks **Sees money** and unticks Presales &
  clients; moving to Project user takes **Sees money** away (a Super Admin
  gives it back on purpose).
- **Ticks** (Presales & clients, View all projects, Sees money) are on the
  same menu, each with a line on what it adds; the row shows the ones that
  are on. An Admin's menu doesn't offer **Sees money**.
- An Admin can't change a Super Admin's, an Admin's or Management's account,
  or make anyone Admin or Super Admin. Nobody can change their own level or
  deactivate themselves, and the last active Super Admin can't be moved down.
- **In People** shows **Linked to …** or **Not in People**. **Add to
  People** (Super Admin) adds the account's owner to People, or links the
  People record that already has the same email.
- **Staff not in People** counts staff accounts (every level but Guest) with
  no People record — guests only need one if they work on projects.

### People

The registry every owner field picks from: name and title,
email and phone, linked portal account and **competency**
(figures visible to Super Admin only — the numbers never leave the server
for anyone else). Also manages the competency multipliers. Super Admin
edits; Admin, Management, PM read.

- **Portal account** shows **Has account** or **No account**. An unlinked
  person with a matching account (same email, else the only same-name
  account) shows **Link to …?** — one click links them; otherwise
  **Create account** (Super Admin) makes a Project user or Guest account already
  linked and shows its temporary password once.
- Someone with **No account** who owns open checklist or action items on
  an active project is flagged: they get no reminder emails. The **Own
  work, no account** tile counts them, and the account filter lists them.
- **Delete** asks first and says what goes with it (their staffing-plan
  rows, owned items lose their owner). Someone with logged sprint hours can't be
  deleted — those hours feed sprint actuals.
- Deleting a competency asks first and says how many people use it.

### The Settings page

**Settings**, at the bottom of the sidebar, holds every setting in one place.

- **My preferences** (everyone): digest and alert emails, the calendar link
  (§27) and your password.
- Super Admin also gets a tab each for **General**, **Project roles**,
  **Checklist Template**, **Integrations**, **Jobs & Email** and **Audit
  Log**, described below. Old links to these pages under Admin still work.

People, Portal accounts and Clients stay in the sidebar, because more roles use
them. One project's own set-up is on its **Setup** tab (§26).

### General settings

Settings → General, Super Admin only. The **dollar to taka rate** used for
presales totals, each deal's "≈" figure and the contract value of a deal
marked Won. It is a fixed rate, not a live feed: 50 to 500, at most 2
decimals. The page shows who changed it last; each change is in the Audit
Log with the old and new rate.

### Checklist Template

The master items new projects (and presales
opportunities) are seeded from; editing affects **future** projects only.
Per item: text, the **↻ recurring** toggle, and under
the text its **due rule** (N days after/before the project start or end, or
no automatic date), **default owner** role (any active role from Project
roles), and the **project types** it's N/A for. Add, reorder, delete;
export to Excel.

### Project roles

Super Admin only. The list of roles a staffing plan can use
(Delivery Manager, Project Owner, Project Manager, Business Analyst, Tech
Lead, …), in the order plans show them.

- **Add** a role with a name and, optionally, the project types whose new
  projects start with it as a role to fill. Rename, change the types, and
  move up or down in place.
- Each role shows how many template items it owns and how many active
  projects have it on their plan.
- **Retire** stops a role being offered on staffing plans and as an owner
  role; projects that already have it keep it. Project Manager can't be
  retired: it's the fallback owner for every role nobody fills.

### Jobs & Email

Super Admin only. Whether the scheduler, email, error
tracking and the AI assistant are on (with error tracking on, **Send a test
error** checks that errors reach the error tracker), which version the server runs (commit, branch, when it
was committed and built: if a merged change isn't there, the server hasn't
been updated), each background job's schedule and last result, **Run now**,
the last 100 runs, and **Send me a test email**.

### Audit Log

Every write across the portal, filterable by project,
actor, and action.

### Integrations

Super Admin only. An overview of the connections described in §33: what IT has
set up on the server for Microsoft 365, each project's Jira, Microsoft 365 and
release pipeline connections, and the syncs that failed in the last 7 days.
The connections themselves are made on each project's Setup → Integrations.

## 23. Login & account

Email + password. Wrong password and deactivated account show the same
message. Role changes and deactivation take effect on the very next request,
including the project roles that follow a role change.

**Too many wrong passwords** pauses sign-in for that account: 1 minute after
the 5th, then twice as long after each further one, up to 15 minutes. The login
page says how long to wait, and the right password doesn't work until then. A
correct sign-in clears the count, and so does a Super Admin's **Reset
password**. 50 wrong passwords from one internet address within 15 minutes
pause sign-in from that address too. Each pause is in the Audit Log as
`sign_in_paused`, unless the email has no account. Sign in with Microsoft isn't
affected.

## 24. Cheat sheet: how the numbers are calculated

| Metric | Rule |
|---|---|
| **Tracked checklist item** | Not "Not Applicable" and not a recurring cadence item |
| **Governance %** | Completed tracked items ÷ all tracked items (all checklists pooled) |
| **Current stage** | First stage (in order) with an unfinished tracked item; "Completed" if none |
| **Delivery %** | Σ (story points × % complete) ÷ Σ story points of all WBS tasks |
| **Baseline story points** | Σ story points of all WBS tasks |
| **SPI** | Story points earned ÷ story points committed, across **closed** sprints (0/100 rule). A running sprint is shown as live progress and joins SPI when it closes, so SPI doesn't drop at every sprint start. Draft sprints don't count |
| **Effort Index** (scope) | Same closed-sprints-only rule as SPI |
| **Effort Index** | Story points earned ÷ competency-adjusted man-days (actual hours ÷ 8 × competency multiplier). > 1 = less effort than estimated |
| **Health — Red** | Any open high risk or issue, **or** SPI < 0.9 |
| **Health — Amber** | SPI 0.9–0.99, **or** any overdue milestone, **or** any High/Extreme dependency past its expected date |
| **Overdue dependency** | Status Due or Blocked and the expected date has passed |
| **Health — Green** | None of the above, and there is something to judge (a started sprint, a client milestone, or a logged risk) |
| **Health — No data yet** | None of the above **and** nothing to judge yet — no started sprint, no client milestone, no risk. Shown grey; missing data never counts against a project, but it isn't "Healthy" either |
| **Milestone due date** | Forecast date if set, otherwise planned date |
| **Overdue milestone** | Not completed/N/A and due date before today |
| **Next milestone** | Earliest not-done milestone due today or later |
| **Planned end** | Latest milestone date (actual if done, else due date) |
| **Next payment due** | Earliest-due milestone with payment > 0% that's Not Invoiced |
| **Tranche amount** | Contract value × payment % |
| **Overdue / Due soon (reminders)** | Not done and date passed / within the next 7 days |
| **Slipped ⚠** | Actual (checklist) or forecast (milestone) date is later than planned, item not done |
| **Risk score** | Probability × impact, Low=1 · Medium=2 · High=3 |
| **Open high risk** | Type Risk or Issue (not Opportunity), status Open/Monitoring/Realized, score ≥ 6 |
| **CR amount** | Billable man-days × rate |
| **Paid CR value** | Sum of CR amounts where type is Paid and status is Approved, In Progress or Completed |
| **Overlap conflict** | Two+ engagements ≥ 60% on different projects with overlapping dates |

## 25. Quick answers to "why can't I see X?"

- **"I can't see Risk/CR."** You're probably a Viewer that started as
  Standard Client. Ask a Super Admin or Admin to widen your access on the Team tab.
- **"I can only view, not edit."** Admin and Management read projects by
  design (Admin writes by escalating, or through Override). Guests and Viewers
  only read. A Tech Lead or Member writes only the areas set for them, and
  **View all projects** only reads.
- **"I can't open this project."** Project users and Guests need a row on the
  project's Team tab (or, for a Project user, **View all projects**). A Project
  user gets it from being on the project's staffing plan; check their People
  record is linked to their account and their end date hasn't passed.
- **"Search doesn't find it."** Search (§4) only lists what you can open. Notes,
  action items, decisions and documents aren't covered: look on the project's
  own tabs. If there are too many results, add another word.
- **"The page says it doesn't exist."** The portal shows "not found" both
  for missing pages and ones you don't have access to — it doesn't reveal
  which.
- **"My recurring item isn't counted."** By design — cadence items never
  count toward progress. Update its **Last done** date instead.
- **"Where did the Budget Tracker, Escalations tab or checkpoint labels go?"**
  Removed in the December 2026 cleanup: budgets live in the separate budget
  portal, escalation is a flag on risks and action items (§16), and client
  milestones are added on Milestones & Payments.
- **"Why is Health red when the project feels fine?"** Hover the health
  badge or read the reasons under the Health tile — it's either an open high
  risk or issue (Risk & CR → Risk Register, "Open — high") or SPI below 0.9.
- **"My Work is empty / I'm not in My Work."** Only Super Admin, Admin, and
  PM have it. Your account has to be linked to your People record, and an item
  needs a date (§21). **All items** shows the ones other people own.
- **"I can't permanently delete something."** Only a Super Admin can, and
  only after it's been soft-deleted.
- **"There's no AI assistant tab."** It shows only to Super Admin and the
  project's PM, and only when the server has the AI assistant switched on
  (§34). Settings → Jobs & Email says whether it is, and which version the
  server runs.

## 26. Setup tab

Project tab for the project's **PM** and **Super Admin** only (hidden from
everyone else). It turns the template's due rules and owner roles into this
project's dates and owners.

- **Dates and project type** — start date, end date, project type (VR, AR,
  WebXR, Non-XR), practice area, technology. Moving a date offers **Save and
  move N items**: every not-started, dated one-off item moves by the same
  number of days (items timed from the start follow the start date; items timed
  from the end follow the end date). **Save dates only** leaves them.
  Changing the project type marks untouched items it excludes as N/A (with the
  reason QMS needs) and restores items an earlier type had marked.
- **Who owns the checklist items** — each role that owns items on this
  project, who fills it on the staffing plan (or **Not filled: items go
  to** the Project Manager) and how many open items it has. Change who fills a role
  on Team → Staffing plan (§15).
- **Fill empty dates and owners** — shows how many not-started items can get a
  date or an owner, and fills them. Never overwrites.

Due-date maths: planned date = start (or end) + the rule's days. Rules are
written for a ~4-month project; a shorter project compresses them in
proportion (never below a quarter) so the order of stages still fits.

## 27. Alerts, email digest and calendar

- **Alerts** (bell at the top of the sidebar, every role) — something that
  needs you straight away: a risk or issue becomes an **open high** (alerts the
  project's PMs and the risk's owner), a **client milestone goes overdue**, or
  a **High/Extreme dependency passes its expected date** (both alert the
  project's PMs, once per due date), or a risk or action item is **escalated**
  (alerts the PMs and its owner). Mark one or all as read.
- **Early warnings** (each working morning) alert the project's PMs and every
  Super Admin, Admin and Management user when:
  - **SPI has fallen three sprints in a row**: the cumulative SPI after each of
    the last three closed sprints is lower than after the one before. Once per
    closed sprint while it keeps falling;
  - **health got worse two weeks running** in the weekly snapshots, for
    example Healthy → At Risk → Critical, or At Risk with more reasons each
    week. Once per week.
- **Daily digest** — one email each working morning (not Friday or Saturday)
  with your overdue items and what's due in the next 7 days; nothing on a day
  with nothing due. On by default for PMs and for anyone who owns items; off by
  default for Super Admin and TPM.
- **Settings → My preferences** (bottom of the sidebar) — turn the digest and alert emails on or off,
  and create a private **calendar link** to subscribe to in Outlook (Add
  calendar → Subscribe from web). It shows open checklist items, milestones and
  action items on projects you manage, plus anything assigned to you, and
  updates by itself. Replace or turn off the link if it leaks.
- Email needs the server's SMTP settings (Settings → Jobs & Email says whether
  it's on). Without them, alerts still appear in the portal.

## 28. Reports: status, sprint, UAT and CPI

**Reports** tab on each project. Super Admin, Admin, Management and the
project's PM can open it. Guests, Members and Tech Leads can't, and neither
can **View all projects**: a report is a
draft until the project's PM reads it through and sends it. Nothing is sent to
the client from the portal.

Each report keeps the figures it was made from, so a past report doesn't
change as the project moves on. The project's PM or a Super Admin makes and
deletes reports; everyone who can open the tab can download them.

The page has one tab per kind of report: **Status**, **Sprint**, **UAT**,
**CPI** and **Closing**, each showing how many have been made. Each tab has the
form to make that report, then **Made so far**. Switching tabs keeps what you've
typed, and the address remembers the tab (…/reports#sprint) for a refresh or a
shared link. The AI client emails sit in their own **Client email** box under
the sprint and UAT forms.

### Status report

- **Make report**:
  - pick the period (the last 7 days by default) and, optionally, add your
    commentary, which goes at the top;
  - the portal builds a Word document from what's already recorded: health and
    why, checklist and delivery progress, SPI, the running sprint, what was
    completed in the period (checklist items, milestones, closed sprints),
    what's due in the next two weeks, open high risks and escalated items,
    overdue dependencies, open action items, and change requests;
  - it has **no money figures and no internal notes**, so after a read-through
    you can send it to the client.
- **Weekly**: every Thursday at 17:00 (the server can change the day and
  time), the portal makes one for each active project and emails it to the
  project's PMs as an attachment. This needs email and the scheduler to be on;
  Settings → Jobs & Email shows both.
- Every report, by hand or weekly, is logged as evidence on the PM checklist's
  "weekly status report" cadence item.
- Download any past report from the list. The PM or a Super Admin can delete
  one; the evidence entry stays.

### Sprint report

For the client and the team: one Word document per sprint, in the BS23 house
layout. It has the sprint's dates, goal and who prepared it, then:

- **Sprint Review Summary**: what the sprint set out to do (its goal), how
  many work items and story points were completed, what carries over and
  what's next, written by the portal from the numbers. Your note, if you add
  one, follows it.
- **Completed Sprint Tasks** (at 100%, the 0/100 rule) and **Carry-Over
  Tasks**, with the sprint each one moved to and how far along it is.
- **Velocity**: tasks planned, completed and carried forward, the completion
  rate, and story points planned and completed.
- **Client Feedback**: what you type in, with the sprint review meeting link;
  "No comments for this sprint." when there's none.
- **Upcoming Sprint Plan**: the next sprint's goal, dates and work items.

A sprint that hasn't started gets a plan-only report ("Sprint 1 Plan"). When a
sprint is closed, the portal makes its report straight away (prepared by
whoever closed it) and alerts the project's PMs. To add the client's feedback
or a note, make it again from the Reports tab: pick the sprint, fill in the
fields, **Make sprint report**. No money figures.

**Draft with AI (experimental):** when the server has the AI assistant
switched on, the project's PM and Super Admin see **Draft with AI** under the
note. A small AI model, running in your own browser (the same one the
other AI drafts use, downloaded once), writes a short note: what the sprint
delivered, in plain words, and what the next sprint focuses on. It sees only
task titles, never points, hours or money, and the portal removes any sentence
it writes about money, carry-over, or whether the work was all done or on time:
the review summary above states those from the numbers. Read every sentence
and edit it before you make the report. It needs a recent Chrome or Edge with
WebGPU.

**Draft cover email (AI, experimental):** for the same people, under the
form. It drafts the email you send with the report:
- the portal writes the subject, greeting (the project's client), the line
  saying the report is attached, the review meeting link (if you gave one),
  and your sign-off;
- the in-browser model writes two or three sentences of highlights from the
  task titles; the portal removes any sentence about money, carry-over or
  whether the work was all done or on time, and any number that isn't a
  task's own.

Edit it, then **Copy email** or **Open in email app** (add the client's
address there). The portal doesn't send or keep it.

### UAT report

For the client and the team: where user acceptance testing stands, for one
release or all of them. It has the sign-off status and date, a summary line,
cases by status with the **pass rate** (passed ÷ cases run, where a case
counts as run once it has passed or failed), defects by severity (open and
closed; Closed and Rejected count as closed), **open blockers** (open High or
Critical defects, and Blocked cases), the open defects, and the full case
list. No money figures. **Blockers and risks** (optional) is your note,
printed under the open blockers: what stands between the release and
sign-off, and what could still go wrong.

**Draft with AI (experimental):** when the server has the AI assistant
switched on, the project's PM and Super Admin (with UAT write access) see
**Draft with AI** under that note. The same small in-browser model writes 2
to 4 sentences from the report's facts: the case counts, the open defects
(severity, status and fix date, never owners) and the blocked and failed
cases. The portal then removes any sentence that gives a count, date or
other number the facts don't have, names a severity no open defect has,
claims every case passed, mentions money, or says when sign-off will
happen. If what's left no longer names the main blocker, it tries once more.
It can still get a case's status wrong, so read every sentence against the
report before you make it. With nothing open, failed, blocked or still to
run, there's nothing to draft.

**Draft sign-off email (AI, experimental):** for the same people, under the
form: the email asking the client to sign off the scope you picked.
- The portal writes the subject, greeting, the line saying the report is
  attached, the case counts and the open defects by severity, the ask, and
  your sign-off.
- When every case has run, none failed or is blocked, and no Critical or
  High defect is open, the portal writes the whole email and asks for
  sign-off outright.
- Otherwise the in-browser model adds a paragraph on what's still open, with
  the same checks as **Blockers and risks** above. The email then asks the
  client to sign off with those as known issues, or wait until they're
  resolved.

Edit it, then copy it or open it in your email app. The portal doesn't send
or keep it.

### CPI report

Internal only: an Excel workbook, one block per sprint, newest on the left
(sprints that have started). Each block has:

- the team on that sprint: engagement, planned hours (engagement × working
  days × 8, with Friday and Saturday off), Jira hours and productive %
  (Jira hours ÷ the sprint's full-time hours);
- the WBS items worked on: story points, % complete, earned points and hours
  logged on each in that sprint;
- the figures: **PV** (committed story points), **EV** (points of items at
  100%), **AC** (hours on the sprint's tasks ÷ 8 × each task's competency
  multiplier, in man-days), CV, SV, **CPI** (EV ÷ AC, the Sprints page's
  Effort Index), **SPI** (EV ÷ PV), and cumulative EV, AC and CPI.

The **WBS** sheet lists every task with its sprint, progress and earned
value; the **Guide** sheet explains each figure. Competency multipliers are
visible to Super Admin only, so the per-person multiplier and weighted hours
(and a **Config** sheet of the competency levels) appear only in a copy a
Super Admin downloads. A weekly view may come later.

## 29. Sprint retros

**Delivery → Retros.** Super Admin, Admin, Management and the PM see them; the
PM (Delivery write access) runs them.

1. **New retro**:
   - give it a title and pick the sprint (by default the one that just closed);
   - pick a format: Went well / To improve / Ideas, Start / Stop / Continue,
     4Ls, or Mad / Sad / Glad. You can rename the columns (2 to 5);
   - choose how many hours the link stays open (8 by default, 48 at most);
     the board shows the date and time it closes.
2. **Share the link** (Copy link) with the team. The link needs no portal
   account. On it, people:
   - add cards to any column, with their name or anonymously;
   - delete their own cards;
   - vote for the cards that matter most (3 votes each; click again to take a
     vote back);
   - rate how the sprint felt from 1 to 5.

   The page refreshes itself every 10 seconds.
3. **Watch the board** on the retro's page. It also refreshes itself. You can:
   - **Hide** an off-topic card; it disappears from the team's page;
   - use **Make action item** on a card: edit the wording, pick an owner and a
     due date (a week from today by default). The action item appears on the
     Decisions tab, noting the retro it came from.
4. **Close retro** when you're done:
   - the link stops working;
   - a summary is kept (cards, people, average rating, top-voted cards, action
     items);
   - the retro is logged as evidence on the PM checklist's retrospective
     cadence item.

   **Reopen for 8 hours** brings it back if needed.
5. The **next retro** shows the last retro's action items, crossed out when
   they're done, so the team starts by checking last time's promises.

If a link is shared too widely, **New link** replaces it and the old one stops
working. **Delete** removes the retro and its cards; action items made from it
stay.

## 30. What the portal does by itself

Automatic changes are signed **PM Portal (automatic)** in the Activity log.

- **Auto-completed checklist items.** Every 30 minutes the portal completes an
  open checklist item when its evidence is already in the portal:

  | Item | Completed when |
  |---|---|
  | Prepare the Project Management Plan | PM Plan's charter and methodology sections are all filled |
  | Estimate Epics… and set the delivery timeline | every WBS task has story points and the project has an end date |
  | Build the WBS | the WBS is in Delivery → Tasks |
  | Prepare the product backlog, milestone and release plan | a milestone has a date and a sprint has tasks |
  | Production deployment (DevOps) | a Production release is marked Deployed (dated by its release date) |

  The item gets a date, a link to the evidence, a note, and a purple
  **System** badge. Hover over the badge to see why the item is done. If it's
  wrong, use **Undo automatic completion** in the row menu: the item goes back
  to how it was, and the portal won't complete it again. Reopening it by hand
  does the same. UAT sign-off follows the Releases tab (§11).
- **Auto-logged evidence.** Starting a sprint logs "sprint planning", closing
  it logs "sprint review", closing a retro logs "retrospective", and making a
  status report logs "weekly status report". Each appears in that cadence
  item's log, recorded by the portal. You can still add your own evidence,
  such as the SRS Sprint PDF.
- **Sprint report on close.** Closing a sprint makes its sprint report on the
  Reports tab and alerts the project's PMs to read it through (§28).
- **Automatic risks and action items** (every morning):
  - when cumulative **SPI falls below 0.90** after at least two closed sprints,
    a schedule risk is raised and the PMs get an alert. Closing the risk is up
    to you;
  - when a **dependency is overdue** (High/Extreme at once, others after a
    week), an action item to chase it is added on the Decisions tab;
  - when a **milestone is complete but its payment is Not Invoiced**, an action
    item to raise the invoice is added.

  Each is raised once. The action items mark themselves Done when the
  dependency arrives or the payment is marked Invoiced.
- **Action items from code reviews**, as soon as a review is uploaded: one for
  each failed Required check. They mark themselves Done when a later review of
  the same pull request passes the check (§11).
- **Weekly health snapshot and early warnings**: every Thursday evening the
  portal saves each active project's health, for the trend arrows on the
  Portfolio and Dashboard (§20, §6). Each working morning it alerts when SPI
  has fallen three sprints in a row or health got worse two weeks running
  (§27).
- **Access from staffing plans** (every night): portal access given by a
  staffing plan whose end date has passed is removed, and Project user
  accounts newly on a plan get theirs. Access already stops on the day after
  the end date, before this runs.

## 31. Entering data faster

- **Complete with evidence.** On a checklist row, **Complete** opens a small
  dialog:
  - paste a link, or drop a file (PDF, Word, Excel, PowerPoint, images, email,
    zip; up to 10 MB);
  - the item becomes Completed, dated today (you can change the date);
  - you become the owner if your account is linked to a person.

  The **Log** form on ongoing cadence items takes a file the same way. Files
  open from the item's link. Only people who can see that checklist can open
  them, and removing a log removes its file.
- **Saved views.** **Views** next to the filters on Delivery → Tasks (active
  tasks), the Risk Register, the Presales table and People saves your filters,
  sorting and rows per page under a name.
  - Pick a view to show it, or **Standard view** to go back.
  - **☆** makes the list open with that view; click **★** to stop.
  - Change a filter while a view is showing, and Views offers to update it.
  - Task and risk views work on all your projects. One that picks a sprint or a
    person is kept on its project only, and can open just that project's list.
  - Only you see your views. A search result or a risk alert still shows its item,
    whichever view the list opens with. You can keep 30 per list.
- **My Work quick actions:**
  - **Complete** (checklist items, with evidence);
  - **Done** (action items, dependencies, presales actions);
  - **Reschedule** (next working day, in 3 days, in a week, or a date);
  - **Snooze**: hides the item from your My Work, your badge and your digest
    until the date you pick. Others still see it. **Snoozed** at the bottom
    lists what you've put off, with **Show again**.
- **Import from Jira** (Delivery → Tasks). In Jira, filter the project's
  issues and choose Export → CSV (all fields), then upload the file. Issues
  match tasks by Jira key = WBS#. New and existing tasks get everything in one
  import:
  - story points, from whichever points field your Jira fills in ("Story
    Points" or "Story point estimate");
  - the latest sprint, when the portal has a sprint with the same name;
  - the assignee, when they're on the project's team;
  - % complete from the status: Done 100%, To Do 0%, in progress keeps your
    figure (or 50%);
  - hours from Time Spent;
  - titles, unless you untick **Update task titles**.

  Where Jira has no points, hours, sprint or assignee, the portal's stay.
  Progress and hours need the task in a sprint. The screen also asks about:
  - **Sprints not in the portal.** Tick one and enter its dates (the file
    doesn't have them) to add it as a draft and move its tasks there; you start
    it yourself as usual. If a sprint was only renamed in Jira, rename the
    portal's sprint instead and import again, or you'll have two.
  - **People not on this project's team.** Tick someone who is in People and
    pick their role to add them and assign their tasks. This works like the Team
    tab: it can give their portal account access to the project, and checklist
    items owned by that role move to them. Someone who isn't in People has to be
    added by a Super Admin first, with the name spelled as in Jira (capitals and
    dots don't matter).
  - **Statuses in progress**, such as "Dev done". Choose whether each counts as
    in progress or complete. A task earns its points only at 100%, so choose
    complete only when no testing is left. The choice is kept for the next
    import and the live sync (§33).
  - **Epics.** Left out unless you tick them. If an earlier import added them,
    the screen says so; delete them from the task list if you don't want them
    counted.

  Only the project's PM or a Super Admin can add people or change what counts as
  complete. You see every change before anything is saved. Tasks in a closed
  sprint are left alone. Upload a fresh export whenever you like: only real
  differences change.

  PV, EV and AV stay at 0 until you start the sprint.
- **Paste or import** (Risks, Dependencies, UAT cases, UAT defects, Releases).
  Copy rows from Excel *with the heading row* and paste them, or fill in
  **Download template** and upload it:
  - each row shows **Will add**, **Skip** (already there, or repeats an earlier
    row) or **Fix first** (with the reason);
  - only the rows marked Will add are saved;
  - dates can be 2026-12-31, 31/12/2026 or 31 Dec 2026;
  - people are matched by their name in the portal.
- **Import meeting notes** (Decisions tab). Paste the minutes:
  - lines starting `Action:`, `Decision:` or `Risk:` become items;
  - `@Rafi` or `@"Rafi Ahmed"` sets the owner;
  - `by Friday`, `by 15 Dec`, `by 15/12`, `by tomorrow` or `by EOW` (Thursday)
    sets an action's due date;
  - decisions get the meeting date.

  Check and edit the list, untick anything to leave out, then save.

  **Read with AI (experimental):** when the server has the AI assistant
  switched on, the project's PM and Super Admin also see **Read with AI** in
  the dialog, for minutes written freely (no `Action:` lines). A small
  in-browser model (§34) lists the action items, decisions
  and risks. It reads long notes part by part, then takes a second look at
  lines that read like an item but were skipped. The portal then checks
  each item against the notes:
  - an owner is kept only if the notes name them; it's matched to People as
    above, and a name that matches nobody shows as "Name? pick…";
  - a due date is kept only if the notes say it, and is worked out from the
    meeting date; one it can't work out ("asap", "after the backups") is
    shown under the item for you to set;
  - an item the portal can't find in the notes is marked **Not found in the
    notes** and starts unticked;
  - "Nadia will load the questions" becomes an action, whatever the model
    called it.

  The rows land in the same review table: check the type, wording, owner and
  date of each one before saving. Nothing leaves your computer.
- **Bulk edit.** Tick rows (or the heading box for all rows shown), then set
  the fields in the bar that appears; fields left on **Keep** don't change:
  - checklist: status, owner, planned date;
  - Tasks: move to a sprint or the backlog, or assign;
  - Risks: status, owner;
  - UAT cases: status, owner, executed date.

## 32. Closing report

**Reports tab → Project closing report.** The PM or a Super Admin makes it;
Admin and Management can read it.

**Lessons learned** are at the top of the same tab. Write one lesson at a
time, any time during the project, and give each at least one tag:
Estimation, Client, Technical, Team or Process. They go into the closing report
and the lessons library (§20), where every PM can read them. The closing report goes to the
client, so tick **Internal only** to leave a lesson out of it; it still shows in
the library.

1. Fill in the **closure details**, which the portal can't know:
   - a short summary;
   - the customer satisfaction result;
   - the completion certificate link. Saving the link also completes "Obtain
     the formal completion certificate" with it as evidence.
2. **Generate closing report.** Because it has the money, only people who see
   the project's money (its PM, or **Sees money**: Read Full on the Dashboard
   and on Milestones & Payments) can download it. The Word
   document covers:
   - planned against actual start and end, and the variance;
   - scope delivered (tasks and story points) and approved change requests;
   - milestones with client sign-off and payment;
   - contract value against collected and invoiced;
   - final SPI, Effort Index and health;
   - releases, UAT results and open defects;
   - risks raised and realised;
   - the team;
   - QMS compliance;
   - the closing checklist.

   A note lists anything still missing (open defects, uncollected payments,
   blank closure details).
3. The report is filed on "Send the Project Closure Report" (In progress, with
   the report as its link). When it has gone to the client, **Mark sent**: the
   item completes and the sent report is kept as the record. Drafts can be
   deleted.

**Follow-on work**, under the closing report, lists the presales leads
started from this project or its change requests. A Super Admin or the
project's PM can **+ Create follow-on presales lead**: the new-deal form
starts with the client, practice area, PM as owner and the closing summary
(§18).

## 33. Integrations: Jira, Microsoft 365 and the pipeline

**Setup → Integrations.** The project's PM or a Super Admin connects the tools
the team already uses, so their data reaches the portal without typing or
uploading. Each connection is off until it's set up. Everything a sync changes
shows as **System** in the Activity log.

**Jira**
1. Choose Cloud or Server, enter the site address and the project key, and
   paste an API token. On Cloud, also enter the email of the account the token
   belongs to.
2. **Test connection** shows whose token it is and finds a sample issue.
   Switch the sync on and **Save**.
3. Every 15 minutes the portal reads the issues and updates the matching WBS
   tasks (WBS# = Jira key):
   - story points;
   - % complete from the status;
   - hours from time logged;
   - the sprint and the assignee.

   Task titles stay as they are in the portal. New issues are added if you
   ticked that; epics never are. Assignees have to be on the project's team
   first: the sync log names anyone who isn't. **Other statuses that count as
   complete** is the same list the CSV import keeps.

   Jira sprints the portal doesn't have are added as draft sprints. You still
   start and close sprints yourself; the portal tells you when Jira's sprint
   state is different. Closed sprints are never changed.
4. Optional: **Make the webhook link** and give it to a Jira admin. Changes
   then arrive within seconds instead of at the next sync.

The CSV import on Delivery → Tasks still works as a fallback.

**Microsoft 365** (once IT has set up the portal's Microsoft app)
- **Sign in with Microsoft** appears on the login page for BS23 staff. An
  existing account with the same email is used. A first-time sign-in creates
  an account at the level in `MICROSOFT_DEFAULT_ROLE` (Project user or Guest;
  Guest if unset; PM means a Project user with **Presales & clients**) linked
  to their People record. A Project user gets the projects they're on the
  staffing plan of straight away; otherwise a Super Admin or Admin gives it a
  level and projects.
  Clients and guests keep using email and password.
- **Create channel and folder** makes the project's Teams channel and
  SharePoint folder. It completes "Create MS Teams channel and SharePoint
  space" with the link, and links the folder on the project repository item.
  The New Project dialog offers the same.
- **Meeting evidence from Outlook**: switch it on, and every hour finished
  meetings in the PM's calendar whose title names the project and a ceremony
  are logged on the matching recurring item, with the meeting as evidence.
  Examples: "Sprint review – Acme VR", "Acme VR backlog refinement". The
  ceremonies are refinement, sprint planning, sprint review, retrospective and
  status meeting.

**Release pipeline**
1. **Make a token** and save it in the pipeline as a secret. It's shown once;
   make a new one if it's lost, and the old one stops working.
2. Add the example step to the deploy job. Each deploy then creates or updates
   the release with its version, build, environment and status. A successful
   production deploy completes the production deployment checklist item.
3. The pipeline can also send its security scan report. It attaches to the
   release (shown under Evidence on the Releases page) and completes the
   security scan checklist item.

**Sync log.** The bottom of the page lists the last 40 syncs, webhooks and
pipeline calls, with what changed or why one failed. Failed syncs have
**Retry**. While one keeps failing, the PM gets one alert a day.

## 34. AI assistant (experimental)

The **AI assistant** tab gathers every AI tool for the project in one place.
Super Admin and the project's PM see it when the server has the AI assistant
switched on (`AI_ASSISTANT_ENABLED=true`); for anyone else the tab isn't there
and the page doesn't exist.

A small model runs in your own browser: nothing about the project leaves your
computer, and nothing is saved or sent until you check it. It needs a recent
Chrome or Edge with WebGPU. The first draft downloads the model once (about
2 GB, or 1 GB for the **Light** one) and keeps it in that browser.

- **Model in this browser:** whether this browser can run it, which model
  every AI tool uses, and whether it's downloaded. **Download now** fetches it
  ahead of the first draft; **Remove model** frees the space.
- **The tools,** each with **Open**, which goes to the page where it works:
  - *Plan the work:* PM Plan charter (§13), Sprint goal (§11), Change request
    impact (§9).
  - *Test and track:* UAT test cases (§11), Meeting notes (§31), Explain a
    checklist item (§7), Explain CPI and SPI (§11).
  - *Report and write to the client:* Sprint report note and cover email,
    UAT blockers note and sign-off email (§28), Delay notice (§8).

A tool you can't use here (no write access to that part of the project) is
greyed out. Code works out every number and date; the model only writes words,
and it can still miss or invent things, so check every line.
