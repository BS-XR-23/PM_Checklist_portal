/** One section of Settings: its title, what it's for, and its content. */
export function SettingsSection({
  title,
  description,
  actions,
  narrow = false,
  children,
}: {
  title: string;
  description: React.ReactNode;
  actions?: React.ReactNode;
  /** Forms read better in a narrow column; tables use the full width. */
  narrow?: boolean;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <div className="mt-0.5 space-y-1 text-sm text-slate-500">{description}</div>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      <div className={narrow ? "max-w-3xl space-y-6" : "space-y-6"}>{children}</div>
    </main>
  );
}
