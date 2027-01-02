import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { stringifyJson } from "@/core/jsonValue";
import { hitColumns, hitRows, MAX_SOURCE_COLUMNS, PAGE_SIZE } from "./hits";

interface Props {
  hits: unknown[];
  visible: boolean;
}

/** Restore the scroll offset when the same page or detail is shown again. */
function useScrollPosition(visible: boolean, hits: unknown[], index: number) {
  const ref = useRef<HTMLDivElement>(null);
  const saved = useRef({ top: 0, left: 0 });
  useLayoutEffect(() => {
    saved.current = { top: 0, left: 0 };
  }, [hits, index]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!visible || !el) return;
    el.scrollTop = saved.current.top;
    el.scrollLeft = saved.current.left;
    // Detached elements can already report zero when the cleanup runs.
    const save = () => {
      saved.current = { top: el.scrollTop, left: el.scrollLeft };
    };
    el.addEventListener("scroll", save);
    return () => el.removeEventListener("scroll", save);
  }, [visible, hits, index]);
  return ref;
}

const HitCells = memo(function HitCells({ cells, columns }: { cells: string[]; columns: string[] }) {
  return cells.map((value, i) => <td key={columns[i]}>{value}</td>);
});

export const HitsTable = memo(function HitsTable({ hits, visible }: Props) {
  const [selection, setSelection] = useState({ hits, index: 0 });
  const index = selection.hits === hits ? selection.index : 0;
  const start = Math.floor(index / PAGE_SIZE) * PAGE_SIZE;
  const tableRef = useScrollPosition(visible, hits, start);
  const detailRef = useScrollPosition(visible, hits, index);
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);
  const focusRow = useRef<number | null>(null);
  const model = useMemo(() => (visible ? hitColumns(hits) : null), [hits, visible]);
  const rows = useMemo(() => (model ? hitRows(hits, model.columns, start) : []), [hits, model, start]);

  if (selection.hits !== hits) setSelection({ hits, index: 0 });
  useLayoutEffect(() => {
    if (focusRow.current === null) return;
    const next = focusRow.current;
    focusRow.current = null;
    rowRefs.current[next - start]?.focus();
  }, [index, start]);
  if (!model) return null;
  const row = rows[index - start];
  const end = start + rows.length;
  const select = (index: number) => setSelection({ hits, index });
  const move = (next: number) => {
    if (next < start || next >= end) return;
    focusRow.current = next;
    select(next);
  };

  return (
    <div className="hits-view">
      {(hits.length > PAGE_SIZE || model.limited) && (
        <div className="hits-controls">
          {hits.length > PAGE_SIZE && (
            <>
              <span aria-live="polite">
                {start + 1}–{end} of {hits.length}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                aria-label="Previous page"
                disabled={start === 0}
                onClick={() => select(start - PAGE_SIZE)}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-sm"
                aria-label="Next page"
                disabled={end === hits.length}
                onClick={() => select(end)}
              >
                Next
              </button>
            </>
          )}
          {model.limited && <span>First {MAX_SOURCE_COLUMNS} source fields shown. Select a row for all fields.</span>}
        </div>
      )}
      <div className="hits-table-wrap" ref={tableRef}>
        <table className="hits-table">
          <thead>
            <tr>
              {model.columns.map((column) => (
                <th scope="col" key={column}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td className="hits-empty" colSpan={model.columns.length}>
                  No hits.
                </td>
              </tr>
            )}
            {rows.map((hit) => (
              <tr
                key={hit.index}
                ref={(el) => {
                  rowRefs.current[hit.index - start] = el;
                }}
                className={hit.index === index ? "selected" : undefined}
                tabIndex={hit.index === index ? 0 : -1}
                aria-selected={hit.index === index}
                onClick={() => select(hit.index)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    select(hit.index);
                    return;
                  }
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    move(hit.index + 1);
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    move(hit.index - 1);
                  }
                }}
              >
                <HitCells cells={hit.cells} columns={model.columns} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {row && (
        <div className="hit-detail" ref={detailRef}>
          <div className="hit-detail-title">
            {row.cells[0]}/{row.cells[1]}
          </div>
          <pre>{stringifyJson(row.document, 2)}</pre>
        </div>
      )}
    </div>
  );
});
