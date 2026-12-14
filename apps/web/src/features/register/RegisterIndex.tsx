"use client";
import type { RegisterResponse } from "@nomodesk/shared";
import { useId } from "react";
import { useTranslations } from "next-intl";
import { Select } from "@/components/ui";
import styles from "./register.module.css";

export interface RegisterIndexProps {
  index: RegisterResponse["categoryIndex"];
  total: number;
  /** The chosen category id, or null for all matters. */
  value: string | null;
  onChange: (categoryId: string | null) => void;
}

/**
 * The taxonomy index: a list of buttons beside the register on wide screens and a select below 820 px (the stylesheet
 * shows one and hides the other). Both write the same state.
 */
export function RegisterIndex({ index, total, value, onChange }: RegisterIndexProps) {
  const t = useTranslations("register.index");
  const selectId = useId();
  const groups = [...new Set(index.map((entry) => entry.groupName))];
  return (
    <section className={styles.index} aria-label={t("label")}>
      <h2>{t("title")}</h2>
      <ul>
        <li>
          <button type="button" aria-pressed={value === null} onClick={() => onChange(null)}>
            {t("all")}
            <span>{total}</span>
          </button>
        </li>
      </ul>
      {groups.map((group) => (
        <div key={group}>
          <div className={styles.grp}>{group}</div>
          <ul>
            {index
              .filter((entry) => entry.groupName === group)
              .map((entry) => (
                <li key={entry.categoryId}>
                  <button
                    type="button"
                    aria-pressed={value === entry.categoryId}
                    onClick={() => onChange(entry.categoryId)}
                  >
                    {entry.name}
                    <span>{entry.count}</span>
                  </button>
                </li>
              ))}
          </ul>
        </div>
      ))}
      <label className="sr-only" htmlFor={selectId}>
        {t("select")}
      </label>
      <Select
        id={selectId}
        className={styles.select}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}
      >
        <option value="">{t("selectAll", { count: total })}</option>
        {index.map((entry) => (
          <option key={entry.categoryId} value={entry.categoryId}>
            {t("selectOption", { name: entry.name, count: entry.count })}
          </option>
        ))}
      </Select>
    </section>
  );
}
