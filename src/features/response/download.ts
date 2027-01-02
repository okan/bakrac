import type { OutputBlock } from "@/features/run";
import { blockHeader } from "./output";

interface DownloadPayload {
  filename: string;
  contentType: "application/json" | "text/plain";
  body: string;
}

/** A file name from the request path, excluding query parameters. */
export function responseFileName(
  path: string | undefined,
  at = new Date(),
  extension: "json" | "txt" = "json",
): string {
  const stamp = [
    at.getFullYear(),
    String(at.getMonth() + 1).padStart(2, "0"),
    String(at.getDate()).padStart(2, "0"),
    "-",
    String(at.getHours()).padStart(2, "0"),
    String(at.getMinutes()).padStart(2, "0"),
    String(at.getSeconds()).padStart(2, "0"),
  ].join("");
  const slug = (path ?? "response")
    .split(/[?#]/, 1)[0]
    .replace(/^\//, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "response"}-${stamp}.${extension}`;
}

export function canDownload(blocks: OutputBlock[]): boolean {
  return blocks.some((block) => block.response?.body);
}

/** Preserve the server's text. Parsing JSON can round 64-bit integers. */
export function responseDownload(blocks: OutputBlock[], at = new Date()): DownloadPayload | null {
  if (!canDownload(blocks)) return null;
  const [first] = blocks;
  if (blocks.length === 1 && first.response) {
    const { contentType, body } = first.response;
    const mime = contentType.split(";", 1)[0].trim().toLowerCase();
    const json = mime.endsWith("/json") || mime.endsWith("+json") || (!mime && /^\s*[{[]/.test(body));
    return {
      filename: responseFileName(first.path, at, json ? "json" : "txt"),
      contentType: json ? "application/json" : "text/plain",
      body,
    };
  }
  return {
    filename: responseFileName(undefined, at, "txt"),
    contentType: "text/plain",
    body: blocks.map((b) => `${blockHeader(b)}\n${b.response?.body ?? b.error ?? ""}`).join("\n\n"),
  };
}

export function downloadInBrowser({ filename, contentType, body }: DownloadPayload) {
  const url = URL.createObjectURL(new Blob([body], { type: contentType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
