"use client";

import { AiNoteDraft } from "@/components/ai/ai-note-draft";
import { cleanSprintNote, looksLikeNote, noteKind, sprintNoteMessages } from "@/lib/sprint-note-ai";
import { sprintNoteFactsAction } from "./report-actions";

/**
 * "Draft with AI" for the sprint report's PM note (experimental, plan
 * section 8). The note is a review, a plan, or (nothing done yet) only
 * what's next, and is cleaned for that kind (lib/sprint-note-ai.ts).
 */
export function SprintNoteDraft({
  projectId,
  sprintId,
  note,
  onNote,
  disabled,
}: {
  projectId: string;
  sprintId: string;
  note: string;
  onNote: (text: string) => void;
  disabled?: boolean;
}) {
  return (
    <AiNoteDraft
      note={note}
      onNote={onNote}
      disabled={disabled || !sprintId}
      prepare={async () => {
        const facts = await sprintNoteFactsAction(projectId, sprintId);
        const kind = noteKind(facts);
        return { messages: sprintNoteMessages(facts), clean: (t) => cleanSprintNote(t, kind), looksOk: looksLikeNote, maxTokens: 450 };
      }}
    />
  );
}
