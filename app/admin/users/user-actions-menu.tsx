"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { createPortal } from "react-dom";
import type { PortalLevel } from "@prisma/client";
import { ACCESS_ROLE_LABELS, LEVEL_LABELS, TICK_LABELS } from "@/lib/constants";
import { ticksFor, type Tick, type Ticks } from "@/lib/user-rules";
import { setUserActive, updateUserLevel, getDeactivationImpact, getDeletionEligibility, deleteUser, getLevelChangeImpact, setUserTick } from "./user-actions";
import { errorText } from "@/lib/user-error";

const TICK_HINTS = {
  presalesAccess: "Add and work presales deals; add clients and keep their contacts and notes.",
  viewAllProjects: "Read every project, without money unless they also see money.",
  seesMoney: "Contract values, payments, rates and deal values on everything they can see.",
} as const;
const PANEL_WIDTH = 288; // matches w-72
const GAP = 4;
const EST_MAX_HEIGHT = 340; // rough upper bound across all panel states, for the open-upward decision

type DeactivationImpact = Awaited<ReturnType<typeof getDeactivationImpact>>;
type DeletionEligibility = Awaited<ReturnType<typeof getDeletionEligibility>>;
type Panel = "NONE" | "DEACTIVATE_IMPACT" | "DELETE_CHECK" | "LEVEL_CONFIRM";
type LevelImpact = Awaited<ReturnType<typeof getLevelChangeImpact>>;

function ImpactLines({ impact }: { impact: DeactivationImpact }) {
  const lines: string[] = [];
  if (impact.membershipCount > 0) {
    lines.push(`${impact.membershipCount} project membership${impact.membershipCount === 1 ? "" : "s"}`);
  }
  if (impact.personLinked) {
    if (impact.activeEngagementCount > 0) {
      lines.push(`${impact.activeEngagementCount} active staffing engagement${impact.activeEngagementCount === 1 ? "" : "s"}`);
    }
    if (impact.openOwnedItemCount > 0) {
      lines.push(`${impact.openOwnedItemCount} open item${impact.openOwnedItemCount === 1 ? "" : "s"} they own (checklist/risk/action)`);
    }
  }

  if (lines.length === 0) {
    return <p className="text-xs text-slate-400">Nothing else found — clean to deactivate.</p>;
  }
  return (
    <ul className="text-xs text-slate-600 space-y-0.5 list-disc pl-4">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
      {!impact.personLinked && <li className="text-slate-400">Not linked to a Person record, so no owned items were checked.</li>}
    </ul>
  );
}

function DeletionBlockedLines({ eligibility }: { eligibility: DeletionEligibility }) {
  const lines: string[] = [];
  if (eligibility.auditLogCount > 0) lines.push(`${eligibility.auditLogCount} audit log entr${eligibility.auditLogCount === 1 ? "y" : "ies"}`);
  if (eligibility.presalesProjectCount > 0) {
    lines.push(`${eligibility.presalesProjectCount} presales opportunit${eligibility.presalesProjectCount === 1 ? "y" : "ies"} created`);
  }
  return (
    <ul className="text-xs text-slate-600 space-y-0.5 list-disc pl-4">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

/**
 * `canManage`: a Super Admin (deactivate, reactivate, delete). `canChange`:
 * may set this account's level and ticks, to one of `levels` and `givableTicks`.
 */
export function UserActionsMenu({
  userId,
  email,
  level,
  ticks,
  levels,
  givableTicks,
  canChange,
  canManage,
  isActive,
  isSelf,
}: {
  userId: string;
  email: string;
  level: PortalLevel;
  ticks: Ticks;
  levels: PortalLevel[];
  givableTicks: Tick[];
  canChange: boolean;
  canManage: boolean;
  isActive: boolean;
  isSelf: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ left: number; openUp: boolean; anchorTop: number; anchorBottom: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [panel, setPanel] = useState<Panel>("NONE");
  const [levelPending, startLevelTransition] = useActionTransition();
  const [tickPending, startTickTransition] = useActionTransition();
  const [activePending, startActiveTransition] = useActionTransition();
  const [impactPending, startImpactTransition] = useActionTransition();
  const [impact, setImpact] = useState<DeactivationImpact | null>(null);
  const [eligibilityPending, startEligibilityTransition] = useActionTransition();
  const [eligibility, setEligibility] = useState<DeletionEligibility | null>(null);
  const [deletePending, startDeleteTransition] = useActionTransition();
  const [confirmEmail, setConfirmEmail] = useState("");
  const [nextLevel, setNextLevel] = useState<PortalLevel | null>(null);
  const [levelImpact, setLevelImpact] = useState<LevelImpact | null>(null);
  const [error, setError] = useState<string | null>(null);

  function closeMenu() {
    setOpen(false);
    setPanel("NONE");
    setImpact(null);
    setEligibility(null);
    setConfirmEmail("");
    setNextLevel(null);
    setLevelImpact(null);
    setError(null);
  }

  function openMenu() {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const openUp = rect.bottom + GAP + EST_MAX_HEIGHT > window.innerHeight && rect.top > window.innerHeight - rect.bottom;
    setCoords({ left: Math.max(8, rect.right - PANEL_WIDTH), openUp, anchorTop: rect.top, anchorBottom: rect.bottom });
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    const close = () => closeMenu();
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? closeMenu() : openMenu())}
        aria-label="Actions"
        className="rounded p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100"
      >
        •••
      </button>
      {open &&
        coords &&
        createPortal(
          <>
            <div className="fixed inset-0 z-40" onClick={closeMenu} />
            <div
              className="fixed z-50 w-72 rounded-md border border-slate-200 bg-white p-2 text-sm shadow-lg"
              style={{
                left: coords.left,
                ...(coords.openUp ? { bottom: window.innerHeight - coords.anchorTop + GAP } : { top: coords.anchorBottom + GAP }),
              }}
            >
          {panel === "LEVEL_CONFIRM" && nextLevel && levelImpact ? (
            <div className="space-y-2 px-1 py-1">
              <p className="text-xs font-medium text-slate-700">
                Change {email} from {LEVEL_LABELS[level]} to {LEVEL_LABELS[nextLevel]}?
              </p>
              {levelImpact.projects.length > 0 ? (
                <>
                  <p className="text-xs text-slate-600">Their project role changes too, and their areas restart locked down, on:</p>
                  <ul className="text-xs text-slate-600 space-y-0.5 list-disc pl-4">
                    {levelImpact.projects.map((p) => (
                      <li key={p.name}>
                        {p.name} ({ACCESS_ROLE_LABELS[p.from]} → {ACCESS_ROLE_LABELS[p.to]})
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-xs text-slate-400">No project roles change.</p>
              )}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={levelPending}
                  onClick={() =>
                    startLevelTransition(async () => {
                      setError(null);
                      try {
                        await updateUserLevel(userId, nextLevel);
                        closeMenu();
                      } catch (err) {
                        setError(errorText(err, "Failed to change the level."));
                      }
                    })
                  }
                  className="flex-1 rounded bg-brand-600 text-white text-xs font-medium px-2 py-1.5 hover:bg-brand-700 disabled:opacity-50"
                >
                  {levelPending ? "Changing…" : "Change level"}
                </button>
                <button type="button" onClick={() => setPanel("NONE")} className="rounded border border-slate-300 text-xs px-2 py-1.5 text-slate-600 hover:bg-slate-50">
                  Cancel
                </button>
              </div>
            </div>
          ) : panel === "DEACTIVATE_IMPACT" && impact ? (
            <div className="space-y-2 px-1 py-1">
              <p className="text-xs font-medium text-slate-700">Deactivating won&apos;t automatically remove:</p>
              <ImpactLines impact={impact} />
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={activePending}
                  onClick={() =>
                    startActiveTransition(async () => {
                      setError(null);
                      try {
                        await setUserActive(userId, false);
                        closeMenu();
                      } catch (err) {
                        setError(errorText(err, "Failed to update status."));
                      }
                    })
                  }
                  className="flex-1 rounded bg-risk-600 text-white text-xs font-medium px-2 py-1.5 hover:bg-risk-700 disabled:opacity-50"
                >
                  {activePending ? "Deactivating…" : "Confirm deactivate"}
                </button>
                <button type="button" onClick={() => setPanel("NONE")} className="rounded border border-slate-300 text-xs px-2 py-1.5 text-slate-600 hover:bg-slate-50">
                  Cancel
                </button>
              </div>
            </div>
          ) : panel === "DELETE_CHECK" && eligibility ? (
            <div className="space-y-2 px-1 py-1">
              {eligibility.eligible ? (
                <>
                  <p className="text-xs font-medium text-risk-700">
                    This permanently deletes {email}. This can&apos;t be undone — unlike Deactivate, there&apos;s nothing left to restore.
                  </p>
                  <label className="block text-xs text-slate-500">
                    Type <span className="font-mono font-medium text-slate-700">{email}</span> to confirm
                  </label>
                  <input
                    type="text"
                    value={confirmEmail}
                    onChange={(e) => setConfirmEmail(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1 text-sm"
                    autoFocus
                  />
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      disabled={deletePending || confirmEmail.trim().toLowerCase() !== email.toLowerCase()}
                      onClick={() =>
                        startDeleteTransition(async () => {
                          setError(null);
                          try {
                            await deleteUser(userId);
                            closeMenu();
                          } catch (err) {
                            setError(errorText(err, "Failed to delete user."));
                          }
                        })
                      }
                      className="flex-1 rounded bg-risk-600 text-white text-xs font-medium px-2 py-1.5 hover:bg-risk-700 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {deletePending ? "Deleting…" : "Permanently delete"}
                    </button>
                    <button type="button" onClick={() => setPanel("NONE")} className="rounded border border-slate-300 text-xs px-2 py-1.5 text-slate-600 hover:bg-slate-50">
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-xs font-medium text-slate-700">Can&apos;t permanently delete — this account has activity history:</p>
                  <DeletionBlockedLines eligibility={eligibility} />
                  <p className="text-xs text-slate-400">Deactivate it instead — that blocks login without losing the history above.</p>
                  <button type="button" onClick={() => setPanel("NONE")} className="w-full rounded border border-slate-300 text-xs px-2 py-1.5 text-slate-600 hover:bg-slate-50">
                    Close
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              <Link
                href={`/admin/users/${userId}/access`}
                onClick={() => setOpen(false)}
                className="block rounded px-2.5 py-1.5 text-slate-700 hover:bg-slate-50"
              >
                View access
              </Link>
              {canChange && (
                <>
                  <label className="block px-1 pb-1 pt-1.5 text-xs font-medium text-slate-500 border-t border-slate-100 mt-1">Level</label>
                  <select
                    value={level}
                    disabled={levelPending}
                    aria-label="Level"
                    onChange={(e) => {
                      const picked = e.target.value as PortalLevel;
                      startLevelTransition(async () => {
                        setError(null);
                        try {
                          setLevelImpact(await getLevelChangeImpact(userId, picked));
                          setNextLevel(picked);
                          setPanel("LEVEL_CONFIRM");
                        } catch (err) {
                          setError(errorText(err, "Failed to check the level change."));
                        }
                      });
                    }}
                    className="mb-2 w-full rounded border border-slate-300 px-2 py-1 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {levels.map((l) => (
                      <option key={l} value={l}>
                        {LEVEL_LABELS[l]}
                      </option>
                    ))}
                  </select>
                  {ticksFor(level).filter((t) => givableTicks.includes(t)).map((t) => (
                    <label key={t} className="flex items-start gap-2 px-1 pb-2 text-xs text-slate-700" title={TICK_HINTS[t]}>
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={ticks[t]}
                        disabled={tickPending}
                        onChange={(e) => {
                          const on = e.target.checked;
                          startTickTransition(async () => {
                            setError(null);
                            try {
                              await setUserTick(userId, t, on);
                            } catch (err) {
                              setError(errorText(err, "Failed to change the tick."));
                            }
                          });
                        }}
                      />
                      <span>
                        {TICK_LABELS[t]}
                        <span className="block text-[11px] text-slate-400">{TICK_HINTS[t]}</span>
                      </span>
                    </label>
                  ))}
                </>
              )}
              {canManage && (
              <div className="border-t border-slate-100 pt-1">
                <button
                  type="button"
                  disabled={isSelf || impactPending || activePending}
                  title={isSelf ? "You can't deactivate your own account" : undefined}
                  onClick={() => {
                    if (isActive) {
                      startImpactTransition(async () => {
                        setError(null);
                        try {
                          const result = await getDeactivationImpact(userId);
                          setImpact(result);
                          setPanel("DEACTIVATE_IMPACT");
                        } catch (err) {
                          setError(errorText(err, "Failed to check account."));
                        }
                      });
                      return;
                    }
                    startActiveTransition(async () => {
                      setError(null);
                      try {
                        await setUserActive(userId, true);
                        closeMenu();
                      } catch (err) {
                        setError(errorText(err, "Failed to update status."));
                      }
                    });
                  }}
                  className="w-full text-left rounded px-2.5 py-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {impactPending ? "Checking…" : activePending ? "Updating…" : isActive ? "Deactivate account" : "Reactivate account"}
                </button>
                <button
                  type="button"
                  disabled={isSelf || eligibilityPending}
                  title={isSelf ? "You can't delete your own account" : undefined}
                  onClick={() =>
                    startEligibilityTransition(async () => {
                      setError(null);
                      try {
                        const result = await getDeletionEligibility(userId);
                        setEligibility(result);
                        setPanel("DELETE_CHECK");
                      } catch (err) {
                        setError(errorText(err, "Failed to check account."));
                      }
                    })
                  }
                  className="w-full text-left rounded px-2.5 py-1.5 text-risk-700 hover:bg-risk-50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {eligibilityPending ? "Checking…" : "Delete account"}
                </button>
              </div>
              )}
            </>
          )}
              {error && <p className="px-2.5 py-1 text-xs text-risk-600">{error}</p>}
            </div>
          </>,
          document.body
        )}
    </>
  );
}
