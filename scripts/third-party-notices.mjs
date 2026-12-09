#!/usr/bin/env node
// Writes THIRD-PARTY-NOTICES.txt: the license and copyright notices of every
// npm package bundled into the frontend and every Rust crate compiled into the
// binary. The MIT, BSD and Apache licenses ask for these notices to travel
// with binary copies, so the release build ships the file inside the app.
//
// Usage: pnpm notices (needs `pnpm install` to have run, and cargo on PATH).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The only platform Bakrac ships for; crates for other platforms are left out. */
const TARGET = "aarch64-apple-darwin";
const CRATES_IO = "registry+https://github.com/rust-lang/crates.io-index";
const LICENSE_FILE = /^(licen[sc]e|copying|copyright|notice|unlicense)/i;
const LICENSE_DIR = /^licen[sc]es?$/i;
const RULE = "=".repeat(80);
const THIN_RULE = "-".repeat(80);

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function byName(a, b) {
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  if (a.version === b.version) return 0;
  return a.version < b.version ? -1 : 1;
}

/** `.spdx` files are left out: machine-readable metadata, not license text. */
function licenseTexts(dir, extraFile) {
  // A dangling symlink has no stat; it is neither a file nor a directory.
  const stat = (path) => statSync(path, { throwIfNoEntry: false });
  const files = [];
  for (const entry of readdirSync(dir).sort()) {
    const full = join(dir, entry);
    if (LICENSE_DIR.test(entry) && stat(full)?.isDirectory()) {
      for (const inner of readdirSync(full).sort()) {
        if (stat(join(full, inner))?.isFile()) files.push(join(entry, inner));
      }
    } else if (LICENSE_FILE.test(entry) && stat(full)?.isFile()) {
      files.push(entry);
    }
  }
  if (extraFile && !files.includes(extraFile) && existsSync(join(dir, extraFile))) files.push(extraFile);
  return files
    .filter((file) => !file.toLowerCase().endsWith(".spdx"))
    .map((file) => ({ file, text: readFileSync(join(dir, file), "utf8") }));
}

/** The npm `license` field in its current and its two legacy shapes. */
function npmLicense(manifest) {
  const { license, licenses } = manifest;
  if (typeof license === "string") return license;
  if (license && typeof license.type === "string") return license.type;
  if (Array.isArray(licenses)) return licenses.map((l) => l.type).join(" OR ");
  return "UNKNOWN";
}

function findPackage(from, name) {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    if (dirname(dir) === dir) return null;
  }
}

/**
 * Only `dependencies` and what they depend on: devDependencies are build and test
 * tools and never reach the app.
 */
export function collectNpm(rootDir) {
  const found = new Map();
  const visit = (dir) => {
    const manifest = readJson(join(dir, "package.json"));
    const key = `${manifest.name}@${manifest.version}`;
    if (found.has(key)) return;
    found.set(key, {
      ecosystem: "npm",
      name: manifest.name,
      version: manifest.version,
      license: npmLicense(manifest),
      source: `https://www.npmjs.com/package/${manifest.name}/v/${manifest.version}`,
      texts: licenseTexts(dir),
    });
    visitDependencies(dir, manifest, visit);
  };
  visitDependencies(realpathSync(rootDir), readJson(join(rootDir, "package.json")), visit);
  return [...found.values()].sort(byName);
}

function visitDependencies(dir, manifest, visit) {
  const required = Object.keys(manifest.dependencies ?? {});
  // Optional and peer dependencies are only bundled when they are installed.
  const optional = Object.keys({ ...manifest.optionalDependencies, ...manifest.peerDependencies });
  for (const name of new Set([...required, ...optional])) {
    const depDir = findPackage(dir, name);
    if (depDir) visit(depDir);
    else if (required.includes(name)) {
      throw new Error(`${name} (needed by ${manifest.name}) is not installed; run pnpm install`);
    }
  }
}

/** Normal and build dependencies only: dev-dependencies only exist in tests. */
export function collectCargo(metadata) {
  const packages = new Map(metadata.packages.map((p) => [p.id, p]));
  const nodes = new Map(metadata.resolve.nodes.map((n) => [n.id, n]));
  const own = new Set(metadata.workspace_members);
  const reached = new Set(own);
  const queue = [...own];
  while (queue.length > 0) {
    for (const dep of nodes.get(queue.pop())?.deps ?? []) {
      const devOnly = dep.dep_kinds?.length > 0 && dep.dep_kinds.every((k) => k.kind === "dev");
      if (devOnly || reached.has(dep.pkg)) continue;
      reached.add(dep.pkg);
      queue.push(dep.pkg);
    }
  }
  return [...reached]
    .filter((id) => !own.has(id))
    .map((id) => {
      const pkg = packages.get(id);
      return {
        ecosystem: "cargo",
        name: pkg.name,
        version: pkg.version,
        license: pkg.license ?? (pkg.license_file ? `see ${pkg.license_file}` : "UNKNOWN"),
        source:
          pkg.source === CRATES_IO
            ? `https://crates.io/crates/${pkg.name}/${pkg.version}`
            : (pkg.repository ?? pkg.source ?? "UNKNOWN"),
        texts: licenseTexts(dirname(pkg.manifest_path), pkg.license_file),
      };
    })
    .sort(byName);
}

function normalize(text) {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}

export function withoutText(packages) {
  return packages.filter((p) => p.texts.length === 0);
}

export function render(appName, packages) {
  const groups = new Map();
  for (const pkg of packages) {
    for (const { file, text } of pkg.texts) {
      const body = normalize(text);
      const key = createHash("sha256").update(body).digest("hex");
      if (!groups.has(key)) groups.set(key, { body, users: [] });
      groups.get(key).users.push(`${pkg.name} ${pkg.version} (${file})`);
    }
  }

  const out = [
    "THIRD-PARTY NOTICES",
    "",
    `${appName} is built from the third-party software listed below. Each package`,
    "belongs to its copyright holders and is used under the license named beside",
    "it. The license texts follow the package list.",
    "",
    "The source code of every package, including those under the Mozilla Public",
    "License 2.0, is available at the address given beside it.",
    "",
  ];
  for (const [ecosystem, title] of [
    ["npm", "npm packages"],
    ["cargo", "Rust crates"],
  ]) {
    const list = packages.filter((p) => p.ecosystem === ecosystem);
    out.push(RULE, `${title} (${list.length})`, RULE, "");
    for (const pkg of list) {
      out.push(`${pkg.name} ${pkg.version}`, `    License: ${pkg.license}`, `    Source:  ${pkg.source}`);
      if (pkg.texts.length === 0) out.push("    The package ships no license text; see its source.");
      out.push("");
    }
  }

  out.push(RULE, "License texts", RULE, "");
  const ordered = [...groups.values()].sort(
    (a, b) => b.users.length - a.users.length || (a.users[0] < b.users[0] ? -1 : 1),
  );
  for (const { body, users } of ordered) {
    out.push(THIN_RULE, "Applies to:", ...users.map((u) => `  ${u}`), THIN_RULE, "", body, "");
  }
  return out.join("\n");
}

function cargoMetadata(manifestPath) {
  const args = [
    "metadata",
    "--format-version",
    "1",
    "--locked",
    "--filter-platform",
    TARGET,
    "--manifest-path",
    manifestPath,
  ];
  try {
    const stdout = execFileSync("cargo", args, {
      encoding: "utf8",
      maxBuffer: 512 * 1024 * 1024,
      stdio: ["ignore", "pipe", "inherit"],
    });
    return JSON.parse(stdout);
  } catch (error) {
    if (error.code === "ENOENT")
      throw new Error("cargo was not found on PATH; install Rust to list the crates", { cause: error });
    throw error;
  }
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const appName = readJson(join(root, "src-tauri", "tauri.conf.json")).productName;
  const packages = [...collectNpm(root), ...collectCargo(cargoMetadata(join(root, "src-tauri", "Cargo.toml")))];
  const out = join(root, "THIRD-PARTY-NOTICES.txt");
  writeFileSync(out, render(appName, packages));

  const count = (ecosystem) => packages.filter((p) => p.ecosystem === ecosystem).length;
  console.log(`notices: wrote ${out} (${count("npm")} npm packages, ${count("cargo")} crates)`);
  const missing = withoutText(packages);
  if (missing.length > 0) {
    console.warn(`notices: ${missing.length} packages ship no license text and are listed by name and license only:`);
    for (const pkg of missing) console.warn(`  ${pkg.ecosystem} ${pkg.name} ${pkg.version} (${pkg.license})`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    main();
  } catch (error) {
    console.error(`notices: ${error.message}`);
    process.exit(1);
  }
}
