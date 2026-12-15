"use client";
// "Which matter?": the one way to pick the matter of a new entry (SPEC 4.6). A combobox over the active matters of
// GET /register, filtered in the browser with the Greek normalisation. The first option is active whenever the list is
// shown or filtered, so Enter alone picks the first match and one ArrowDown the second. The order is the picker's own:
// matters whose next step is overdue or due today first (earliest date, then code), then the others by code.
import { normalizeGreek, type RegisterLine, type RegisterResponse } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button, ErrorState, Skeleton } from "@/components/ui";
import { describeDue } from "@/features/today/due";
import { useRegister } from "@/features/register/queries";
import { useDueLabel } from "./useDueLabel";
import "./composer.css";

export interface PickerEntry {
  line: RegisterLine;
  hot: boolean;
}

/** Codes compare by year and then sequence (for example `F-2026/041`): the text order of the zero-padded code is the same. */
const byCode = (a: RegisterLine, b: RegisterLine): number => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);

/** The picker's order over the matters of a register answer (SPEC 4.6). Pure: the business date is the answer's own. */
export function orderForPicker(register: RegisterResponse): PickerEntry[] {
  const lines = register.groups.flatMap((group) => group.matters);
  const isHot = (line: RegisterLine) => line.nextStep?.dueOn != null && line.nextStep.dueOn <= register.businessDate;
  const hot = lines
    .filter(isHot)
    .sort((a, b) => (a.nextStep?.dueOn ?? "").localeCompare(b.nextStep?.dueOn ?? "") || byCode(a, b));
  const rest = lines.filter((line) => !isHot(line)).sort(byCode);
  return [...hot.map((line) => ({ line, hot: true })), ...rest.map((line) => ({ line, hot: false }))];
}

/** The entries whose code, title or client name holds the query (accent-, case- and final-sigma-insensitive). */
export function filterPicker(entries: readonly PickerEntry[], query: string): PickerEntry[] {
  const needle = normalizeGreek(query);
  if (needle === "") return [...entries];
  return entries.filter(({ line }) => {
    const haystack = normalizeGreek(`${line.code} ${line.title} ${line.clientName} ${line.clientShortName ?? ""}`);
    return haystack.includes(needle);
  });
}

export interface MatterPickerProps {
  onPick: (line: RegisterLine) => void;
  onCancel: () => void;
}

/** The picker: a short wait while the register loads (focus waits on the box), then the combobox with focus in it. */
export function MatterPicker({ onPick, onCancel }: MatterPickerProps) {
  const t = useTranslations("composer.picker");
  const common = useTranslations("common");
  const register = useRegister("client", null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.focus();
  }, []);

  if (register.data) {
    return <PickerReady register={register.data} onPick={onPick} onCancel={onCancel} />;
  }
  return (
    <div className="composer cf" ref={box} tabIndex={-1}>
      <div className="cf-pickh">
        <span className="lbl">{t("label")}</span>
        <Button size="sm" onClick={onCancel}>
          {t("cancel")}
        </Button>
      </div>
      {register.isError ? (
        <ErrorState error={register.error} onRetry={() => void register.refetch()} retrying={register.isFetching} />
      ) : (
        <div role="status" aria-label={common("loading")}>
          <Skeleton />
        </div>
      )}
    </div>
  );
}

function PickerReady({ register, onPick, onCancel }: MatterPickerProps & { register: RegisterResponse }) {
  const t = useTranslations("composer.picker");
  const dueLabel = useDueLabel();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const base = useId();
  const listId = `${base}-list`;
  const optionId = (index: number) => `${base}-option-${index}`;

  useEffect(() => {
    input.current?.focus();
  }, []);

  const ordered = useMemo(() => orderForPicker(register), [register]);
  const shown = useMemo(() => filterPicker(ordered, query), [ordered, query]);
  const current = Math.min(active, Math.max(0, shown.length - 1));

  useEffect(() => {
    // jsdom has no scrollIntoView
    document.getElementById(`${base}-option-${current}`)?.scrollIntoView?.({ block: "nearest" });
  }, [base, current, shown.length]);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (shown.length === 0) return;
      setActive((current + (event.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const entry = shown[current];
      if (entry) onPick(entry.line);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    }
  }

  const hot = shown.filter((entry) => entry.hot);
  const rest = shown.filter((entry) => !entry.hot);

  function option({ line }: PickerEntry) {
    const index = shown.findIndex((entry) => entry.line.id === line.id);
    const step = line.nextStep;
    return (
      // The input keeps focus (aria-activedescendant), so the option is not a tab stop; a click picks it.
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events
      <div
        key={line.id}
        id={optionId(index)}
        role="option"
        tabIndex={-1}
        aria-selected={index === current}
        className="cf-option"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onPick(line)}
      >
        <div className="small">
          <span className="num">{line.code}</span> · <b>{line.clientShortName ?? line.clientName}</b> ·{" "}
          {line.categoryName}
        </div>
        <div className="cf-optitle">{line.title}</div>
        {step ? (
          <div className="small muted">
            {t.rich("next", {
              title: step.title,
              label: dueLabel(step.dueOn, register.businessDate),
              due: (chunks) => (
                <span className={describeDue(step.dueOn, register.businessDate).kind === "overdue" ? "cf-late" : undefined}>{chunks}</span>
              ),
            })}
          </div>
        ) : null}
      </div>
    );
  }

  const headingHot = `${base}-hot`;
  const headingRest = `${base}-rest`;

  return (
    <div className="composer cf">
      <div className="cf-pickh">
        <label className="lbl" htmlFor={`${base}-input`}>
          {t("label")}
        </label>
        <input
          ref={input}
          id={`${base}-input`}
          className="input"
          role="combobox"
          aria-expanded={shown.length > 0}
          aria-controls={shown.length > 0 ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={shown.length > 0 ? optionId(current) : undefined}
          autoComplete="off"
          placeholder={t("placeholder")}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <Button size="sm" onClick={onCancel}>
          {t("cancel")}
        </Button>
      </div>
      {shown.length > 0 ? (
        <div className="cf-list" role="listbox" id={listId} aria-label={t("list")}>
          {hot.length > 0 ? (
            <div role="group" aria-labelledby={headingHot}>
              <div className="cf-group" id={headingHot}>
                {t("hot")}
              </div>
              {hot.map(option)}
            </div>
          ) : null}
          {rest.length > 0 ? (
            <div role="group" aria-labelledby={headingRest}>
              <div className="cf-group" id={headingRest}>
                {t("rest")}
              </div>
              {rest.map(option)}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="cf-group" role="status">
          {t("none")} <Link href="/matters/new">{t("newMatter")}</Link>
        </p>
      )}
    </div>
  );
}
