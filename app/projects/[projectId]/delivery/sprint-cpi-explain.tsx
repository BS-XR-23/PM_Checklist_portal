"use client";

import { useState } from "react";
import { AiNoteDraft } from "@/components/ai/ai-note-draft";
import { cleanSprintCpiNote, looksLikeCpiNote, sprintCpiExplainable, sprintCpiMessages, toSprintCpiFacts, type SprintCpiInput } from "@/lib/sprint-cpi-ai";

/**
 * "Explain these numbers (AI)" under a sprint's PV/EV/AV/SPI/Effort Index
 * (experimental, plan section 8, item 6). Internal: the explanation is
 * shown to the PM here and never saved or sent. The facts are worked out
 * in lib/sprint-cpi-ai.ts from what this view already shows; competency
 * multipliers and people stay out of them.
 */
export function SprintCpiExplain({ input }: { input: SprintCpiInput }) {
  const [text, setText] = useState("");
  return (
    <div className="mb-7 -mt-4">
      <AiNoteDraft
        note={text}
        onNote={setText}
        label={text ? "Explain again" : "Explain these numbers (AI, experimental)"}
        replaceQuestion={null}
        doneText="AI explanation: internal, not saved. Check it against the figures above."
        prepare={async () => {
          const facts = toSprintCpiFacts(input);
          if (!sprintCpiExplainable(facts)) return { skip: "Nothing to explain yet: no planned work or hours in this sprint." };
          return { messages: sprintCpiMessages(facts), clean: (t) => cleanSprintCpiNote(t, facts), looksOk: looksLikeCpiNote, maxTokens: 350 };
        }}
      />
      {text && <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm leading-relaxed text-slate-700">{text}</p>}
    </div>
  );
}
