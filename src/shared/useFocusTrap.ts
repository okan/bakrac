import { useLayoutEffect, useRef } from "react";

const FOCUSABLE = "a[href], button, input, select, textarea, summary, [tabindex]";

const isRadio = (el: Element): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === "radio";

function tabStops(dialog: HTMLElement) {
  const reachable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert], [hidden]"),
  );
  // A radio group is one stop, on its checked button. With nothing checked, its buttons all stay reachable.
  const checked = reachable.filter(isRadio).filter((radio) => radio.checked);
  return reachable.filter(
    (el) => !isRadio(el) || el.checked || !checked.some((c) => c.name === el.name && c.form === el.form),
  );
}

/** The stop Tab leads to. Focus that has left the dialog re-enters at the end it would have come in by. */
function nextStop(dialog: HTMLElement, back: boolean): HTMLElement | undefined {
  const stops = tabStops(dialog);
  const from = document.activeElement;
  const side = back ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  const ahead = from && dialog.contains(from) ? stops.filter((s) => from.compareDocumentPosition(s) & side) : [];
  return back ? (ahead[ahead.length - 1] ?? stops[stops.length - 1]) : (ahead[0] ?? stops[0]);
}

/**
 * Keeps keyboard focus inside a modal dialog for as long as it is mounted, and hands it back afterwards.
 * Put the returned ref on the dialog element, which needs `tabIndex={-1}` to hold focus itself.
 *
 * Every Tab is answered here instead of only the wrap at the ends: whether WebKit's own order stops at buttons
 * depends on a preference of the web view and on the Option key, so its last stop is not always the dialog's.
 * The app shows one dialog at a time, so there is no order among several traps.
 */
export function useFocusTrap<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  // A layout effect, so that it runs before the effects in which a dialog focuses its own first field.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement;
    dialog.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.defaultPrevented) return;
      e.preventDefault();
      const next = nextStop(dialog, e.shiftKey);
      next?.focus();
      // Tab selects the text of the field it enters; focus() alone does not.
      if (next instanceof HTMLInputElement) next.select();
    };
    // The default action of a press on the backdrop would move focus to the page.
    const onMouseDown = (e: MouseEvent) => {
      if (!dialog.contains(e.target as Node)) e.preventDefault();
    };
    document.addEventListener("keydown", onKeyDown);
    // Capturing: a press that closes the dialog removes this listener before the event would bubble up to it.
    document.addEventListener("mousedown", onMouseDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown, true);
      const focused = document.activeElement;
      // Closing may have sent focus somewhere on purpose; only focus that would be lost goes back.
      const lost = focused === document.body || dialog.contains(focused);
      if (lost && opener instanceof HTMLElement) opener.focus();
    };
  }, []);
  return ref;
}
