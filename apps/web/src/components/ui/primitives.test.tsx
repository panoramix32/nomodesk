import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { renderWithProviders } from "../../../test/setup/render";
import {
  Button,
  Checkbox,
  DateInput,
  Dialog,
  EmptyState,
  Field,
  Kbd,
  Ledger,
  Notice,
  SectionHead,
  Select,
  Skeleton,
  TextInput,
  ToggleGroup,
  WhoBadge,
} from ".";

describe("Button", () => {
  it("is type=button unless told otherwise and fires onClick", async () => {
    const onClick = vi.fn();
    renderWithProviders(<Button onClick={onClick}>go</Button>);
    const button = screen.getByRole("button", { name: "go" });
    expect(button).toHaveAttribute("type", "button");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("maps variants to the design classes", () => {
    renderWithProviders(
      <Button variant="primary" size="sm">
        save
      </Button>,
    );
    expect(screen.getByRole("button")).toHaveClass("btn", "btn-primary", "btn-sm");
  });
});

describe("Field hint placement", () => {
  it("puts the hint below the control and keeps it as the control's description", () => {
    renderWithProviders(
      <Field label="Tax id" hint="nine digits">
        <TextInput />
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "Tax id" });
    const hint = screen.getByText("nine digits");
    expect(input.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(input).toHaveAccessibleDescription("nine digits");
  });
});

describe("Field", () => {
  it("labels the control and wires hint and error to it", () => {
    renderWithProviders(
      <Field label="Name" hint="as on the ID" error="required here">
        <TextInput />
      </Field>,
    );
    const input = screen.getByLabelText("Name");
    expect(input).toHaveAttribute("aria-invalid", "true");
    const described = input.getAttribute("aria-describedby") ?? "";
    expect(described.split(" ")).toHaveLength(2);
    expect(screen.getByText("as on the ID").id).toBe(described.split(" ")[0]);
    expect(screen.getByRole("alert")).toHaveTextContent("required here");
  });

  it("marks an optional field with the catalogue word", () => {
    renderWithProviders(
      <Field label="Phone" optional>
        <TextInput />
      </Field>,
    );
    expect(screen.getByText(new RegExp(messages.common.optional))).toBeInTheDocument();
  });

  it("labels a select too", () => {
    renderWithProviders(
      <Field label="Kind">
        <Select defaultValue="b">
          <option value="a">A</option>
          <option value="b">B</option>
        </Select>
      </Field>,
    );
    expect(screen.getByLabelText("Kind")).toHaveValue("b");
  });
});

function DateHarness({ onIso }: { onIso: (iso: string | null) => void }) {
  const [value, setValue] = useState("");
  return (
    <>
      <Field label="Date">
        <DateInput
          value={value}
          onValueChange={(iso) => {
            setValue(iso ?? "");
            onIso(iso);
          }}
        />
      </Field>
      <button type="button" onClick={() => setValue("2026-12-14")}>
        set
      </button>
    </>
  );
}

describe("DateInput", () => {
  it("turns a typed Greek date into an ISO date", async () => {
    const onIso = vi.fn();
    renderWithProviders(<DateHarness onIso={onIso} />);
    await userEvent.type(screen.getByLabelText("Date"), "5/3/2026");
    expect(onIso).toHaveBeenLastCalledWith("2026-03-05");
  });

  it("flags a date that does not exist once the field is left", async () => {
    renderWithProviders(<DateHarness onIso={() => {}} />);
    const input = screen.getByLabelText("Date");
    await userEvent.type(input, "31/02/2026");
    expect(input).not.toHaveAttribute("aria-invalid");
    await userEvent.tab();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(messages.common.date.invalid)).toBeInTheDocument();
  });

  it("shows an outside change of the value in the Greek format", async () => {
    renderWithProviders(<DateHarness onIso={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "set" }));
    expect(screen.getByLabelText("Date")).toHaveValue("14/12/2026");
  });
});

describe("Checkbox", () => {
  it("toggles through its label", async () => {
    renderWithProviders(<Checkbox label="Billable" />);
    const box = screen.getByLabelText("Billable");
    expect(box).not.toBeChecked();
    await userEvent.click(screen.getByText("Billable"));
    expect(box).toBeChecked();
  });
});

describe("ToggleGroup", () => {
  it("marks the chosen option as pressed and reports a change", async () => {
    const onChange = vi.fn();
    renderWithProviders(
      <ToggleGroup
        label="Scope"
        value="me"
        onChange={onChange}
        options={[
          { value: "me", label: "Mine" },
          { value: "all", label: "All" },
        ]}
      />,
    );
    expect(screen.getByRole("button", { name: "Mine" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("group", { name: "Scope" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "All" }));
    expect(onChange).toHaveBeenCalledWith("all");
  });
});

describe("display primitives", () => {
  it("renders a section head with its count", () => {
    renderWithProviders(<SectionHead count={3}>Overdue</SectionHead>);
    expect(screen.getByRole("heading", { level: 2, name: /Overdue/ })).toHaveTextContent("Overdue3");
  });

  it("renders a ledger with a caption, head, rows and foot", () => {
    renderWithProviders(
      <Ledger
        caption="Hours"
        head={
          <tr>
            <th>Day</th>
          </tr>
        }
        foot={
          <tr>
            <td>Total</td>
          </tr>
        }
      >
        <tr>
          <td>Monday</td>
        </tr>
      </Ledger>,
    );
    expect(screen.getByRole("table", { name: "Hours" })).toBeInTheDocument();
    expect(screen.getByText("Total")).toBeInTheDocument();
  });

  it("renders notice, empty state, keycap and badge", () => {
    renderWithProviders(
      <>
        <Notice role="alert">careful</Notice>
        <EmptyState action={<button type="button">add</button>}>no rows</EmptyState>
        <Kbd>/</Kbd>
        <WhoBadge initials="AB" name="Anna B" />
      </>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("careful");
    expect(screen.getByText("no rows")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "add" })).toBeInTheDocument();
    expect(screen.getByText("/").tagName).toBe("KBD");
    expect(screen.getByRole("img", { name: "Anna B" })).toBeInTheDocument();
  });

  it("renders a busy skeleton with a hidden loading word", () => {
    renderWithProviders(<Skeleton lines={2} />);
    const skeleton = screen.getByTestId("skeleton");
    expect(skeleton).toHaveAttribute("aria-busy", "true");
    expect(skeleton).toHaveTextContent(messages.common.loading);
  });
});

function DialogHarness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        open
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Edit" footer={<button type="button">ok</button>}>
        <input aria-label="inside" />
      </Dialog>
    </>
  );
}

describe("Dialog", () => {
  it("keeps the footer outside the scrolling body, so its buttons stay in view when the content is long", async () => {
    renderWithProviders(<DialogHarness />);
    await userEvent.click(screen.getByRole("button", { name: "open" }));
    const dialog = screen.getByRole("dialog", { name: "Edit" });
    const body = dialog.querySelector(".dialog-body");
    const foot = dialog.querySelector(".dialog-foot");
    expect(body?.contains(screen.getByLabelText("inside"))).toBe(true);
    expect(foot?.contains(screen.getByRole("button", { name: "ok" }))).toBe(true);
    expect(body?.contains(foot as Node)).toBe(false);
  });

  it("is a named modal, traps Tab, closes on Escape and gives focus back", async () => {
    renderWithProviders(<DialogHarness />);
    const opener = screen.getByRole("button", { name: "open" });
    await userEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Edit" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(opener.closest("[inert]") ?? (opener.parentElement as HTMLElement).inert).toBeTruthy();

    // Focus starts on the first control (the close button), and Tab wraps from the last control back to it.
    const close = screen.getByRole("button", { name: messages.common.dialog.close });
    expect(close).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByLabelText("inside")).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "ok" })).toHaveFocus();
    await userEvent.tab();
    expect(close).toHaveFocus();

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
  });
});
