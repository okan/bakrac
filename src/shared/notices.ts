import { create } from "zustand";

const NOTICE_MS = 2200;

interface NoticeState {
  message: string | null;
}

export const useNoticeStore = create<NoticeState>()(() => ({ message: null }));

let timer: ReturnType<typeof setTimeout> | undefined;

export function notify(message: string): void {
  if (useNoticeStore.getState().message === message) return;
  clearTimeout(timer);
  useNoticeStore.setState({ message });
  timer = setTimeout(() => useNoticeStore.setState({ message: null }), NOTICE_MS);
}
