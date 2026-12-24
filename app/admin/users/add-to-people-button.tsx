"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { addUserToPeople } from "./user-actions";
import { errorText } from "@/lib/user-error";

/** Portal accounts row: adds the account's owner to People (or links their existing record with the same email). */
export function AddToPeopleButton({ userId }: { userId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            try {
              await addUserToPeople(userId);
            } catch (err) {
              setError(errorText(err, "Couldn't add them to People."));
            }
          })
        }
        title="Adds them to People so they can hold a project role and own items. Links their existing People record if one has the same email."
        className="block text-left text-[11px] font-medium text-brand-600 hover:underline disabled:opacity-50"
      >
        {pending ? "Adding…" : "Add to People"}
      </button>
      {error && <p className="text-[11px] text-risk-600 max-w-[12rem]">{error}</p>}
    </>
  );
}
