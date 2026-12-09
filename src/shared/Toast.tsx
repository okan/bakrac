import { useNoticeStore } from "./notices";

export function Toast() {
  const message = useNoticeStore((s) => s.message);
  return message ? <div className="toast">{message}</div> : null;
}
