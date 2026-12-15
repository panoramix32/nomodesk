"use client";
// Last-resort boundary: it replaces the root layout, so it brings its own html, catalogue and stylesheet. It carries only
// the "errors" namespace (all ErrorState renders); importing the whole catalogue here would put every namespace of every
// screen into a first-load chunk.
import { NextIntlClientProvider } from "next-intl";
import { ErrorState } from "@/components/ui";
import errors from "../../messages/el/errors.json";
import "./globals.css";

const LOCALE = "el";
const errorMessages = { errors };

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang={LOCALE}>
      <body>
        <NextIntlClientProvider locale={LOCALE} messages={errorMessages}>
          <main id="main" className="center-page">
            <ErrorState heading="h1" {...(error.digest ? { digest: error.digest } : {})} onRetry={reset} />
          </main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
