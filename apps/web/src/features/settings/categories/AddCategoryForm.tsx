"use client";
// The form that adds a category. Rules it keeps:
//  - what was typed is never lost: every failure leaves both fields as they are;
//  - a field error sits on its field (aria-invalid, focus on the first);
//  - a create is never repeated by itself: after no answer or a server fault the category may exist already, so the form
//    reads the list again and lets the person choose;
//  - two clicks (or a click and Enter) send one request.
import { isApiError } from "@nomodesk/api-client";
import { PROBLEM_CODES, normalizeGreek } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Field, TextInput } from "@/components/ui";
import { useProblemText } from "@/features/new-client/useProblemText";
import { CATEGORIES_QUERY_KEY } from "@/features/new-matter/queries";
import { api } from "@/lib/api";
import { CATEGORY_NAME_MAX, FIELD_ORDER, checkGroup, checkName, cleanText, type CategoryField } from "./form";
import { useCreateCategory } from "./mutations";
import { classifyWriteError } from "./problem";
import { UnknownOutcome, type Check } from "./UnknownOutcome";
import { WriteFailure } from "./WriteFailure";

type Errors = Partial<Record<CategoryField, string>>;
type Failure = { kind: "refused"; error: unknown } | { kind: "unknown"; check: Check };

export interface AddCategoryFormProps {
  /** Names of the groups that exist, offered while typing the group. */
  groups: readonly string[];
  /** Called when the form is done (saved, or the person cancelled). `saved` tells which. */
  onDone: (saved: boolean) => void;
}

export function AddCategoryForm({ groups, onDone }: AddCategoryFormProps) {
  const t = useTranslations("settings.categories");
  const problems = useProblemText();
  const toast = useToast();
  const queryClient = useQueryClient();
  const create = useCreateCategory();
  const listId = useId();

  const [name, setName] = useState("");
  const [group, setGroup] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const groupInput = useRef<HTMLInputElement>(null);
  // True from the click until the answer: one request per save. It stays true after a success (the form is leaving).
  const sending = useRef(false);

  useEffect(() => {
    nameInput.current?.focus();
  }, []);

  function show(next: Errors) {
    setErrors(next);
    const first = FIELD_ORDER.find((field) => next[field] !== undefined);
    if (first) (first === "name" ? nameInput : groupInput).current?.focus();
  }

  function problemText(problem: ReturnType<typeof checkName>): string | undefined {
    if (problem === null) return undefined;
    return t(`errors.${problem}`, { max: CATEGORY_NAME_MAX });
  }

  async function lookForExisting(wanted: string) {
    setFailure({ kind: "unknown", check: { phase: "checking" } });
    try {
      const list = await queryClient.fetchQuery({
        queryKey: CATEGORIES_QUERY_KEY,
        queryFn: () => api.request("categoriesList"),
        staleTime: 0,
      });
      const key = normalizeGreek(wanted);
      const found = list.categories.some((category) => normalizeGreek(category.name) === key);
      setFailure({ kind: "unknown", check: { phase: found ? "found" : "none" } });
    } catch {
      setFailure({ kind: "unknown", check: { phase: "failed" } });
    }
  }

  function submit() {
    if (sending.current) return;
    setFailure(null);
    const nameProblem = problemText(checkName(name));
    const groupProblem = problemText(checkGroup(group));
    if (nameProblem || groupProblem) {
      show({ ...(nameProblem ? { name: nameProblem } : {}), ...(groupProblem ? { groupName: groupProblem } : {}) });
      return;
    }
    setErrors({});
    sending.current = true;
    const body = { name: cleanText(name), groupName: cleanText(group) };
    create.mutate(body, {
      onSuccess: (category) => {
        toast.show(t("added", { name: category.name }));
        onDone(true);
      },
      onError: (error) => {
        sending.current = false;
        const outcome = classifyWriteError(error);
        if (outcome.kind === "fields") {
          const text = outcome.duplicate
            ? (problems.ofCode(PROBLEM_CODES.categoryDuplicateName) ?? "")
            : (problems.ofCode(PROBLEM_CODES.validation) ?? "");
          show(Object.fromEntries(outcome.fields.map((field) => [field, text])));
        } else if (outcome.kind === "unknown") {
          void lookForExisting(body.name);
        } else {
          setFailure({ kind: "refused", error: outcome.error ?? (isApiError(error) ? error : null) });
        }
      },
    });
  }

  const unknown = failure?.kind === "unknown" ? failure.check : null;

  return (
    <form
      className="set-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h2 className="set-form-title">{t("form.title")}</h2>
      <div className="set-form-fields">
        <Field label={t("form.name")} hint={t("form.nameHint")} {...(errors.name ? { error: errors.name } : {})}>
          <TextInput
            ref={nameInput}
            value={name}
            maxLength={CATEGORY_NAME_MAX}
            autoComplete="off"
            onChange={(event) => {
              setName(event.target.value);
              setErrors((current) => ({ ...current, name: undefined }));
            }}
          />
        </Field>
        <Field
          label={t("form.group")}
          hint={t("form.groupHint")}
          {...(errors.groupName ? { error: errors.groupName } : {})}
        >
          <TextInput
            ref={groupInput}
            value={group}
            list={listId}
            maxLength={CATEGORY_NAME_MAX}
            autoComplete="off"
            onChange={(event) => {
              setGroup(event.target.value);
              setErrors((current) => ({ ...current, groupName: undefined }));
            }}
          />
          <datalist id={listId}>
            {groups.map((entry) => (
              <option key={entry} value={entry} />
            ))}
          </datalist>
        </Field>
      </div>
      {failure?.kind === "refused" ? (
        <WriteFailure
          error={failure.error}
          retrying={create.isPending}
          onRetry={submit}
          onDismiss={() => setFailure(null)}
        />
      ) : null}
      {unknown ? (
        <UnknownOutcome
          check={unknown}
          onCheckAgain={() => void lookForExisting(cleanText(name))}
          onSaveAgain={submit}
          onDone={() => onDone(true)}
          onDismiss={() => setFailure(null)}
        />
      ) : null}
      <div className="set-form-actions">
        <Button onClick={() => onDone(false)}>{t("form.cancel")}</Button>
        {unknown ? null : (
          <Button type="submit" variant="primary" aria-busy={create.isPending || undefined}>
            {t("form.submit")}
          </Button>
        )}
      </div>
    </form>
  );
}
