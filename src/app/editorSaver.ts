import { makeDebouncedSaver } from "@/platform/storage";

export const editorSaver = makeDebouncedSaver<string>("editorContent");
