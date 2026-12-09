import { useEffect, useId, useRef } from "react";

interface Props {
  message: string;
  detail?: string;
  cancelLabel: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}

/** A question asked in place of the action row, so no second window opens over the dialog. */
export function ConfirmBar(p: Props) {
  const messageId = useId();
  const detailId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  return (
    <div
      className="form-actions confirm-bar"
      role="alertdialog"
      aria-labelledby={messageId}
      aria-describedby={p.detail ? detailId : undefined}
    >
      <div className="confirm-text">
        <div id={messageId} className="confirm-message">
          {p.message}
        </div>
        {p.detail && (
          <div id={detailId} className="hint">
            {p.detail}
          </div>
        )}
      </div>
      <button ref={cancelRef} type="button" className="btn" onClick={p.onCancel}>
        {p.cancelLabel}
      </button>
      <button type="button" className="btn btn-danger-solid" onClick={p.onConfirm}>
        {p.confirmLabel}
      </button>
    </div>
  );
}
