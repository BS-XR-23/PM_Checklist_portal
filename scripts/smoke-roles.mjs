#!/usr/bin/env node
// Role smoke crawler (FIX_PLAN Phase 0): opens every route as one active user
// of each role and fails on any server error (HTTP 5xx). 404s and redirects
// are expected — that's how the portal denies access.
//
// Read-only: it only issues GET requests and reads one user id per role. Run
// it against staging, never production:
//
//   set -a; . ./.env.staging; set +a
//   BASE_URL=http://localhost:3001 npm run smoke
//
// Needs DATABASE_URL and NEXTAUTH_SECRET for the target environment (it mints
// a session cookie per role, the same way next-auth does).
import { PrismaClient } from "@prisma/client";
import { encode } from "next-auth/jwt";

const BASE_URL = (process.env.BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
const SECRET = process.env.NEXTAUTH_SECRET;
if (!SECRET) {
  console.error("NEXTAUTH_SECRET is required.");
  process.exit(2);
}

const ROLES = ["ADMIN", "TPM", "PROGRAM_MANAGER", "PM", "CLIENT", "LIMITED"];
const GLOBAL_ROUTES = [
  "/projects",
  "/presales",
  "/portfolio",
  "/portfolio/timeline",
  "/portfolio/summary",
  "/clients",
  "/presales/dashboard",
  "/my-work",
  "/alerts",
  "/settings",
  "/settings/general",
  "/settings/project-roles",
  "/settings/checklist-template",
  "/settings/integrations",
  "/settings/jobs",
  "/settings/audit-log",
  "/my-engagement",
  "/admin/users",
  "/admin/people",
];
const PROJECT_ROUTES = [
  "dashboard",
  "checklist/pm",
  "checklist/delivery-qa",
  "checklist/devops",
  "checklist/creative-xr",
  "checklist/qms",
  "milestones",
  "risks",
  "change-requests",
  "dependencies",
  "delivery",
  "delivery/tasks",
  "delivery/sprints",
  "checklist/dev",
  "delivery/code-reviews",
  "delivery/releases",
  "delivery/uat",
  "pm-plan",
  "decisions",
  "team",
  "resourcing",
  "activity",
  "setup",
];

const prisma = new PrismaClient();
const cookieName = BASE_URL.startsWith("https") ? "__Secure-next-auth.session-token" : "next-auth.session-token";

async function main() {
  const project = await prisma.project.findFirst({ where: { status: "ACTIVE", deletedAt: null }, select: { id: true, name: true } });
  const routes = [...GLOBAL_ROUTES, ...(project ? PROJECT_ROUTES.map((r) => `/projects/${project.id}/${r}`) : [])];
  console.log(`Crawling ${routes.length} routes on ${BASE_URL}${project ? ` (project "${project.name}")` : " (no active project found)"}`);

  const failures = [];
  for (const role of ROLES) {
    const user = await prisma.user.findFirst({ where: { role, isActive: true }, select: { id: true, email: true, name: true, role: true } });
    if (!user) {
      console.log(`- ${role}: no active user, skipped`);
      continue;
    }
    const token = await encode({ token: { sub: user.id, id: user.id, email: user.email, name: user.name, role: user.role }, secret: SECRET, maxAge: 3600 });
    let ok = 0;
    for (const route of routes) {
      const res = await fetch(`${BASE_URL}${route}`, { redirect: "manual", headers: { cookie: `${cookieName}=${token}` } });
      if (res.status >= 500) failures.push(`${role} ${route} -> HTTP ${res.status}`);
      else ok++;
    }
    console.log(`- ${role}: ${ok}/${routes.length} without server errors`);
  }

  if (failures.length) {
    console.error(`\n${failures.length} server error(s):\n${failures.join("\n")}`);
    process.exitCode = 1;
  } else {
    console.log("\nNo server errors.");
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
