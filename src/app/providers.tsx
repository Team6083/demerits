"use client";

import { AppCommitProvider, Toaster, UiProvider } from "@team6083/ui";

import EmotionRegistry from "./emotion-registry";

export function Providers({ locale, nonce, children }: { locale: string; nonce?: string; children: React.ReactNode }) {
  return (
    <EmotionRegistry>
      <UiProvider locale={locale} nonce={nonce}>
        {/* Server actions don't expose response headers, so poll an endpoint that sends X-App-Commit. */}
        <AppCommitProvider buildCommit={process.env.NEXT_PUBLIC_COMMIT_SHA} pollUrl="/api/healthz">
          {children}
          <Toaster />
        </AppCommitProvider>
      </UiProvider>
    </EmotionRegistry>
  );
}
