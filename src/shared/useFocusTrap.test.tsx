// @vitest-environment jsdom
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useFocusTrap } from "./useFocusTrap";

function Dialog({ children }: { children: ReactNode }) {
  const ref = useFocusTrap<HTMLDivElement>();
  return (
    <div ref={ref} role="dialog" aria-label="Sample" tabIndex={-1}>
      {children}
    </div>
  );
}

/** A dialog between two controls of the page behind it, as the top bar and the editor are in the app. */
function Page({ children, backdropCloses }: { children: ReactNode; backdropCloses: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      {open && (
        <div
          data-testid="backdrop"
          role="presentation"
          // Flushed at once, as React does for a press outside of tests: the dialog is gone before the event has finished.
          onMouseDown={(e) => backdropCloses && e.target === e.currentTarget && flushSync(() => setOpen(false))}
        >
          <Dialog>
            {children}
            <button onClick={() => setOpen(false)}>Close</button>
          </Dialog>
        </div>
      )}
      <button>Behind</button>
    </>
  );
}

async function open(children: ReactNode, backdropCloses = false) {
  const user = userEvent.setup();
  render(<Page backdropCloses={backdropCloses}>{children}</Page>);
  await user.click(button("Open"));
  return user;
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const focused = () => document.activeElement;

describe("useFocusTrap", () => {
  it("moves focus into the dialog when it opens", async () => {
    await open(<button>One</button>);
    expect(focused()).toBe(screen.getByRole("dialog"));
  });

  it("walks forward and wraps from the last stop to the first", async () => {
    const user = await open(<button>One</button>);
    await user.tab();
    expect(focused()).toBe(button("One"));
    await user.tab();
    expect(focused()).toBe(button("Close"));
    await user.tab();
    expect(focused()).toBe(button("One"));
  });

  it("walks backward and wraps from the first stop to the last", async () => {
    const user = await open(<button>One</button>);
    await user.tab({ shift: true });
    expect(focused()).toBe(button("Close"));
    await user.tab({ shift: true });
    expect(focused()).toBe(button("One"));
    await user.tab({ shift: true });
    expect(focused()).toBe(button("Close"));
  });

  it.each([
    { shift: false, lands: "One" },
    { shift: true, lands: "Close" },
  ])("brings focus back from the page behind (shift: $shift)", async ({ shift, lands }) => {
    const user = await open(<button>One</button>);
    button("Behind").focus();
    await user.tab({ shift });
    expect(focused()).toBe(button(lands));
  });

  it.each([
    ["a disabled control", <button disabled>Skipped</button>],
    ["a control taken out of the tab order", <button tabIndex={-1}>Skipped</button>],
    [
      "an inert part",
      <div inert>
        <button>Skipped</button>
      </div>,
    ],
    [
      "a hidden part",
      <div hidden>
        <button>Skipped</button>
      </div>,
    ],
  ])("passes over %s", async (_, skipped) => {
    const user = await open(
      <>
        <button>One</button>
        {skipped}
      </>,
    );
    button("One").focus();
    await user.tab();
    expect(focused()).toBe(button("Close"));
    await user.tab({ shift: true });
    expect(focused()).toBe(button("One"));
  });

  const radios = (chosen?: string) =>
    ["Low", "Mid", "High"].map((level) => (
      <label key={level}>
        <input type="radio" name="level" defaultChecked={level === chosen} />
        {level}
      </label>
    ));

  it("stops once at a radio group, on its checked button", async () => {
    const user = await open(
      <>
        <button>One</button>
        {radios("Mid")}
      </>,
    );
    button("One").focus();
    await user.tab();
    expect(focused()).toBe(screen.getByRole("radio", { name: "Mid" }));
    await user.tab();
    expect(focused()).toBe(button("Close"));
    await user.tab({ shift: true });
    expect(focused()).toBe(screen.getByRole("radio", { name: "Mid" }));
    await user.tab({ shift: true });
    expect(focused()).toBe(button("One"));
  });

  it("can still reach a radio group in which nothing is checked", async () => {
    const user = await open(radios());
    await user.tab();
    expect(focused()).toBe(screen.getByRole("radio", { name: "Low" }));
  });

  it("stops at the summary of a disclosure", async () => {
    const user = await open(
      <details>
        <summary>More</summary>
      </details>,
    );
    await user.tab();
    expect(focused()).toBe(screen.getByText("More"));
  });

  it("selects the text of a field it enters, as Tab does", async () => {
    const user = await open(<input aria-label="Name" defaultValue="orders" />);
    await user.tab();
    const name = screen.getByLabelText<HTMLInputElement>("Name");
    expect(focused()).toBe(name);
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, "orders".length]);
  });

  it("returns focus to what opened the dialog", async () => {
    const user = await open(<button>One</button>);
    await user.click(button("Close"));
    expect(focused()).toBe(button("Open"));
  });

  it("returns focus to the opener when nothing in the dialog held it", async () => {
    await open(<button>One</button>);
    screen.getByRole("dialog").blur();
    expect(focused()).toBe(document.body);
    fireEvent.click(button("Close"));
    expect(focused()).toBe(button("Open"));
  });

  it("leaves focus where closing the dialog sent it", async () => {
    const user = await open(<button>One</button>);
    const returned = vi.fn();
    button("Open").addEventListener("focus", returned);
    button("Close").addEventListener("click", () => button("Behind").focus());
    await user.click(button("Close"));
    expect(focused()).toBe(button("Behind"));
    // React itself puts focus back on what held it before the dialog went; the opener must not get it in between.
    expect(returned).not.toHaveBeenCalled();
  });

  it("leaves Tab to a control that uses it", async () => {
    const user = await open(<input aria-label="Code" onKeyDown={(e) => e.key === "Tab" && e.preventDefault()} />);
    const code = screen.getByLabelText("Code");
    code.focus();
    await user.tab();
    expect(focused()).toBe(code);
  });

  it("keeps focus when the backdrop is pressed", async () => {
    const user = await open(<button>One</button>);
    button("One").focus();
    await user.click(screen.getByTestId("backdrop"));
    expect(focused()).toBe(button("One"));
  });

  it("returns focus to the opener when a press on the backdrop closes the dialog", async () => {
    const user = await open(<button>One</button>, true);
    button("One").focus();
    await user.click(screen.getByTestId("backdrop"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(focused()).toBe(button("Open"));
  });

  it("starts where the dialog itself puts focus", async () => {
    function FocusedField() {
      const ref = useRef<HTMLInputElement>(null);
      useEffect(() => ref.current?.focus(), []);
      return <input ref={ref} aria-label="Name" />;
    }
    await open(<FocusedField />);
    expect(focused()).toBe(screen.getByLabelText("Name"));
  });
});
