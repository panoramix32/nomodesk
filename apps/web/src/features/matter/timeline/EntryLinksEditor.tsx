"use client";
// The links of an entry in its edit form: the stored ones as a list that can be reordered (buttons, so a keyboard does it
// as well), a link taken out stays on the list with an undo until the form is saved, and one text field adds a new one.
// An address is shown as plain text here, never as a link: nothing the user typed becomes a `href` in this form.
import { LINK_URL_MAX, LINKS_PER_EVENT_MAX } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { Button, Field, TextInput } from "@/components/ui";
import { useAnnounce } from "@/components/shell/Toast";
import { keptLinks, moveLink, setLinkRemoved, type LinkDraftItem, type LinkErrorKey } from "@/features/composer/links";

export interface EntryLinksEditorProps {
  items: LinkDraftItem[];
  onItemsChange: (items: LinkDraftItem[]) => void;
  /** The text of the new-link field. */
  pending: string;
  onPendingChange: (text: string) => void;
  /** Adds the typed address to the list (the form checks it and says why when it refuses). */
  onAdd: () => void;
  error: LinkErrorKey | null;
  frozen: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
}

type FocusRequest = { key: string; control: "remove" | "undo" | "up" | "down" };

export function EntryLinksEditor({
  items,
  onItemsChange,
  pending,
  onPendingChange,
  onAdd,
  error,
  frozen,
  inputRef,
}: EntryLinksEditorProps) {
  const t = useTranslations("composer.entryLinks");
  const errorText = useTranslations("composer.entryLinks.errors") as unknown as (
    key: LinkErrorKey,
    values: { max: number },
  ) => string;
  const announce = useAnnounce();
  const list = useRef<HTMLUListElement>(null);
  const focus = useRef<FocusRequest | null>(null);
  const setFocus = (request: FocusRequest) => {
    focus.current = request;
  };
  const kept = keptLinks(items);

  // The control that took the user's action may have moved or been replaced: focus follows the link, not the position.
  useEffect(() => {
    const wanted = focus.current;
    if (!wanted) return;
    const row = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-link-key]") ?? []).find(
      (element) => element.dataset.linkKey === wanted.key,
    );
    row?.querySelector<HTMLElement>(`[data-link-control="${wanted.control}"]`)?.focus();
    focus.current = null;
  }, [items]);

  function move(key: string, direction: -1 | 1) {
    const at = kept.findIndex((item) => item.key === key);
    const target = at + direction;
    if (target < 0 || target >= kept.length) return;
    onItemsChange(moveLink(items, key, direction));
    setFocus({ key, control: direction === -1 ? "up" : "down" });
    announce(t("announceMoved", { position: target + 1, count: kept.length }));
  }

  function onFieldKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Enter adds the address to the list; it does not save the entry.
    if (event.key !== "Enter" || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    onAdd();
  }

  return (
    <fieldset className="cf-links">
      <legend>{t("legend")}</legend>
      {items.length === 0 ? <p className="small muted">{t("none")}</p> : null}
      {items.length > 0 ? (
        <ul className="cf-linklist" ref={list}>
          {items.map((item) => {
            const position = kept.findIndex((candidate) => candidate.key === item.key);
            return (
              <li key={item.key} data-link-key={item.key} className={item.removed ? "cf-linkrow cf-linkgone" : "cf-linkrow"}>
                {item.removed ? (
                  <>
                    <span className="cf-linkurl">{t("removed", { url: item.url })}</span>
                    <span className="cf-linkbtns">
                      <Button
                        variant="link"
                        size="sm"
                        data-link-control="undo"
                        aria-label={t("undoLabel", { url: item.url })}
                        disabled={frozen}
                        onClick={() => {
                          onItemsChange(setLinkRemoved(items, item.key, false));
                          setFocus({ key: item.key, control: "remove" });
                          announce(t("announceRestored"));
                        }}
                      >
                        {t("undo")}
                      </Button>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="cf-linkurl">
                      {item.label ? <strong>{item.label} </strong> : null}
                      {item.url}
                    </span>
                    <span className="cf-linkbtns">
                      <Button
                        variant="link"
                        size="sm"
                        data-link-control="up"
                        aria-label={t("upLabel", { url: item.url })}
                        aria-disabled={frozen || position === 0 || undefined}
                        onClick={() => (frozen ? undefined : move(item.key, -1))}
                      >
                        <span aria-hidden="true">↑</span>
                      </Button>
                      <Button
                        variant="link"
                        size="sm"
                        data-link-control="down"
                        aria-label={t("downLabel", { url: item.url })}
                        aria-disabled={frozen || position === kept.length - 1 || undefined}
                        onClick={() => (frozen ? undefined : move(item.key, 1))}
                      >
                        <span aria-hidden="true">↓</span>
                      </Button>
                      <Button
                        variant="link"
                        size="sm"
                        data-link-control="remove"
                        aria-label={t("removeLabel", { url: item.url })}
                        disabled={frozen}
                        onClick={() => {
                          onItemsChange(setLinkRemoved(items, item.key, true));
                          setFocus({ key: item.key, control: "undo" });
                          announce(t("announceRemoved"));
                        }}
                      >
                        {t("remove")}
                      </Button>
                    </span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="cf-linkadd">
        <Field
          className="cf-linkfield"
          label={t("field")}
          hint={t("hint", { max: LINKS_PER_EVENT_MAX })}
          error={error ? errorText(error, { max: error === "linkTooLong" ? LINK_URL_MAX : LINKS_PER_EVENT_MAX }) : undefined}
        >
          <TextInput
            ref={inputRef}
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder={t("placeholder")}
            value={pending}
            readOnly={frozen}
            onChange={(event) => onPendingChange(event.target.value)}
            onKeyDown={onFieldKeyDown}
          />
        </Field>
        <Button size="sm" aria-disabled={frozen || pending.trim() === "" || undefined} onClick={() => (frozen ? undefined : onAdd())}>
          {t("add")}
        </Button>
      </div>
    </fieldset>
  );
}
