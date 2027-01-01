import { useEffect, useRef, useState } from "react";
import { formatHitDocument, type HitsTableModel } from "./hits";

interface Props {
  table: HitsTableModel;
}

export function HitsTable({ table }: Props) {
  const tableRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<string | null>(table.rows[0]?.key ?? null);
  const selected = table.rows.some((r) => r.key === chosen) ? chosen : (table.rows[0]?.key ?? null);
  const row = table.rows.find((r) => r.key === selected) ?? null;

  useEffect(() => {
    if (tableRef.current) {
      tableRef.current.scrollTop = 0;
      tableRef.current.scrollLeft = 0;
    }
  }, [table]);

  useEffect(() => {
    if (detailRef.current) {
      detailRef.current.scrollTop = 0;
      detailRef.current.scrollLeft = 0;
    }
  }, [row]);

  return (
    <div className="hits-view">
      <div className="hits-table-wrap" ref={tableRef}>
        <table className="hits-table">
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th key={column}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.length === 0 && (
              <tr>
                <td className="hits-empty" colSpan={table.columns.length}>
                  No hits.
                </td>
              </tr>
            )}
            {table.rows.map((hit) => (
              <tr
                key={hit.key}
                className={hit.key === selected ? "selected" : undefined}
                onClick={() => setChosen(hit.key)}
              >
                {table.columns.map((column) => (
                  <td key={column}>
                    {column === "_index"
                      ? hit.index
                      : column === "_id"
                        ? hit.id
                        : column === "_score"
                          ? hit.score
                          : (hit.cells[column] ?? "")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {row && (
        <div className="hit-detail" ref={detailRef}>
          <div className="hit-detail-title">
            {row.index}/{row.id}
          </div>
          <pre>{formatHitDocument(row.document)}</pre>
        </div>
      )}
    </div>
  );
}
