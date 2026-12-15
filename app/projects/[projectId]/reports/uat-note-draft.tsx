"use client";

import { AiNoteDraft } from "@/components/ai/ai-note-draft";
import { cleanUatNote, looksLikeUatNote, uatNoteMessages, uatNoteNeeded } from "@/lib/uat-note-ai";
import { uatNoteFactsAction } from "./report-actions";

/**
 * "Draft with AI" for the UAT report's note on blockers and risks
 * (experimental, plan section 8, item 4). The model sees counts, open
 * defects and blocked or failed cases; lib/uat-note-ai.ts drops any
 * sentence with a number that isn't in them, money, or a sign-off date.
 */
export function UatNoteDraft({
  projectId,
  releaseId,
  note,
  onNote,
  disabled,
}: {
  projectId: string;
  releaseId: string | null;
  note: string;
  onNote: (text: string) => void;
  disabled?: boolean;
}) {
  return (
    <AiNoteDraft
      note={note}
      onNote={onNote}
      disabled={disabled}
      prepare={async () => {
        const facts = await uatNoteFactsAction(projectId, releaseId);
        if (!uatNoteNeeded(facts)) return { skip: "Nothing is open, failed, blocked or still to run, so there are no blockers or risks to write about." };
        return { messages: uatNoteMessages(facts), clean: (t) => cleanUatNote(t, facts), looksOk: (t) => looksLikeUatNote(t, facts), maxTokens: 300 };
      }}
    />
  );
}
