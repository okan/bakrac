import { RangeSetBuilder, StateEffect } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  hoverTooltip,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { placeholderPattern, type VariableValues } from "@/core/placeholders";

/** Dispatch this effect when variable values change so decorations refresh. */
export const variablesChanged = StateEffect.define<null>();

const definedMark = Decoration.mark({ class: "cm-variable" });
const undefinedMark = Decoration.mark({ class: "cm-variable cm-variable-undefined" });

interface Placeholder {
  from: number;
  to: number;
  name: string;
  /** `$${name}`: sent as literal text, not substituted. */
  literal: boolean;
}

/** Placeholders on one line, skipping whole-line `#` / `//` comments like the request parser does. */
function placeholdersInLine(text: string, lineFrom: number): Placeholder[] {
  const trimmed = text.trimStart();
  if (trimmed.startsWith("#") || trimmed.startsWith("//")) return [];
  const out: Placeholder[] = [];
  for (const m of text.matchAll(placeholderPattern())) {
    const literal = m.index > 0 && text[m.index - 1] === "$";
    const from = lineFrom + m.index - (literal ? 1 : 0);
    out.push({ from, to: lineFrom + m.index + m[0].length, name: m[1], literal });
  }
  return out;
}

export function variablesExtension(getValues: () => VariableValues) {
  const highlighter = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }
      update(u: ViewUpdate) {
        const changed = u.transactions.some((tr) => tr.effects.some((e) => e.is(variablesChanged)));
        if (u.docChanged || u.viewportChanged || changed) this.decorations = this.build(u.view);
      }
      build(view: EditorView) {
        const values = getValues();
        const builder = new RangeSetBuilder<Decoration>();
        const doc = view.state.doc;
        for (const { from, to } of view.visibleRanges) {
          for (let pos = from; pos <= to;) {
            const line = doc.lineAt(pos);
            for (const p of placeholdersInLine(line.text, line.from)) {
              if (p.literal) continue;
              builder.add(p.from, p.to, values.has(p.name) ? definedMark : undefinedMark);
            }
            pos = line.to + 1;
          }
        }
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations },
  );

  const hover = hoverTooltip((view, pos) => {
    const line = view.state.doc.lineAt(pos);
    for (const p of placeholdersInLine(line.text, line.from)) {
      if (pos < p.from || pos > p.to) continue;
      const value = p.literal ? undefined : getValues().get(p.name);
      return {
        pos: p.from,
        end: p.to,
        above: true,
        create: () => {
          const dom = document.createElement("div");
          dom.className = "cm-variable-tooltip";
          if (p.literal) {
            dom.textContent = `Sent as the literal text \${${p.name}}`;
            return { dom };
          }
          const name = document.createElement("span");
          name.className = "name";
          name.textContent = p.name;
          const val = document.createElement("span");
          val.className = value === undefined ? "value missing" : "value";
          val.textContent = value === undefined ? "not defined" : value;
          dom.append(name, " = ", val);
          return { dom };
        },
      };
    }
    return null;
  });

  return [highlighter, hover];
}
