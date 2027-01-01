import type { OutputBlock } from "@/features/run";

export interface EditorTab {
  id: string;
  title: string;
  /** When true, the tab keeps the name the user gave it. */
  titleLocked: boolean;
  content: string;
}

export type TabResults = Record<string, OutputBlock[]>;
