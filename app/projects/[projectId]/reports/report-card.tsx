// No hooks: renders on the server (page.tsx) and inside client panels (closing-panel.tsx).

/**
 * One kind of report: what it is, the form to make one (for those who can),
 * then the ones made so far. Shared by every tab so they read the same.
 */
export function ReportCard({ title, note, form, history }: { title: string; note: string; form: React.ReactNode; history: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <header className="border-b border-slate-100 px-5 py-4">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{note}</p>
      </header>
      {form ? <div className="border-b border-slate-100 px-5 py-5">{form}</div> : null}
      <div>
        <p className="px-5 pt-4 text-xs font-semibold uppercase tracking-wide text-slate-400">Made so far</p>
        {history ?? <p className="px-5 pb-5 pt-2 text-sm text-slate-500">None yet.</p>}
      </div>
    </section>
  );
}

