"use client";
// The lookup palette (S-WEB-5): a modal dialog over an inert page, with a combobox (the focus stays in the input, the
// active row is named by aria-activedescendant) over a listbox of clients, matters and the two "new" rows.
//
// Requests (every call is an audit row): nothing while the palette is closed; "recent" once when it opens; a search
// 250 ms after the last key; one request per distinct string, so a string asked before stays in the cache until the
// palette closes; a request nobody waits for any more is aborted (a new string, or closing). Only the answer for the text
// typed now is listed, and Enter acts on that one: while the answer is on its way, Enter waits for it.
// All palette state is local to this component, so a key press never re-renders the shell.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { FolderIcon, UserIcon } from "@/components/shell/entry/icons";
import { Button, Kbd } from "@/components/ui";
import { DueText } from "@/features/register/DueText";
import { buildItems, hasNoResult, stepIndex, type PaletteItem, type PaletteSection } from "./items";
import { LOOKUP_DEBOUNCE_MS, LOOKUP_QUERY_ROOT, fetchLookup, lookupQueryKey } from "./queries";
import { LOOKUP_MAX_LENGTH, cleanLookupText, lookupParam } from "./text";
import "./lookup.css";

export interface LookupPaletteProps {
  open: boolean;
  /** The control to give the focus back to on close (the header button, or what had the focus when a key opened it). */
  returnTo: HTMLElement | null;
  onClose: () => void;
}

/** Mounted once in the header. While closed it renders nothing and holds no query, so it makes no request. */
export function LookupPalette({ open, returnTo, onClose }: LookupPaletteProps) {
  return open ? <PaletteLayer returnTo={returnTo} onClose={onClose} /> : null;
}

const FOCUSABLE = "input, button:not([disabled])";

function PaletteLayer({ returnTo, onClose }: Omit<LookupPaletteProps, "open">) {
  const t = useTranslations("lookup");
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const base = useId();
  const labelId = `${base}-label`;
  const inputId = `${base}-input`;
  const listId = `${base}-list`;
  const optionId = useCallback((id: string) => `${base}-o-${id}`, [base]);
  const layer = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pendingEnter = useRef(false);

  const [text, setText] = useState("");
  const wanted = lookupParam(text);
  // The string that is requested: it follows what is wanted 250 ms after the last key (at once for Enter).
  const [asked, setAsked] = useState("");

  useEffect(() => {
    if (wanted === asked) return undefined;
    const timer = setTimeout(() => setAsked(wanted), LOOKUP_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [wanted, asked]);

  const query = useQuery({
    queryKey: lookupQueryKey(asked),
    queryFn: ({ signal }) => fetchLookup(asked, signal),
    // One request per string for as long as the palette is open; closing removes them all (below).
    staleTime: Infinity,
    gcTime: Infinity,
    // The last answer stays on screen, greyed and inert, until the one for the text typed now arrives.
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useEffect(
    () => () => {
      queryClient.removeQueries({ queryKey: LOOKUP_QUERY_ROOT });
    },
    [queryClient],
  );

  // Only the answer for the text typed now is shown: a list for an earlier text would be offered for the wrong words.
  const answered = asked === wanted;
  // The list of an earlier text may stay in view while the new answer is on its way, but only as rows nobody can act on: they
  // are not in `items`, so no key and no click reaches them.
  const fresh = answered && query.isSuccess && !query.isPlaceholderData;
  const failed = answered && query.isError;
  const answer = fresh ? query.data : undefined;
  const earlier = !fresh && !failed ? query.data : undefined;
  const items = useMemo(() => buildItems(answer, wanted), [answer, wanted]);
  const earlierItems = useMemo(() => buildItems(earlier, "").filter((item) => item.section !== "new"), [earlier]);
  const none = fresh && answer?.mode === "search" && hasNoResult(items);

  const [moved, setMoved] = useState<{ items: PaletteItem[]; index: number }>({ items, index: 0 });
  const activeIndex = moved.items === items ? Math.min(moved.index, items.length - 1) : 0;
  const activeItem = items[activeIndex];

  // Opening a row clicks its link: the step editor's guard for unsaved changes listens to link clicks, and the app router
  // navigates without a page load.
  const openItem = useCallback(
    (item: PaletteItem | undefined) => {
      if (item) document.getElementById(optionId(item.id))?.click();
    },
    [optionId],
  );

  useEffect(() => {
    if (!pendingEnter.current) return;
    if (failed) {
      pendingEnter.current = false;
    } else if (fresh) {
      pendingEnter.current = false;
      openItem(items[0]);
    }
  }, [fresh, failed, items, openItem]);

  // Modal: the rest of the page is inert, the focus is in the input, and on close it goes back where it came from.
  useEffect(() => {
    const own = layer.current;
    const others = Array.from(document.body.children).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el !== own && !el.inert,
    );
    for (const el of others) el.inert = true;
    input.current?.focus();
    return () => {
      for (const el of others) el.inert = false;
      if (returnTo?.isConnected) returnTo.focus();
    };
  }, [returnTo]);

  // A navigation that happened (also after the unsaved-changes dialog) ends the lookup.
  const startPath = useRef(pathname);
  useEffect(() => {
    if (pathname !== startPath.current) onClose();
  }, [pathname, onClose]);

  const activeId = activeItem ? optionId(activeItem.id) : undefined;
  useEffect(() => {
    const row = activeId ? document.getElementById(activeId) : null;
    if (row && typeof row.scrollIntoView === "function") row.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // A key that belongs to a composition (IME, dead key) is not a command.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp":
        event.preventDefault();
        setMoved({ items, index: stepIndex(activeIndex, event.key === "ArrowDown" ? 1 : -1, items.length) });
        break;
      case "Home":
      case "End":
        // With text in the box the keys move the caret, as everywhere else.
        if (text === "") {
          event.preventDefault();
          setMoved({ items, index: event.key === "Home" ? 0 : items.length - 1 });
        }
        break;
      case "Enter":
        event.preventDefault();
        if (fresh || failed) {
          openItem(activeItem);
        } else {
          pendingEnter.current = true;
          setAsked(wanted);
        }
        break;
      default:
        break;
    }
  }

  function onPanelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      if (event.nativeEvent.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !panel.current) return;
    const nodes = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (nodes.length === 0) return;
    event.preventDefault();
    const at = nodes.indexOf(document.activeElement as HTMLElement);
    const next = event.shiftKey ? (at <= 0 ? nodes.length - 1 : at - 1) : at === nodes.length - 1 ? 0 : at + 1;
    nodes[next]?.focus();
  }

  function onRowClick(event: MouseEvent<HTMLAnchorElement>, href: string) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    router.push(href);
    onClose();
  }

  const status = failed
    ? t("failed")
    : fresh
      ? none
        ? t("status.none")
        : t("status.count", { count: (answer?.clients.length ?? 0) + (answer?.matters.length ?? 0) })
      : "";
  const headings: Record<PaletteSection, string> = {
    recentClients: t("sections.recentClients"),
    recentMatters: t("sections.recentMatters"),
    clients: t("sections.clients"),
    matters: t("sections.matters"),
    new: none ? t("sections.none", { query: wanted }) : t("sections.new"),
  };

  const rows: ReactNode[] = [];
  let section: PaletteSection | null = null;
  // The list of the earlier text: for the eye only (hidden from assistive technology, no role, no link), so it is never an
  // option that a key or a click could open.
  const earlierRows: ReactNode[] = [];
  let earlierSection: PaletteSection | null = null;
  for (const item of earlierItems) {
    if (item.section !== earlierSection) {
      earlierSection = item.section;
      earlierRows.push(
        <div key={`h-${item.section}`} className="pal-gh">
          {headings[item.section]}
        </div>,
      );
    }
    earlierRows.push(
      <div key={item.id} className="pal-opt pal-opt-earlier">
        <RowBody item={item} today={earlier?.businessDate} />
      </div>,
    );
  }
  items.forEach((item, index) => {
    if (item.section !== section) {
      section = item.section;
      rows.push(
        <div key={`h-${item.section}`} role="presentation" className="pal-gh">
          {headings[item.section]}
        </div>,
      );
    }
    rows.push(
      <Link
        key={item.id}
        id={optionId(item.id)}
        role="option"
        aria-selected={index === activeIndex}
        href={item.href}
        tabIndex={-1}
        prefetch={false}
        className="pal-opt"
        onClick={(event) => onRowClick(event, item.href)}
      >
        <RowBody item={item} today={answer?.businessDate} />
      </Link>,
    );
  });

  return createPortal(
    <div ref={layer} data-palette-layer="">
      <div className="pal-scrim" aria-hidden="true" onClick={onClose} />
      {/* The keydown handler lives on the dialog: it traps Tab and closes on Escape for its own content. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={labelId} className="pal" onKeyDown={onPanelKeyDown}>
        <div className="pal-in">
          <label className="sr-only" id={labelId} htmlFor={inputId}>
            {t("title")}
          </label>
          <input
            ref={input}
            id={inputId}
            type="text"
            role="combobox"
            className="pal-input"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            placeholder={t("placeholder")}
            autoComplete="off"
            spellCheck={false}
            maxLength={LOOKUP_MAX_LENGTH}
            value={text}
            onChange={(event) => {
              pendingEnter.current = false;
              setText(cleanLookupText(event.target.value));
            }}
            onKeyDown={onInputKeyDown}
          />
          <Button variant="link" onClick={onClose}>
            {t("close")}
          </Button>
        </div>
        {failed ? (
          <div className="pal-fail" role="alert">
            <span>{t("failed")}</span>
            <Button variant="link" size="sm" onClick={() => void query.refetch()}>
              {t("retry")}
            </Button>
          </div>
        ) : null}
        <div role="listbox" id={listId} aria-label={t("listLabel")} aria-busy={!fresh && !failed} className="pal-list">
          {earlierRows.length > 0 ? (
            <div aria-hidden="true" className="pal-earlier">
              {earlierRows}
            </div>
          ) : null}
          {rows}
        </div>
        {!fresh && !failed ? <div className="pal-wait">{t("status.searching")}</div> : null}
        <div role="status" className="sr-only">
          {status}
        </div>
        <div className="pal-ft" aria-hidden="true">
          <span>
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> {t("hints.move")}
          </span>
          <span>
            <Kbd>Enter</Kbd> {t("hints.open")}
          </span>
          <span>
            <Kbd>Esc</Kbd> {t("hints.close")}
          </span>
          <span>
            <Kbd>/</Kbd> {t("hints.or")} <Kbd>⌘K</Kbd> {t("hints.anywhere")}
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function RowBody({ item, today }: { item: PaletteItem; today: string | undefined }) {
  const t = useTranslations("lookup");
  switch (item.kind) {
    case "client":
      return (
        <>
          <span className="pal-pt">{item.client.name}</span>
          <span className="pal-sm num">
            {t("client.counts", { active: item.client.activeMatterCount, archived: item.client.archivedMatterCount })}
          </span>
          {item.client.city ? <span className="pal-ps">{item.client.city}</span> : null}
          {item.client.nextStep && today ? (
            // One line: the title is cut with an ellipsis (its full text is in the DOM and in the tooltip), the due wording
            // after it never is. The overdue wording is bold text, not colour alone.
            <span className="pal-ps pal-next">
              <span className="pal-next-t" title={item.client.nextStep.title}>
                {t("client.next")} {item.client.nextStep.title}
              </span>
              <span className="pal-next-d">
                {" · "}
                <DueText dueOn={item.client.nextStep.dueOn} today={today} />
              </span>
            </span>
          ) : null}
        </>
      );
    case "matter": {
      const { matter } = item;
      const next = matter.nextStep;
      return (
        <>
          <span className="pal-pt">{matter.title}</span>
          <span className="pal-sm num">{matter.code}</span>
          <span className="pal-ps">
            {matter.clientShortName ?? matter.clientName} · {matter.categoryName}
            {matter.status !== "active" ? ` · ${t("matter.archived")}` : null}
            {matter.status === "active" && next && today ? (
              <>
                {" · "}
                {t("matter.next")} {next.title} · <DueText dueOn={next.dueOn} today={today} />
              </>
            ) : null}
          </span>
        </>
      );
    }
    case "newClient":
      return (
        <>
          <span className="pal-pt">
            <UserIcon className="pal-ico" />
            {item.name === "" ? t("new.client") : t("new.clientNamed", { name: item.name })}
          </span>
          <span />
        </>
      );
    case "newMatter":
      return (
        <>
          <span className="pal-pt">
            <FolderIcon className="pal-ico" />
            {t("new.matter")}
          </span>
          <span className="pal-sm">{t("new.matterHint")}</span>
        </>
      );
  }
}
