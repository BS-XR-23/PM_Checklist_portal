# User Access Plan

**Status:** being built (2026-12-23): PR 1 (#77), PR 2a (#78) and PR 2b (#79) are merged; PR 2c, the Sees money tick, is merged (#80). Decisions 6 (clients and milestone payments) and 5 (Tech Lead money) are in review.

**Decided so far:**
- Admins see money by default.
- PMs still add presales deals and clients.
- Guests and clients only read.
- From 2b, Admins assign people to projects and manage Project user and Guest accounts.
- **View all projects** reads like Management without money.
- Deal values stay with **Presales & clients**; a Super Admin can take **Sees money** away from an Admin.
- New clients see milestones without payments (Read limited); existing clients keep what they have.
- Tech Leads see effort, the PM Plan budget and CR rates, never the contract value or payments.

The open decisions are in §11.

Related: roadmap decision **A2** (cap clients at Read) is answered by decision 3, and **P4.1** is affected by decision 8 (`docs/ROADMAP_PLAN.md`).

## 1. The recommendation in short

Who can do what is set in two layers:

1. **Portal level, one per person.** It decides what they see across the portal and how many projects. There are five levels: **Super Admin**, **Admin**, **Management**, **Project user** and **Guest**.
2. **Project role, one per person per project.** It decides what they do inside that project. There are four roles: **PM**, **Tech Lead**, **Member** and **Viewer**.

Three **ticks** can be added to a person: **Sees money**, **Presales & clients** and **View all projects**.

That is the whole system. There are no custom portal roles and no exceptions for individual people.

What a Super Admin can change without a code change:
- the name of every level and project role
- what each project role may do in each project area
- which powers Admins have

The code checks **what someone may do** ("can this person add a deal?") and never a role's name.

## 2. Portal users and people

These are two lists, linked where they overlap. The portal already works this way (`User` and `Person`, linked by `Person.userId`); this plan keeps it.

| | **People** (`Person`) | **Portal users** (`User`) |
|---|---|---|
| Who | Everyone who works on projects, including people who never log in | Everyone who logs in |
| Used for | Staffing, allocation, owners of checklist items, risks and actions | Access: what they see and change |
| Linked | To at most one portal user | To at most one person |

Adding a person to a project's staffing never creates a login. Giving someone a login doesn't put them on staffing.

## 3. How it works today

**Seven global roles** (`Role` in `prisma/schema.prisma`):

| Role | Shown as | Access |
|---|---|---|
| `ADMIN` | Super Admin | Everything |
| `TPM` | Admin | Reads every project; changes project data only through an override with a reason (`performTpmOverride`); writes presales and clients |
| `PROGRAM_MANAGER` | Management | Reads every project, with money; no Decision Log or Action Items |
| `PM` | PM | Writes the projects where their membership says PM; presales and clients |
| `TEAM_MEMBER` | Team member | Per-module access on projects they're on, mostly from staffing (`lib/staffing-access-core.ts`) |
| `CLIENT` | Client | Per-module access on their projects; Standard Client preset |
| `LIMITED` | Guest | Per-module access on their projects |

**Per-project access already exists.** A `ProjectMembership` holds `ModulePermission` rows: 16 project areas (`ModuleName`), each set to `NONE`, `READ_LIMITED`, `READ_FULL` or `WRITE`.
- `READ_LIMITED` hides money and Notes. That is how money is hidden inside a project today.
- `accessCustomized` marks a membership whose access was changed by hand.

**Role names are checked directly in code:** about 130 `role === "…"` checks in 78 files under `app/`, `lib/` and `components/`. That's why renaming a role or changing its access needs a code change today.

## 4. Layer 1: portal level

| Level | Projects they see | What they can change across the portal | Money by default |
|---|---|---|---|
| **Super Admin** | All | Everything | Yes (always) |
| **Admin** | All | Runs projects and people, within the powers a Super Admin gives Admins (§6) | Yes |
| **Management** | All | Nothing (read only) | Yes, can be turned off per person |
| **Project user** | Only the projects they're on (all with **View all projects**) | Depends on their project role (§5) and ticks | Only on projects where they're PM |
| **Guest** | Only the projects they're on, only the areas picked for them there | Nothing | No |

### The three ticks

| Tick | What it adds | Who has it by default |
|---|---|---|
| **Sees money** | Contract value, payments, rates, budgets and deal values on every project and page they can see | Super Admin (fixed), Admin, Management |
| **Presales & clients** | Add and work presales deals; add clients and keep their contacts and notes | Super Admin (fixed). Given automatically when someone is first made PM on a project. Given by hand to BAs and project owners |
| **View all projects** | Read every project, without money unless **Sees money** is also ticked | Nobody (Management and Admin see all projects anyway) |

A Super Admin or Admin can untick **Presales & clients** for a PM who shouldn't have it. Giving it at the first PM assignment is stored as a normal tick, not a hidden rule, so the person's page always shows what they have.

**Client pages:** Super Admin, Admin, Management and anyone with **Presales & clients** see them.
- Money there follows **Sees money**.
- Without it, a person sees money only for the projects where they're PM. That's how the client pages work today (#75).

**Management without money:**
- Inside projects, they read every area as `READ_LIMITED` instead of `READ_FULL`.
- On the Portfolio, Presales and client pages, money figures are hidden. Counts, stages and dates stay.

## 5. Layer 2: project role

Set on the project's Team tab, separately for each project. A project role is a starting set of `ModulePermission` rows, so it builds on what exists.

| Project area | **PM** (owner) | **Tech Lead** (co-owner) | **Member** | **Viewer** |
|---|---|---|---|---|
| Dashboard | Write | Read full | Read full | Picked per guest |
| PM checklist | Write | Read limited (no money) | Read limited | Picked per guest |
| PM Plan | Write | Read full (with the budget) | Read limited | Picked per guest |
| Dev, DevOps, QA, Creative XR checklists | Write | Write | Write on the checklists their staffing roles own; read the rest | Picked per guest |
| Delivery (tasks, sprints, code reviews) | Write | Write | Write own tasks | Picked per guest |
| Releases, UAT, Dependencies | Write | Write | Read full | Picked per guest |
| Risks, Action Items | Write | Write | Read full | Picked per guest |
| Change requests | Write | Read full (with rates) | – | Picked per guest |
| Decision Log | Write | Read limited | – | Picked per guest |
| Milestones & payments | Write | Read limited (dates, no money) | – | Picked per guest |
| Team, Setup, Activity tabs | Write | Read | – | – |

**Rules:**
- **PM and Tech Lead are the owners.** There can be more than one of each on a project.
- **Member** is today's staffing default (what a lead needs to read, write on the checklists their roles own). Staffing keeps creating Member memberships. A Super Admin or Admin changes someone to Tech Lead by hand.
- **Viewer** is for Guests. It never writes. A Super Admin, or an Admin if switched on, picks which areas a Viewer sees (today's per-module screen and presets, with Write removed).
- **Money inside a project:** **Sees money** turns any "Read limited" into "Read full" for that person. A PM always sees their own project's money.
- **The level limits the role.** A Guest can only be a Viewer. If a PM is moved to Guest, their PM memberships stop giving write access, as today.
- **Changing a role's access:** a Super Admin edits this table in Settings. It applies to new memberships and to existing ones that weren't changed by hand (`accessCustomized`).

## 6. Admin: powers a Super Admin switches on or off

What Admins should do isn't settled, so each power is a switch in **Settings → Roles**. Turning one on or off applies to every Admin.

| Admin power | Default |
|---|---|
| Create and archive projects | On |
| Add people to a project and set their project role | On |
| Pick a Viewer's areas on a project | On |
| Override a project item with a reason (today's override) | On |
| Give **Presales & clients** or **View all projects** | On |
| Add and edit presales deals and clients themselves | On |
| Create portal accounts as Project user or Guest; change someone between those two | On |
| Give or remove **Sees money** | Off |

An Admin can never:
- make someone Admin or Super Admin
- change an Admin's or Super Admin's access
- change settings, rename levels or roles, or edit the project-role table
- permanently delete anything

## 7. Who can give what

| Action | Super Admin | Admin |
|---|---|---|
| Set someone's level | Any level | Project user or Guest (if switched on) |
| Give the three ticks | ✓ | Per §6 |
| Add people to a project, set PM / Tech Lead / Member / Viewer | ✓ | If switched on |
| Pick a Viewer's areas | ✓ | If switched on |
| Rename levels and roles, edit the project-role table, switch Admin powers | ✓ | – |

Today only a Super Admin manages a project's team (`app/projects/[projectId]/team/team-actions.ts`). Staffing still adds Members by itself. Whether a project's PM may also add people to their own project is decision 9 (§11).

**Guardrails:**
- There must always be at least one active Super Admin. A Super Admin can't remove their own level.
- Nobody can give a power they don't have themselves.
- Every change of level, tick, project role or Admin power is written to the Audit Log.
- Money, permanent delete and user management are always separate powers. Write on an area never includes them.

## 8. Renaming

Every level and project role has a fixed key in the code and a name you choose in **Settings → Roles**:

| Key (never changes) | Default name |
|---|---|
| `SUPER_ADMIN` | Super Admin |
| `ADMIN` | Admin |
| `MANAGEMENT` | Management |
| `PROJECT_USER` | Project user |
| `GUEST` | Guest |
| `PM` | PM |
| `TECH_LEAD` | Tech Lead |
| `MEMBER` | Member |
| `VIEWER` | Viewer |

The new names show in the sidebar, the user list, the Team tab, the in-app help and exports. The User Guide refers to the default names.

## 9. How people fit

| Person | Level | Ticks | Project role |
|---|---|---|---|
| Portal owner | Super Admin | – | – |
| Admin (runs projects and assignments) | Admin | Sees money | – |
| Top management | Management | Sees money, or not | – |
| Project manager | Project user | Presales & clients (given at first PM assignment) | PM on their projects |
| Tech lead | Project user | – | Tech Lead on their projects |
| BA / project owner | Project user | Presales & clients | PM where they also manage the project |
| General user, own projects | Project user | – | Member |
| General user, all projects with limits | Project user | View all projects | Member on their own |
| Client or outside guest | Guest | – | Viewer, with areas picked per project |

## 10. Moving from today, and the build order

### What each person becomes

| Today | Becomes | Ticks | Their memberships |
|---|---|---|---|
| `ADMIN` | Super Admin | all (fixed) | unchanged |
| `TPM` | Admin | Sees money, Presales & clients | unchanged |
| `PROGRAM_MANAGER` | Management | Sees money | unchanged |
| `PM` | Project user | Presales & clients | `PM` → PM; others → Member |
| `TEAM_MEMBER` | Project user | – | → Member, keeping their module rows |
| `CLIENT`, `LIMITED` | Guest | – | → Viewer, keeping their module rows; any `WRITE` row becomes `READ_FULL` |

After the move, everyone sees and does exactly what they do today, with three intended exceptions:
- Guests lose any write access (decided: guests only read).
- Management loses nothing; Decision Log and Action Items stay hidden from them, as today.
- A Tech Lead doesn't exist until someone is made one.

Before running the move on production, count the Client and Guest `WRITE` rows on a copy of the production data. Tell the affected PMs if there are any.

### Three PRs, each releasable on its own

**PR 1: "can" checks, no visible change.** Done (#77).
- A new pure module `lib/access-core.ts` answers questions such as `can(user, "presales.write")`, `can(user, "project.create")` and `seesMoney(user, project)`, worked out from today's roles.
- The ~130 role checks are replaced by these questions. `computeModuleAccess` and `computeProjectAccess` in `lib/rbac-core.ts` stay the entry points.
- Tests: a table test that, for every role and every question, the answer equals what the code allowed before. `scripts/smoke-roles.mjs` gives the same results. All existing tests pass unchanged.

**PR 2: levels, ticks and project roles**, built as three PRs:

*2a: the data, read from the new columns.* Done (#78).
- Migration `20261229120000_portal_levels`:
  - `User` gets `level` (`PortalLevel`) and `presalesAccess`.
  - `ProjectMembership` gets `accessRole` (`ProjectAccessRole`: PM, Tech Lead, Member, Viewer). It isn't called `projectRole` because a `ProjectRole` model already holds the staffing roles list (Settings → Project roles).
  - Backfilled per the table above. Database triggers keep the new columns in step with `role` while the Portal accounts screens still set `role`.
  - Client and Guest `WRITE` rows become `READ_FULL`.
- `lib/access-core.ts` reads level, the Presales & clients tick and "PM on at least one non-deleted project" instead of the role. Who may be made a project's PM still goes by role.
- Visible changes: guests only read (the Team tab no longer offers them Write); the PM pages need PM on a project (decision 10); Client and Guest are one level, so a client sees My Engagement before their account is linked to a person.

*2b: the screens.* Done (#79). Portal accounts show and set level and ticks; the Team tab sets project roles; Tech Lead becomes available; the **View all projects** tick; the update triggers are dropped and `role` stays, written as a derived value and read by nothing that decides access, for one release. As built:
- Migration `20261230120000_portal_levels_screens` adds `User.viewAllProjects`, drops both update triggers and keeps insert-only ones, so a row inserted with only `role` (seeds, scripts) still gets a level and project role. The cleanup PR removes them with `role`.
- Admins have the §6 powers that don't need Settings → Roles, fixed on: add people to projects and set their project role and Viewer areas; create, import and change Project user and Guest accounts; give **Presales & clients** and **View all projects**. They still can't touch Admin, Super Admin or Management accounts (§7).
- **View all projects** reads like Management without money: `READ_LIMITED` on every area, Decision Log and Action Items hidden. On a project they're on, the higher of that and their project role applies.
- §5's table is a code constant (`TECH_LEAD_PERMISSIONS` and the starting rows in `lib/rbac-core.ts`); the editable `ProjectRoleAccess` table moves to PR 3. A new Viewer starts as Standard Client or read-limited everywhere, picked when they're added.
- A Tech Lead reads the Team and Activity tabs; the Setup tab stays with the PM for now.
- Microsoft sign-in still refuses accounts that were Clients (`role` = `CLIENT`).

*2c: money.* Done (#80). The **Sees money** tick hides money on the Portfolio, Presales and exports, and turns Read limited into Read full inside projects (§5). As built:
- Migration `20261231120000_portal_sees_money` adds `User.seesMoney`, ticked for every Super Admin, Admin and Management, so nobody loses money they see today. The insert-only fill-in trigger ticks it for a role-only Admin, TPM or Program Manager row.
- Only a Super Admin gives or takes it away (§6's Admin power stays off until PR 3). A Super Admin always sees money and a Guest never does. Moving someone to Project user takes it away; moving them to Admin or Management gives it.
- Without it: Admin and Management read every project at Read limited; View all projects stays Read limited; the Portfolio, its Summary and both Excel downloads leave money out; the projects list and client pages show money only for the viewer's own PM projects; the closing report can't be downloaded.
- Deal values on Presales, the Portfolio's pipeline section and the client pages follow Sees money **or** Presales & clients, so the people who work deals keep seeing what they enter (decision 7).
- With it: any Read limited a membership or View all projects gives becomes Read full.

- Tests across the three: migration dry run on a restored copy of the production data, with counts before and after. Database tests for each level, tick and project role. A browser check for every level.

**PR 3: Settings → Roles.**
- Rename levels and project roles.
- Edit the project-role table, with "apply to memberships not changed by hand".
- Switch Admin powers.
- Every change goes to the Audit Log, and the User Guide and in-app help are updated.

A later cleanup PR removes the old `role` column once PR 2 has run in production for a release.

## 11. Decisions

| # | Decision | Status |
|---|---|---|
| 1 | Admins see money by default | **Decided:** yes |
| 2 | PMs still add presales deals and clients | **Decided:** yes, through the **Presales & clients** tick, given at the first PM assignment |
| 3 | Guests and clients only read | **Decided:** yes; Viewer never writes |
| 4 | Exactly which powers Admins have | **Partly decided:** from 2b, Admins assign people to projects and set project roles, manage Project user and Guest accounts and give the two ticks. The rest of §6 and the switches come with PR 3 |
| 5 | Tech Lead and money | **Decided:** effort and budget, not the contract and payments. A new Tech Lead reads the PM Plan (budget) and CR Log (rates) in full; Milestones stays Read limited. The contract value and payments, wherever they show (Dashboard money card, CR Log, closing report), need Read full on Milestones & Payments, which applies to everyone at once. Existing Tech Leads keep their PM Plan and CR Log access until changed on the Team tab |
| 6 | Do clients see milestone payment amounts? Today's Standard Client preset gives Milestones `READ_FULL`, which shows money | **Decided:** `READ_LIMITED` for new clients (dates, status, sign-off; no amounts, invoice status or payment notes). Existing client memberships are left as they are; widen or narrow them on the Team tab |
| 7 | Management without money also loses deal values on Presales | **Decided:** yes, unless they have **Presales & clients**: deal values follow Sees money or that tick. Counts, stages and dates stay |
| 8 | Roadmap P4.1 (client sign-off in the portal) | **Open:** needs a "can sign off" switch on Viewer if built, an exception to decision 3 |
| 9 | May a project's PM add people to their own project and set their roles? | **Open:** proposed no (Super Admin and Admin only, as today) |
| 10 | Who gets the PM pages (My Work, Lessons, People, QMS, retros, staffing, reminders)? | **Decided:** a Project user who is PM on at least one project that isn't deleted |
| 11 | What does **View all projects** show? | **Decided:** like Management without money: Read limited everywhere, Decision Log and Action Items hidden |

## 12. Not in this plan

- Custom portal levels beyond the five. Use ticks and project roles instead.
- Per-person exceptions beyond the three ticks and per-project Viewer areas.
- Single sign-on and account self-service.
- Changing who appears on staffing, or how staffing creates Member memberships.
