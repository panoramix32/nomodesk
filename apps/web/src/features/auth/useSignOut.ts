"use client";
// Signing out: end the session on the API, forget every cached answer, and load the sign-in page as a new document that
// replaces the current history entry. A full load (not a client navigation) drops the in-memory state of the old page,
// so neither the Back button nor a stale cache can show matter data after signing out.
import { isApiError } from "@nomodesk/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { api } from "@/lib/api";

export const SIGN_IN_PATH = "/signin";

/** Navigates the whole document; a seam for tests (jsdom cannot navigate). */
export const browser = {
  replace(url: string): void {
    window.location.replace(url);
  },
};

export function useSignOut(): { signOut: () => Promise<void>; pending: boolean } {
  const queryClient = useQueryClient();
  const toast = useToast();
  const t = useTranslations("common");
  const [pending, setPending] = useState(false);

  const signOut = useCallback(async () => {
    setPending(true);
    try {
      await api.signOut();
    } catch (error) {
      // Without a session there is nothing to end: carry on to the sign-in page.
      if (!(isApiError(error) && error.status === 401)) {
        setPending(false);
        toast.show(t("accountMenu.signOutFailed"));
        return;
      }
    }
    queryClient.clear();
    browser.replace(SIGN_IN_PATH);
  }, [queryClient, toast, t]);

  return { signOut, pending };
}
