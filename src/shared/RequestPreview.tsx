import { useMemo, type ReactNode } from "react";
import { highlightCode } from "@lezer/highlight";
import { consoleLanguage } from "@/core/language";
import { consoleHighlightStyle } from "@/core/editorTheme";
import { formatBytes } from "@/core/text";

/** Longer texts are previewed up to a line break before this; coloring a multi-MB body token by token freezes the window. */
const PREVIEW_LIMIT = 20_000;

/** The color rules are mounted by the console editor, which is always on screen. */
export function RequestPreview({ text, className }: { text: string; className?: string }) {
  const content = useMemo(() => {
    let shown = text;
    if (text.length > PREVIEW_LIMIT) {
      const cut = text.lastIndexOf("\n", PREVIEW_LIMIT);
      shown = text.slice(0, cut > 0 ? cut : PREVIEW_LIMIT);
    }
    const out: ReactNode[] = [];
    highlightCode(
      shown,
      consoleLanguage.parser.parse(shown),
      consoleHighlightStyle,
      (code, classes) =>
        out.push(
          classes ? (
            <span key={out.length} className={classes}>
              {code}
            </span>
          ) : (
            code
          ),
        ),
      () => out.push("\n"),
    );
    if (shown.length < text.length) {
      out.push(
        <span key="more" className="request-preview-more">
          {`\n… ${formatBytes(text.length - shown.length)} more not shown`}
        </span>,
      );
    }
    return out;
  }, [text]);
  return <pre className={className ? `request-preview ${className}` : "request-preview"}>{content}</pre>;
}
