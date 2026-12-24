"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import clsx from "clsx";
import { LESSON_TAGS, LESSON_TAG_LABELS, MAX_LESSON_LENGTH, type LessonInput } from "@/lib/lessons-core";
import { LessonTags } from "@/components/lessons/lesson-tags";
import { addLesson, deleteLesson, updateLesson } from "./lesson-actions";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

type Lesson = LessonInput & { id: string; createdBy: string };

const EMPTY: LessonInput = { text: "", tags: [], internal: false };

/** The project's lessons learned: one each, tagged, for the closing report and the lessons library (/lessons). */
export function LessonsCard({ projectId, canWrite, lessons }: { projectId: string; canWrite: boolean; lessons: Lesson[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <header className="border-b border-slate-100 px-5 py-4">
        <h2 className="text-sm font-semibold text-slate-900">Lessons learned</h2>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
          What to repeat and what to change, one lesson at a time. They go into the closing report and the{" "}
          <a href="/lessons" className="font-medium text-brand-700 hover:underline">
            lessons library
          </a>
          , where every PM can read them.
        </p>
      </header>
      {lessons.length > 0 ? (
        <ul className="divide-y divide-slate-100">
          {lessons.map((l) => (
            <li key={l.id} className="px-5 py-3">
              {editing === l.id ? (
                <LessonForm
                  initial={l}
                  submit="Save"
                  onSave={async (input) => {
                    await updateLesson(projectId, l.id, input);
                    setEditing(null);
                  }}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{l.text}</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <LessonTags tags={l.tags} />
                      {l.internal && <span className="text-[11px] text-slate-500">Not in the closing report</span>}
                    </div>
                  </div>
                  {canWrite && (
                    <div className="flex shrink-0 gap-3 text-xs font-medium">
                      <button type="button" onClick={() => setEditing(l.id)} className="text-brand-600 hover:text-brand-700">
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          void confirmAction("Delete this lesson? It also leaves the lessons library.").then(
                            (ok) =>
                              ok &&
                              startTransition(async () => {
                                setError(null);
                                try {
                                  await deleteLesson(projectId, l.id);
                                } catch (e) {
                                  setError(errorText(e));
                                }
                              })
                          )
                        }
                        className="text-slate-400 hover:text-risk-600 disabled:opacity-50"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        !canWrite && <p className="px-5 py-4 text-sm text-slate-500">None yet.</p>
      )}
      {error && <p className="px-5 pb-3 text-sm text-risk-600">{error}</p>}
      {canWrite && (
        <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-4">
          <LessonForm initial={EMPTY} submit="Add lesson" onSave={(input) => addLesson(projectId, input)} />
        </div>
      )}
    </section>
  );
}

function LessonForm({ initial, submit, onSave, onCancel }: { initial: LessonInput; submit: string; onSave: (input: LessonInput) => Promise<void>; onCancel?: () => void }) {
  const [text, setText] = useState(initial.text);
  const [tags, setTags] = useState<string[]>(initial.tags);
  const [internal, setInternal] = useState(initial.internal);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  return (
    <form
      className="space-y-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          try {
            await onSave({ text, tags, internal });
            if (!onCancel) {
              setText("");
              setTags([]);
              setInternal(false);
            }
          } catch (err) {
            setError(errorText(err));
          }
        });
      }}
    >
      <textarea
        aria-label="Lesson"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={Math.max(MAX_LESSON_LENGTH, initial.text.length)}
        placeholder="e.g. Store review took three weeks, not one. Submit the first build a month before go-live."
        className="min-h-[70px] w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400"
      />
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Tags">
        {LESSON_TAGS.map((t) => {
          const on = tags.includes(t);
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              onClick={() => setTags(on ? tags.filter((x) => x !== t) : [...tags, t])}
              className={clsx("rounded-full border px-3 py-1 text-xs font-medium", on ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white text-slate-600 hover:border-slate-400")}
            >
              {LESSON_TAG_LABELS[t]}
            </button>
          );
        })}
      </div>
      <label className="flex items-start gap-2 text-xs text-slate-600">
        <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} className="mt-0.5" />
        Internal only: leave it out of the closing report, which goes to the client
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending || !text.trim() || tags.length === 0} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">
          {pending ? "Saving…" : submit}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="text-sm text-slate-500 hover:text-slate-800">
            Cancel
          </button>
        )}
        {text.trim() && tags.length === 0 && <span className="text-xs text-slate-500">Pick at least one tag.</span>}
      </div>
      {error && <p className="text-sm text-risk-600">{error}</p>}
    </form>
  );
}
