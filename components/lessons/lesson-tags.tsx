import { LESSON_TAG_LABELS, isLessonTag } from "@/lib/lessons-core";

/** A lesson's tags as pills. No hooks: used on the server and in client lists. */
export function LessonTags({ tags }: { tags: string[] }) {
  const known = tags.filter(isLessonTag);
  if (known.length === 0) return <span className="rounded-full bg-warn-50 px-2 py-0.5 text-[11px] font-semibold text-warn-800">No tag yet</span>;
  return (
    <>
      {known.map((t) => (
        <span key={t} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
          {LESSON_TAG_LABELS[t]}
        </span>
      ))}
    </>
  );
}
