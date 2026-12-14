"use client";
// Last-resort boundary: it replaces the root layout, so it brings its own html, catalogue and stylesheet.
import { NextIntlClientProvider } from "next-intl";
import { ErrorState } from "@/components/ui";
import { LOCALE, messages } from "@/i18n/messages";
import "./globals.css";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang={LOCALE}>
      <body>
        <NextIntlClientProvider locale={LOCALE} messages={messages}>
          <main id="main" className="center-page">
            <ErrorState heading="h1" {...(error.digest ? { digest: error.digest } : {})} onRetry={reset} />
          </main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
