"use client";
// The new-client form (S-WEB-10): only the name is required. Rules this screen keeps:
//  - what was typed is never lost: a failed save leaves every field as it is and says why, until retry or dismissal;
//  - a save is never repeated by itself: after "no answer" or a server fault the client may exist already, so the screen
//    asks the client list and lets the person choose between opening the client found and saving again;
//  - two clicks (or a click and Enter) send one request.
import { isApiError } from "@nomodesk/api-client";
import { normalizeGreek, type ClientListItem } from "@nomodesk/shared";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { FolderIcon } from "@/components/shell/entry/icons";
import { useToast } from "@/components/shell/Toast";
import { Button } from "@/components/ui";
import { CLIENTS_QUERY_KEY } from "@/features/new-matter/queries";
import { api } from "@/lib/api";
import { useProblemText } from "./useProblemText";
import { ClientFields, NEW_CLIENT_TYPES } from "./ClientFields";
import { DuplicateHint } from "./DuplicateHint";
import {
  EMPTY_VALUES,
  FIELD_ORDER,
  cleanName,
  invalidFields,
  nameFromQuery,
  suggestDropboxRef,
  toCreateBody,
  type ClientFormValues,
  type TextField,
} from "./form";
import { useCreateClient } from "./mutations";
import { classifyWriteError } from "./problem";
import { useDuplicates } from "./useDuplicates";
import "./new-client.css";

type Next = "card" | "matter";
type Errors = Partial<Record<TextField, string>>;
type Check = { phase: "checking" } | { phase: "found"; matches: ClientListItem[] } | { phase: "failed" };
type Failure =
  | { kind: "refused"; next: Next; message: string; requestId: string }
  | { kind: "unknown"; next: Next; check: Check };

export interface NewClientScreenProps {
  /** `?name=` of the address: the name the palette was asked about. */
  initialName?: string;
}

export function NewClientScreen({ initialName }: NewClientScreenProps) {
  const t = useTranslations("newClient");
  const common = useTranslations("common");
  const problems = useProblemText();
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const create = useCreateClient();
  const dupId = useId();

  const [values, setValues] = useState<ClientFormValues>(() => ({ ...EMPTY_VALUES, name: nameFromQuery(initialName) }));
  const [dropboxTouched, setDropboxTouched] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const fields = useRef<Partial<Record<TextField, HTMLInputElement | null>>>({});
  // True from the first click until the answer: one request per save. It stays true after a success (the screen is leaving).
  const sending = useRef(false);

  // The palette can ask again while this page is open (/clients/new?name=X from /clients/new): the new name replaces the
  // old one only while the field is empty or still holds the previous query name, so typed text is never thrown away.
  const queryName = useRef(nameFromQuery(initialName));
  useEffect(() => {
    const incoming = nameFromQuery(initialName);
    const previous = queryName.current;
    if (incoming === previous) return;
    queryName.current = incoming;
    setValues((current) => {
      const typed = cleanName(current.name);
      return typed === "" || typed === previous ? { ...current, name: incoming } : current;
    });
  }, [initialName]);

  // Focus in the name field. The shell moves the focus to the page on a navigation, in the same commit, so it is set again
  // once that is done.
  useEffect(() => {
    fields.current.name?.focus();
    const timer = setTimeout(() => {
      const active = document.activeElement;
      if (active === document.body || (active instanceof HTMLElement && active.id === "main")) fields.current.name?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const hint = useDuplicates(values.name);
  const fieldRef = (field: TextField) => (element: HTMLInputElement | null) => {
    fields.current[field] = element;
  };

  function change(patch: Partial<ClientFormValues>) {
    if (patch.dropboxRef !== undefined) setDropboxTouched(true);
    setValues((current) => {
      const next = { ...current, ...patch };
      // A proposal follows the name and the type until the person writes in the field herself.
      if (patch.type !== undefined && !dropboxTouched) next.dropboxRef = suggestDropboxRef(next.name, next.type);
      return next;
    });
    const touched = FIELD_ORDER.filter((field) => patch[field] !== undefined);
    if (touched.length > 0) {
      setErrors((current) => ({ ...current, ...Object.fromEntries(touched.map((field) => [field, undefined])) }));
    }
  }

  function proposeDropbox() {
    if (dropboxTouched) return;
    setValues((current) => ({ ...current, dropboxRef: suggestDropboxRef(current.name, current.type) }));
  }

  function showFields(invalid: TextField[]) {
    setErrors(Object.fromEntries(invalid.map((field) => [field, t(`errors.${field}`)])));
    fields.current[invalid[0] as TextField]?.focus();
  }

  async function lookForExisting(name: string, next: Next) {
    const wanted = normalizeGreek(name);
    try {
      const list = await queryClient.fetchQuery({
        queryKey: CLIENTS_QUERY_KEY,
        queryFn: () => api.request("clientsList"),
        staleTime: 0,
      });
      const matches = list.clients.filter((client) => normalizeGreek(client.name) === wanted);
      setFailure((current) => (current?.kind === "unknown" ? { kind: "unknown", next, check: { phase: "found", matches } } : current));
    } catch {
      setFailure((current) => (current?.kind === "unknown" ? { kind: "unknown", next, check: { phase: "failed" } } : current));
    }
  }

  function submit(next: Next) {
    if (sending.current) return;
    setFailure(null);
    const invalid = invalidFields(values);
    if (invalid.length > 0) {
      showFields(invalid);
      return;
    }
    setErrors({});
    sending.current = true;
    const body = toCreateBody(values);
    create.mutate(body, {
      onSuccess: (client) => {
        toast.show(t("saved", { name: client.name }));
        router.push(next === "matter" ? `/matters/new?clientId=${client.id}` : `/clients/${client.id}`);
      },
      onError: (error) => {
        sending.current = false;
        const outcome = classifyWriteError(error);
        if (outcome.kind === "fields") {
          showFields(outcome.fields);
        } else if (outcome.kind === "unknown") {
          setFailure({ kind: "unknown", next, check: { phase: "checking" } });
          void lookForExisting(body.name, next);
        } else {
          setFailure({
            kind: "refused",
            next,
            message: isApiError(error) ? (problems.ofCode(error.code) ?? t("failure.generic")) : t("failure.generic"),
            requestId: isApiError(error) ? error.requestId : "",
          });
        }
      },
    });
  }

  return (
    <>
      <div className="kicker">
        <Link href="/register">{common("nav.register")}</Link> › {t("crumb")}
      </div>
      <div className="ph">
        <h1>{t("title")}</h1>
      </div>
      <div className="ncgrid">
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit("card");
          }}
        >
          <ClientFields
            values={values}
            errors={errors}
            onChange={change}
            fieldRef={fieldRef}
            types={NEW_CLIENT_TYPES}
            onNameBlur={proposeDropbox}
            nameExtra={<DuplicateHint id={dupId} hint={hint} />}
            nameExtraId={dupId}
          />
          {failure?.kind === "refused" ? (
            <div className="nc-fail" role="alert">
              <p>
                <strong>{t("failure.title")}</strong> {failure.message}
                {failure.requestId ? <> {t("failure.requestId", { id: failure.requestId })}</> : null}
              </p>
              <div className="nc-fail-actions">
                <Button size="sm" onClick={() => submit(failure.next)}>
                  {t("failure.retry")}
                </Button>
                <Button variant="link" size="sm" onClick={() => setFailure(null)}>
                  {t("failure.dismiss")}
                </Button>
              </div>
            </div>
          ) : null}
          {failure?.kind === "unknown" ? (
            <div className="nc-fail" role="alert">
              <p>
                <strong>{t("unknown.title")}</strong> {t("unknown.body")}
              </p>
              {failure.check.phase === "checking" ? <p>{t("unknown.checking")}</p> : null}
              {failure.check.phase === "failed" ? <p>{t("unknown.checkFailed")}</p> : null}
              {failure.check.phase === "found" && failure.check.matches.length > 0 ? (
                <div>
                  <p>{t("unknown.found")}</p>
                  <ul>
                    {failure.check.matches.map((client) => (
                      <li key={client.id}>
                        {client.name} · <Link href={`/clients/${client.id}`}>{t("unknown.open")}</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {failure.check.phase === "found" && failure.check.matches.length === 0 ? <p>{t("unknown.none")}</p> : null}
              <div className="nc-fail-actions">
                {failure.check.phase === "failed" ? (
                  <Button size="sm" onClick={() => void lookForExisting(cleanName(values.name), failure.next)}>
                    {t("unknown.checkAgain")}
                  </Button>
                ) : null}
                <Button size="sm" disabled={failure.check.phase === "checking"} onClick={() => submit(failure.next)}>
                  {t("unknown.saveAgain")}
                </Button>
                <Button variant="link" size="sm" onClick={() => setFailure(null)}>
                  {t("unknown.dismiss")}
                </Button>
              </div>
            </div>
          ) : null}
          <div className="fbtns">
            <Button variant="primary" aria-busy={create.isPending || undefined} onClick={() => submit("matter")}>
              <FolderIcon />
              {t("saveAndMatter")}
            </Button>
            <Button type="submit" aria-busy={create.isPending || undefined}>
              {t("save")}
            </Button>
            <Link href="/register">{t("cancel")}</Link>
          </div>
        </form>
        <aside className="aside-note">
          <p>{t("aside.required")}</p>
          <p>{t("aside.duplicates")}</p>
          <p className="small">{t("aside.after")}</p>
        </aside>
      </div>
    </>
  );
}
