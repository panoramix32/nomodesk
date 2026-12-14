// Test helper: renders a component inside the providers the app has (Greek catalogue, TanStack Query, toasts). A new
// QueryClient per call keeps tests independent; retries are off so a failing request fails at once.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions, type RenderResult } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement, ReactNode } from "react";
import { ToastProvider } from "@/components/shell/Toast";
import { LOCALE, messages } from "@/i18n/messages";

export function makeTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
}

export function TestProviders({ children, client }: { children: ReactNode; client?: QueryClient }) {
  const queryClient = client ?? makeTestQueryClient();
  return (
    <NextIntlClientProvider locale={LOCALE} messages={messages} timeZone="Europe/Athens">
      <QueryClientProvider client={queryClient}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>
  );
}

export function renderWithProviders(
  ui: ReactElement,
  options: Omit<RenderOptions, "wrapper"> & { client?: QueryClient } = {},
): RenderResult {
  const { client, ...rest } = options;
  return render(ui, {
    wrapper: ({ children }) => <TestProviders {...(client ? { client } : {})}>{children}</TestProviders>,
    ...rest,
  });
}
