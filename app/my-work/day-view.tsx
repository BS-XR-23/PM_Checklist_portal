"use client";

import { useState } from "react";
import Link from "next/link";
import { WORK_SOURCE_STYLE } from "@/lib/colors";
import { formatDate } from "@/lib/format";
import { daysAway, groupByWho, whenText, type DayItem, type MyDay } from "@/lib/my-day-core";
import { ReminderQuickActions } from "./quick-actions";

const FIRST = 8;

/** The day page: what's yours on the left, what's waiting on the right (roadmap P5.2). */
export function DayView({ day, canEdit }: { day: MyDay; canEdit: boolean }) {
  const today = new Date();
  const late = day.today.filter((i) => i.date && daysAway(i.date, today) < 0).length;
  const groups = groupByWho(day.onOthers, today);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <div className="space-y-4">
        <Section title="Today" count={day.today.length} hint={late ? `${late} overdue` : "due today or overdue"} hintLate={late > 0} empty="Nothing due today.">
          <Rows items={day.today} canEdit={canEdit} />
        </Section>
        <Section title="This week" count={day.week.length} hint="due in the next 7 days" empty="Nothing else due in the next 7 days.">
          <Rows items={day.week} canEdit={canEdit} />
        </Section>
      </div>
      <div className="space-y-4">
        <Section title="Waiting on me" count={day.onMe.length} hint="approvals, escalations and next steps" empty="Nobody is waiting for you.">
          <Rows items={day.onMe} canEdit={canEdit} />
        </Section>
        <Section title="Waiting on others" count={day.onOthers.length} hint="sign-offs, dependencies and other people's items" empty="You aren't waiting for anyone.">
          <div className="divide-y divide-slate-100">
            {groups.map((g) => (
              <div key={g.who}>
                <h3 className="flex flex-wrap items-baseline gap-x-2 bg-slate-50 px-4 py-1.5 text-xs font-semibold text-slate-700">
                  {g.who}
                  <span className="font-normal text-slate-500">
                    {g.items.length} item{g.items.length === 1 ? "" : "s"}
                    {g.late > 0 && <span className="text-rose-700">, {g.late} overdue</span>}
                  </span>
                </h3>
                <Rows items={g.items} canEdit={canEdit} first={3} />
              </div>
            ))}
          </div>
        </Section>
      </div>
    </div>
  );
}

function Section({ title, count, hint, hintLate, empty, children }: { title: string; count: number; hint: string; hintLate?: boolean; empty: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-baseline gap-x-2 border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        <span className="text-sm font-semibold tabular-nums text-slate-500">{count}</span>
        <span className={hintLate ? "ml-auto text-xs font-medium text-rose-700" : "ml-auto text-xs text-slate-500"}>{hint}</span>
      </header>
      {count === 0 ? <p className="px-4 py-4 text-sm text-slate-500">{empty}</p> : children}
    </section>
  );
}

function Rows({ items, canEdit, first = FIRST }: { items: DayItem[]; canEdit: boolean; first?: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, first);
  return (
    <>
      <ul className="divide-y divide-slate-100">
        {shown.map((i) => (
          <Row key={`${i.source}|${i.entityId}`} item={i} canEdit={canEdit} />
        ))}
      </ul>
      {items.length > first && (
        <button type="button" onClick={() => setAll(!all)} className="w-full border-t border-slate-100 px-4 py-2 text-left text-xs font-medium text-blue-700 hover:bg-slate-50">
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </>
  );
}

function Row({ item, canEdit }: { item: DayItem; canEdit: boolean }) {
  const today = new Date();
  const style = WORK_SOURCE_STYLE[item.source];
  const late = item.dateKind === "DUE" && !!item.date && daysAway(item.date, today) < 0;
  return (
    <li className="px-4 py-2.5">
      <Link href={item.href} prefetch={false} className="line-clamp-2 break-words text-sm text-slate-800 hover:text-blue-700 hover:underline" title={item.itemText}>
        {item.itemText}
      </Link>
      <p className="mt-0.5 line-clamp-2 break-words text-xs text-slate-500">
        {item.contextLabel}
        {item.detail && ` · ${item.detail}`}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: style.bg, color: style.text }}>
          {style.label}
        </span>
        <span className={late ? "text-xs font-medium text-rose-700" : "text-xs text-slate-500"} title={formatDate(item.date)}>
          {whenText(item, today)}
        </span>
        <div className="ml-auto">
          <ReminderQuickActions source={item.source} entityId={item.entityId} itemText={item.itemText} canEdit={canEdit} />
        </div>
      </div>
    </li>
  );
}
