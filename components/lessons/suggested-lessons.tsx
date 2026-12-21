import Link from "next/link";
import type { SuggestedLesson } from "@/lib/lessons";
import { LessonTags } from "./lesson-tags";

/** On a new project's Dashboard: lessons from projects like it. Folds to one line once its first-week steps are done or hidden. */
export function SuggestedLessons({ suggested, open }: { suggested: { lessons: SuggestedLesson[]; projectType: string | null } | null; open: boolean }) {
  if (!suggested) return null;
  const { lessons, projectType } = suggested;
  return (
    <details open={open} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <summary className="cursor-pointer text-sm font-semibold text-slate-900">
        {lessons.length === 1 ? "A lesson" : `${lessons.length} lessons`} from similar projects
      </summary>
      <ul className="mt-3 space-y-3">
        {lessons.map((l) => (
          <li key={l.id} className="space-y-1">
            <p className="line-clamp-3 whitespace-pre-wrap break-words text-sm text-slate-800">{l.text}</p>
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <LessonTags tags={l.tags} />
              <span>
                {l.projectName} · {l.why}
              </span>
            </p>
          </li>
        ))}
      </ul>
      <Link href={`/lessons${projectType ? `?type=${projectType}` : ""}`} prefetch={false} className="mt-3 inline-block text-xs font-medium text-blue-700 hover:underline">
        Open the lessons library
      </Link>
    </details>
  );
}
