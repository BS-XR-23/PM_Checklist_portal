import type { Role } from "@prisma/client";
import { can } from "@/lib/access-core";

/**
 * The sections of the one Settings page (app/settings). Everyone has their own
 * preferences; the rest is the Super Admin's, and each of those pages also
 * checks the role itself. People, Portal accounts and Clients stay in the
 * sidebar (used daily, by more roles), and a project's own connections stay on
 * its Setup tab.
 */
export const SETTINGS_SECTIONS: { href: string; label: string; superAdminOnly: boolean }[] = [
  { href: "/settings", label: "My preferences", superAdminOnly: false },
  { href: "/settings/general", label: "General", superAdminOnly: true },
  { href: "/settings/project-roles", label: "Project roles", superAdminOnly: true },
  { href: "/settings/checklist-template", label: "Checklist Template", superAdminOnly: true },
  { href: "/settings/integrations", label: "Integrations", superAdminOnly: true },
  { href: "/settings/jobs", label: "Jobs & Email", superAdminOnly: true },
  { href: "/settings/audit-log", label: "Audit Log", superAdminOnly: true },
];

export const settingsSectionsFor = (role: Role) => SETTINGS_SECTIONS.filter((s) => !s.superAdminOnly || can(role, "settings.manage"));
