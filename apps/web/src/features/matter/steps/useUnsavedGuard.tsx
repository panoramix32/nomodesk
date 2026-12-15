"use client";
// Leaving a page that holds unsaved step changes asks first. Two ways out are covered: closing, reloading or typing
// another address (the browser's own prompt through `beforeunload`) and following any link of the app (the click is held
// back and a dialog asks). The browser's Back button inside the app cannot be held back by an app-router page; that is
// the one way out that does not ask.
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Dialog } from "@/components/ui";

function internalTarget(event: MouseEvent): string | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return null;
  }
  const origin = event.target instanceof Element ? event.target : null;
  const anchor = origin?.closest("a[href]") as HTMLAnchorElement | null;
  if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return null;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  // A link to the same page (an in-page anchor) leaves nothing behind.
  if (url.pathname === window.location.pathname && url.search === window.location.search) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** While `dirty`, asks before the user leaves. Render the returned element anywhere in the editor. */
export function useUnsavedGuard(dirty: boolean): ReactNode {
  const router = useRouter();
  const t = useTranslations("steps.editor.unsaved");
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) return undefined;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const onClick = (event: MouseEvent) => {
      const next = internalTarget(event);
      if (next === null) return;
      event.preventDefault();
      event.stopPropagation();
      setTarget(next);
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  return (
    <Dialog
      open={target !== null}
      onClose={() => setTarget(null)}
      title={t("title")}
      footer={
        <>
          <Button onClick={() => setTarget(null)}>{t("stay")}</Button>
          <Button
            variant="primary"
            onClick={() => {
              const next = target;
              setTarget(null);
              if (next) router.push(next);
            }}
          >
            {t("leave")}
          </Button>
        </>
      }
    >
      <p>{t("body")}</p>
    </Dialog>
  );
}
