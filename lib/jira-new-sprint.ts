// A missing sprint the person fills in during a Jira file import. In its own file
// so the import screen can use the check without loading the spreadsheet library.

export type NewSprint = { name: string; startDate: string; endDate: string };

/** What's wrong with the dates entered (yyyy-mm-dd), or null. The screen and the server both use this. */
export function newSprintProblem(s: NewSprint): string | null {
  const real = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
  if (!real(s.startDate) || !real(s.endDate)) return `"${s.name}" needs a start and end date.`;
  if (s.endDate < s.startDate) return `"${s.name}" ends before it starts.`;
  return null;
}
