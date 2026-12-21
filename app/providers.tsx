"use client";

import { SessionProvider } from "next-auth/react";
import { ActionErrorNotice } from "@/components/ui/action-errors";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      {children}
      <ActionErrorNotice />
    </SessionProvider>
  );
}
