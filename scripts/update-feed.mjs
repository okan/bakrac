#!/usr/bin/env node
// Writes latest.json, the file the app's updater reads from the newest GitHub
// release: the version on offer, where its archive is, and the signature the
// app checks the download against before it installs anything.
//
// Usage: node scripts/update-feed.mjs <archive.sig> <latest.json>
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The only platform Bakrac ships for, as the updater names it. */
const PLATFORM = "darwin-aarch64";
/** What the build calls the archive of the app; the release keeps that name. */
const ARCHIVE = "Bakrac.app.tar.gz";
const FEED = "latest.json";
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** package.json writes the repository as a git address. */
const pageOf = (repository) => repository.replace(/\.git$/, "");

/** GitHub serves this from the newest published release, so publishing the draft is what offers the update. */
export function feedUrl(repository) {
  return `${pageOf(repository)}/releases/latest/download/${FEED}`;
}

export function feed({ version, repository, signature, date }) {
  if (!VERSION.test(version)) throw new Error(`"${version}" is not a version`);
  if (!signature.trim()) throw new Error("the signature of the archive is empty");
  const releases = `${pageOf(repository)}/releases`;
  return {
    version,
    notes: `${releases}/tag/v${version}`,
    pub_date: date.toISOString(),
    platforms: {
      [PLATFORM]: {
        signature: signature.trim(),
        url: `${releases}/download/v${version}/${ARCHIVE}`,
      },
    },
  };
}

function main() {
  const [signatureFile, out] = process.argv.slice(2);
  if (!signatureFile || !out) throw new Error("usage: update-feed.mjs <archive.sig> <latest.json>");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const content = feed({
    version: readJson(join(root, "src-tauri", "tauri.conf.json")).version,
    repository: readJson(join(root, "package.json")).repository.url,
    signature: readFileSync(signatureFile, "utf8"),
    date: new Date(),
  });
  writeFileSync(out, `${JSON.stringify(content, null, 2)}\n`);
  console.log(`update feed: wrote ${out} (version ${content.version})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    main();
  } catch (error) {
    console.error(`update feed: ${error.message}`);
    process.exit(1);
  }
}
