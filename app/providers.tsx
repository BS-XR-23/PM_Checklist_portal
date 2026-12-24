"use client";

import { SessionProvider } from "next-auth/react";
import { ActionErrorNotice } from "@/components/ui/action-errors";
import { ConfirmHost } from "@/components/ui/confirm-dialog";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      {children}
      <ActionErrorNotice />
      <ConfirmHost />
    </SessionProvider>
  );
}
