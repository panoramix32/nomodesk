"use client";
// Renames one category. A rename is safe to send again (same answer), so a failure offers a plain retry.
import { PROBLEM_CODES, type Category } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, Dialog, Field, TextInput } from "@/components/ui";
import { useProblemText } from "@/features/new-client/useProblemText";
import { CATEGORY_NAME_MAX, checkName, cleanText } from "./form";
import { useUpdateCategory } from "./mutations";
import { classifyWriteError } from "./problem";
import { WriteFailure } from "./WriteFailure";

export interface RenameDialogProps {
  category: Category;
  onClose: () => void;
}

export function RenameDialog({ category, onClose }: RenameDialogProps) {
  const t = useTranslations("settings.categories");
  const problems = useProblemText();
  const toast = useToast();
  const update = useUpdateCategory(category.id);
  const [name, setName] = useState(category.name);
  const [error, setError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const sending = useRef(false);

  // The dialog puts focus on its first control when it opens; the name field is the one to start in.
  useEffect(() => {
    const timer = setTimeout(() => {
      input.current?.focus();
      input.current?.select();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  function submit() {
    if (sending.current) return;
    setFailure(null);
    const problem = checkName(name);
    if (problem) {
      setError(t(`errors.${problem}`, { max: CATEGORY_NAME_MAX }));
      input.current?.focus();
      return;
    }
    const next = cleanText(name);
    if (next === category.name) {
      onClose();
      return;
    }
    setError(undefined);
    sending.current = true;
    update.mutate(
      { name: next },
      {
        onSuccess: (saved) => {
          toast.show(t("renamed", { name: saved.name }));
          onClose();
        },
        onError: (failed) => {
          sending.current = false;
          const outcome = classifyWriteError(failed);
          if (outcome.kind === "fields") {
            const code = outcome.duplicate ? PROBLEM_CODES.categoryDuplicateName : PROBLEM_CODES.validation;
            setError(problems.ofCode(code) ?? "");
            input.current?.focus();
          } else {
            setFailure({ error: failed });
          }
        },
      },
    );
  }

  return (
    <Dialog open onClose={onClose} title={t("renameDialog.title")}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label={t("renameDialog.name")} hint={t("renameDialog.hint")} {...(error ? { error } : {})}>
          <TextInput
            ref={input}
            value={name}
            maxLength={CATEGORY_NAME_MAX}
            autoComplete="off"
            onChange={(event) => {
              setName(event.target.value);
              setError(undefined);
            }}
          />
        </Field>
        {failure ? (
          <WriteFailure
            error={failure.error}
            retrying={update.isPending}
            onRetry={submit}
            onDismiss={() => setFailure(null)}
          />
        ) : null}
        <div className="dialog-foot">
          <Button onClick={onClose}>{t("renameDialog.cancel")}</Button>
          <Button type="submit" variant="primary" aria-busy={update.isPending || undefined}>
            {t("renameDialog.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
