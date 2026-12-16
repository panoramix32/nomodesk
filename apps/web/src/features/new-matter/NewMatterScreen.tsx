"use client";
// The new matter screen (S-WEB-11): client, legal category (a radio index grouped as the taxonomy is), the category's procedure
// template (the first is preselected; none only when the user chooses it), the matter's title, lead and counterparty, one optional date per named date
// of the template, and the sticky preview. The open button sends one POST (never two: the button is
// guarded while the request is in flight) and goes to the new matter's page, where the steps wait in edit mode.
import type { OpenMatterRequest } from "@nomodesk/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { useToast } from "@/components/shell/Toast";
import { Button, DateInput, ErrorState, Field, Notice, Select, Skeleton, TextInput } from "@/components/ui";
import { useBusinessDate } from "@/features/matter/queries";
import { fieldErrorFor, fieldErrorsOf, useProblemText } from "@/features/matter/steps/problemText";
import { useIsAdmin } from "@/features/settings/shell/useIsAdmin";
import { useMe } from "@/lib/me";
import { usePeopleList } from "@/lib/people";
import "@/features/matter/matter.css";
import { groupCategories, templatesOfCategory, titleAfterTemplateChange, titleNeedsWords } from "./model";
import { useOpenMatter } from "./mutations";
import { NoCategories } from "./NoCategories";
import { Preview } from "./Preview";
import { useCategories, useClientList, useNextCode, useTemplates } from "./queries";
import "./new-matter.css";

export interface NewMatterScreenProps {
  /** `?clientId=` from the client card: the client the form starts with. */
  initialClientId?: string | undefined;
}

interface LocalErrors {
  client?: string;
  category?: string;
  title?: string;
  anchors?: string[];
}

export function NewMatterScreen({ initialClientId }: NewMatterScreenProps) {
  const t = useTranslations("newMatter");
  const nav = useTranslations("common.nav");
  const problems = useProblemText();
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const categoryLegend = useId();
  const templateLegend = useId();
  const categories = useCategories();
  const templates = useTemplates();
  const clients = useClientList();
  const people = usePeopleList();
  const me = useMe();
  const isAdmin = useIsAdmin();
  const business = useBusinessDate();
  const nextCode = useNextCode();
  const open = useOpenMatter();

  const [clientId, setClientId] = useState(initialClientId ?? "");
  const [categoryId, setCategoryId] = useState("");
  const [templateId, setTemplateId] = useState("");
  // The names of what was chosen, kept so that a notice can name a template or category the server withdrew meanwhile.
  const [categoryName, setCategoryName] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [title, setTitle] = useState("");
  const [leadId, setLeadId] = useState("");
  const [counterparty, setCounterparty] = useState("");
  const [anchors, setAnchors] = useState<Record<string, string | null>>({});
  const [badAnchors, setBadAnchors] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<LocalErrors>({});
  // The server error whose message for the category or the template the person has since changed: that message is about a
  // choice that is gone. A later failure is a new error object and shows again.
  const [staleCategory, setStaleCategory] = useState<unknown>(null);
  const [staleTemplate, setStaleTemplate] = useState<unknown>(null);
  const submitting = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const clientField = useRef<HTMLSelectElement>(null);
  const titleField = useRef<HTMLInputElement>(null);

  const required = [categories, templates, clients, people];
  const failed = required.filter((query) => query.isError);
  if (failed.length > 0) {
    return (
      <ErrorState
        error={failed[0]?.error}
        retrying={failed.some((query) => query.isFetching)}
        onRetry={() => failed.forEach((query) => void query.refetch())}
      />
    );
  }
  if (required.some((query) => query.isPending)) return <Skeleton />;

  // Only once GET /categories has answered (the checks above): a pending or failed read is never "no categories".
  const noCategories = (categories.data?.categories ?? []).length === 0;
  const groups = groupCategories(categories.data?.categories ?? []);
  const allTemplates = templates.data?.templates ?? [];
  const category = groups.flatMap((group) => group.categories).find((candidate) => candidate.id === categoryId) ?? null;
  const offered = category ? templatesOfCategory(allTemplates, category.id) : [];
  const template = offered.find((candidate) => candidate.id === templateId) ?? null;
  const clientList = clients.data?.clients ?? [];
  const client = clientList.find((candidate) => candidate.id === clientId) ?? null;
  const everyone = people.data ?? [];
  // The lead is a user who bills time (the design offers lawyers, not the secretary); every user when nobody does.
  const users = everyone.filter((person) => person.kind === "user");
  const billing = users.filter((person) => person.defaultRateCents > 0);
  const leads = billing.length > 0 ? billing : users;
  const defaultLead = leads.find((person) => person.id === me.data?.person.id)?.id ?? leads[0]?.id ?? "";
  const lead = leads.some((person) => person.id === leadId) ? leadId : defaultLead;
  const leadName = leads.find((person) => person.id === lead)?.fullName ?? "";
  const ownerName = (personId: string) => everyone.find((person) => person.id === personId)?.fullName;
  const templateAnchors = template?.anchors ?? [];
  // Something chosen is no longer offered (archived or removed meanwhile): the choice is void, submit and retry stay blocked
  // until the user chooses again. "No template" is never a fallback, only a choice. A practice without categories blocks both too.
  const withdrawnClient = clientId !== "" && !client;
  const withdrawnCategory = categoryId !== "" && !category;
  const withdrawnTemplate = !withdrawnCategory && templateId !== "" && !template;
  const unresolved = withdrawnClient || withdrawnCategory || withdrawnTemplate || noCategories;

  const server = fieldErrorsOf(open.error);
  const serverMessage = (path: string): string | undefined => {
    const entry = fieldErrorFor(server, path);
    return entry ? (problems.ofCode(entry.code) ?? t("submit.fieldRefused")) : undefined;
  };

  function chooseCategory(nextId: string) {
    const first = templatesOfCategory(allTemplates, nextId)[0] ?? null;
    const previous = template?.name ?? (templateId ? templateName : null);
    setTitle((current) => titleAfterTemplateChange(current, previous || null, first?.name ?? null));
    setCategoryId(nextId);
    setCategoryName(groups.flatMap((group) => group.categories).find((candidate) => candidate.id === nextId)?.name ?? "");
    setTemplateId(first?.id ?? "");
    setTemplateName(first?.name ?? "");
    setErrors((current) => ({ ...current, category: undefined }));
    setStaleCategory(open.error);
    setStaleTemplate(open.error);
  }

  function chooseTemplate(nextId: string) {
    const next = offered.find((candidate) => candidate.id === nextId) ?? null;
    const previous = template?.name ?? (templateId ? templateName : null);
    setTitle((current) => titleAfterTemplateChange(current, previous || null, next?.name ?? null));
    setTemplateId(nextId);
    setTemplateName(next?.name ?? "");
    setStaleTemplate(open.error);
  }

  function validate(): LocalErrors {
    const found: LocalErrors = {};
    if (!client) found.client = t("client.required");
    if (!category) found.category = t("category.required");
    if (titleNeedsWords(title)) found.title = t("details.titleRequired", { example: template?.name ?? t("details.titleExample") });
    const bad = templateAnchors.filter((anchor) => badAnchors.has(anchor.label)).map((anchor) => anchor.label);
    if (bad.length > 0) found.anchors = bad;
    return found;
  }

  function submit() {
    if (submitting.current || unresolved) return;
    const found = validate();
    setErrors(found);
    if (found.client) {
      clientField.current?.focus();
      return;
    }
    if (found.category) {
      form.current?.querySelector<HTMLElement>("input[name='nm-cat']")?.focus();
      return;
    }
    if (found.title) {
      titleField.current?.focus();
      return;
    }
    if (found.anchors || !client || !category) return;

    const dates = Object.fromEntries(
      templateAnchors.flatMap((anchor) => {
        const value = anchors[anchor.label];
        return value ? [[anchor.label, value] as const] : [];
      }),
    );
    const body: OpenMatterRequest = {
      clientId: client.id,
      categoryId: category.id,
      ...(template ? { templateId: template.id } : {}),
      title: title.trim(),
      leadPersonId: lead,
      ...(counterparty.trim() ? { counterparty: counterparty.trim() } : {}),
      ...(Object.keys(dates).length > 0 ? { anchorDates: dates } : {}),
    };
    submitting.current = true;
    open.mutate(body, {
      onSuccess: ({ matter }) => {
        // The code in the answer counts: a colleague may have opened a matter between the preview and this write.
        toast.show(t("submit.opened", { code: matter.code }));
        router.push(`/matters/${matter.id}?opened=1`);
      },
      onError: () => {
        submitting.current = false;
      },
    });
  }

  const clientError = errors.client ?? serverMessage("clientId");
  const categoryError = errors.category ?? (open.error !== null && open.error === staleCategory ? undefined : serverMessage("categoryId"));
  const titleError = errors.title ?? serverMessage("title");
  const templateError = withdrawnTemplate || (open.error !== null && open.error === staleTemplate) ? undefined : serverMessage("templateId");

  return (
    <>
      <div className="kicker">
        <Link href="/register">{nav("register")}</Link>
        {client ? (
          <>
            {" › "}
            <Link href={`/clients/${client.id}`}>{client.name}</Link>
          </>
        ) : null}
        {" › "}
        {t("title")}
      </div>
      <div className="ph">
        <h1>{t("title")}</h1>
      </div>
      <div className="nm-grid">
        <form
          id={formId}
          ref={form}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t("client.label")} error={clientError} className="nm-client">
            <Select
              ref={clientField}
              value={client ? client.id : ""}
              onChange={(event) => {
                setClientId(event.target.value);
                setErrors((current) => ({ ...current, client: undefined }));
              }}
            >
              <option value="">{t("client.placeholder")}</option>
              {clientList.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </option>
              ))}
            </Select>
          </Field>
          {withdrawnClient ? <Notice small role="alert">{t("withdrawn.client")}</Notice> : null}
          <p className="field-hint nm-newclient">
            {t("client.missing")} <Link href="/clients/new">{t("client.newClient")}</Link>
          </p>

          <fieldset className="nm-fs">
            <legend id={categoryLegend}>{t("category.legend")}</legend>
            {noCategories ? (
              <NoCategories admin={isAdmin} />
            ) : (
              <>
                <p className="field-hint">{t("category.hint")}</p>
                {withdrawnCategory ? <Notice small role="alert">{t("withdrawn.category", { name: categoryName })}</Notice> : null}
                {categoryError ? (
                  <div className="field-error" role="alert">
                    {categoryError}
                  </div>
                ) : null}
                <div className="nm-catgrid" role="radiogroup" aria-labelledby={categoryLegend}>
                  {groups.map((group) => (
                    <div key={group.name}>
                      <div className="nm-grp">{group.name}</div>
                      {group.categories.map((candidate) => {
                        const count = templatesOfCategory(allTemplates, candidate.id).length;
                        return (
                          <label key={candidate.id} className="nm-ropt">
                            <input
                              type="radio"
                              name="nm-cat"
                              value={candidate.id}
                              checked={categoryId === candidate.id}
                              onChange={() => chooseCategory(candidate.id)}
                            />
                            <span className="nm-lab">
                              {candidate.name}
                              <small>
                                {count > 0 ? (
                                  t("category.templates", { count })
                                ) : (
                                  <>
                                    <span aria-hidden="true">{t("category.noTemplates")}</span>
                                    <span className="sr-only">{t("category.noTemplatesLabel")}</span>
                                  </>
                                )}
                              </small>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </>
            )}
          </fieldset>

          {noCategories ? null : (
            <fieldset className="nm-fs">
              <legend id={templateLegend}>
                {category ? t("template.legendFor", { category: category.name }) : t("template.legend")}
              </legend>
              {withdrawnTemplate ? <Notice small role="alert">{t("withdrawn.template", { name: templateName })}</Notice> : null}
              {templateError ? (
                <div className="field-error" role="alert">
                  {templateError}
                </div>
              ) : null}
              {category ? (
                <>
                  {offered.length === 0 ? <Notice small>{t("template.unavailable", { category: category.name })}</Notice> : null}
                  <div className="nm-tplgrid" role="radiogroup" aria-labelledby={templateLegend} aria-invalid={templateError ? true : undefined}>
                    {offered.map((candidate) => (
                      <label key={candidate.id} className="nm-tpl">
                        <input
                          type="radio"
                          name="nm-tpl"
                          value={candidate.id}
                          checked={templateId === candidate.id}
                          onChange={() => chooseTemplate(candidate.id)}
                        />
                        <span className="nm-lab">
                          {candidate.name}
                          <small className="muted">{t("template.stepCount", { count: candidate.steps.length })}</small>
                          <small>
                            {candidate.steps
                              .slice(0, 3)
                              .map((step) => step.title)
                              .join(t("template.arrow"))}
                            {candidate.steps.length > 3 ? t("template.more") : ""}
                          </small>
                        </span>
                      </label>
                    ))}
                    <label className="nm-tpl">
                      <input
                        type="radio"
                        name="nm-tpl"
                        value=""
                        checked={templateId === ""}
                        onChange={() => chooseTemplate("")}
                      />
                      <span className="nm-lab">
                        {t("template.none")}
                        <small className="muted">{t("template.noneHint")}</small>
                      </span>
                    </label>
                  </div>
                </>
              ) : (
                <p className="field-hint">{t("template.chooseCategory")}</p>
              )}
            </fieldset>
          )}

          <fieldset className="nm-fs">
            <legend>{t("details.legend")}</legend>
            <Field label={t("details.title")} error={titleError}>
              <TextInput
                ref={titleField}
                value={title}
                placeholder={t("details.titlePlaceholder")}
                autoComplete="off"
                onChange={(event) => {
                  setTitle(event.target.value);
                  setErrors((current) => ({ ...current, title: undefined }));
                }}
              />
            </Field>
            <div className="nm-pair">
              <Field label={t("details.lead")} error={serverMessage("leadPersonId")}>
                <Select value={lead} onChange={(event) => setLeadId(event.target.value)}>
                  {leads.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.fullName}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("details.counterparty")} optional error={serverMessage("counterparty")}>
                <TextInput value={counterparty} autoComplete="off" onChange={(event) => setCounterparty(event.target.value)} />
              </Field>
            </div>
            {templateAnchors.map((anchor) => (
              <Field
                key={anchor.id}
                label={anchor.label}
                optional
                hint={t("details.anchorHint")}
                error={errors.anchors?.includes(anchor.label) ? t("details.dateFormat") : serverMessage(`anchorDates.${anchor.label}`)}
              >
                <DateInput
                  value={anchors[anchor.label] ?? ""}
                  onValueChange={(iso, text) => {
                    setAnchors((current) => ({ ...current, [anchor.label]: iso }));
                    setBadAnchors((current) => {
                      const next = new Set(current);
                      if (text.trim() !== "" && iso === null) next.add(anchor.label);
                      else next.delete(anchor.label);
                      return next;
                    });
                    setErrors((current) => ({ ...current, anchors: undefined }));
                  }}
                />
              </Field>
            ))}
          </fieldset>
        </form>

        <Preview
          category={category}
          template={template}
          choicePending={withdrawnTemplate || withdrawnCategory}
          clientName={client?.name ?? null}
          leadName={leadName}
          leadPersonId={lead}
          title={title}
          anchorDates={anchors}
          nextCode={nextCode}
          business={business}
          ownerName={ownerName}
        >
          {open.isError ? (
            <div className="mt-fail" role="alert">
              <span>
                {t("submit.failed")} {problems.ofError(open.error, "")}
              </span>
              <Button variant="link" size="sm" disabled={open.isPending || unresolved} onClick={submit}>
                {t("submit.retry")}
              </Button>
              <Button variant="link" size="sm" onClick={() => open.reset()}>
                {t("submit.dismiss")}
              </Button>
            </div>
          ) : null}
          <Button
            variant="primary"
            size="lg"
            type="submit"
            form={formId}
            className="nm-open"
            disabled={unresolved}
            aria-busy={open.isPending || undefined}
          >
            {t("submit.open")}
          </Button>
        </Preview>
      </div>
    </>
  );
}
