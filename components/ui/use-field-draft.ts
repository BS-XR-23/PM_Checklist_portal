import { useState } from "react";

/**
 * What an edit box shows: the saved value until someone changes it. When the
 * saved value changes underneath (an import, a bulk edit, the live sync) the
 * box follows it, unless it holds an unsaved edit. A box left on the old value
 * would look as if nothing was imported, and leaving it would save that old
 * value back.
 */
export function useFieldDraft<T extends string | number | null>(value: T): [T, (next: T) => void] {
  const [draft, setDraft] = useState(value);
  const [saved, setSaved] = useState(value);
  if (value !== saved) {
    setSaved(value);
    if (draft === saved) setDraft(value);
  }
  return [draft, setDraft];
}
