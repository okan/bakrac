import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { collectCargo, collectNpm, render, withoutText } from "./third-party-notices.mjs";

const APACHE = "Apache License\nVersion 2.0\n\nTERMS AND CONDITIONS";
const CRATES_IO = "registry+https://github.com/rust-lang/crates.io-index";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "bakrac-notices-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(path: string, content: string | object) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
}

function crate(name: string, fields: object, files: Record<string, string>) {
  for (const [file, text] of Object.entries(files)) write(`registry/${name}/${file}`, text);
  return {
    id: name,
    name,
    version: "1.0.0",
    source: CRATES_IO,
    manifest_path: join(root, "registry", name, "Cargo.toml"),
    ...fields,
  };
}

function dep(pkg: string, kind: string | null) {
  return { pkg, dep_kinds: [{ kind, target: null }] };
}

function cargoMetadata() {
  return {
    workspace_members: ["app"],
    packages: [
      crate("app", { source: null, license: "MIT" }, { LICENSE: "app license" }),
      crate(
        "linked",
        { license: "MIT OR Apache-2.0" },
        { "LICENSE-MIT": "MIT, linked authors", "LICENSE-APACHE": APACHE },
      ),
      crate("build-helper", { license: "Apache-2.0" }, { "LICENSE-APACHE": APACHE.replaceAll("\n", "\r\n") + "\r\n" }),
      crate("test-only", { license: "MIT" }, { LICENSE: "MIT, test authors" }),
      crate(
        "from-git",
        {
          source: "git+https://example.com/from-git",
          repository: "https://example.com/from-git",
          license: null,
          license_file: "LEGAL.txt",
        },
        { "LEGAL.txt": "custom terms" },
      ),
    ],
    resolve: {
      nodes: [
        { id: "app", deps: [dep("linked", null), dep("build-helper", "build"), dep("test-only", "dev")] },
        { id: "linked", deps: [dep("from-git", null)] },
        { id: "build-helper", deps: [] },
        { id: "test-only", deps: [] },
        { id: "from-git", deps: [] },
      ],
    },
  };
}

describe("third-party notices", () => {
  it("lists the installed runtime npm packages and skips dev tools", () => {
    write("package.json", { name: "app", dependencies: { direct: "1" }, devDependencies: { "dev-tool": "1" } });
    write("node_modules/direct/package.json", {
      name: "direct",
      version: "1.0.0",
      license: "MIT",
      dependencies: { "@scope/inner": "2" },
      peerDependencies: { "absent-peer": "1" },
    });
    write("node_modules/direct/LICENSE", "MIT, direct authors");
    write("node_modules/@scope/inner/package.json", {
      name: "@scope/inner",
      version: "2.0.0",
      license: { type: "ISC" },
    });
    write("node_modules/@scope/inner/LICENSE.spdx", "SPDXVersion: SPDX-2.1");
    write("node_modules/dev-tool/package.json", { name: "dev-tool", version: "1.0.0", license: "MIT" });

    const packages = collectNpm(root);

    expect(packages.map((p) => `${p.name} ${p.version} ${p.license}`)).toEqual([
      "@scope/inner 2.0.0 ISC",
      "direct 1.0.0 MIT",
    ]);
    expect(packages[1].source).toBe("https://www.npmjs.com/package/direct/v/1.0.0");
    expect(packages[1].texts).toEqual([{ file: "LICENSE", text: "MIT, direct authors" }]);
    expect(withoutText(packages).map((p: { name: string }) => p.name)).toEqual(["@scope/inner"]);
  });

  it("fails when a runtime npm package is not installed", () => {
    write("package.json", { name: "app", dependencies: { gone: "1" } });

    expect(() => collectNpm(root)).toThrow("gone (needed by app) is not installed");
  });

  it("lists the crates built into the binary and skips dev-dependencies and the app itself", () => {
    const packages = collectCargo(cargoMetadata());

    expect(packages.map((p) => p.name)).toEqual(["build-helper", "from-git", "linked"]);
    expect(packages[1]).toMatchObject({
      license: "see LEGAL.txt",
      source: "https://example.com/from-git",
      texts: [{ file: "LEGAL.txt", text: "custom terms" }],
    });
    expect(packages[2].source).toBe("https://crates.io/crates/linked/1.0.0");
    expect(packages[2].texts.map((t) => t.file)).toEqual(["LICENSE-APACHE", "LICENSE-MIT"]);
  });

  it("prints a license text shared by several packages once", () => {
    const text = render("Bakrac", collectCargo(cargoMetadata()));

    expect(text.split(APACHE)).toHaveLength(2);
    expect(text).toContain("Applies to:\n  build-helper 1.0.0 (LICENSE-APACHE)\n  linked 1.0.0 (LICENSE-APACHE)\n");
    expect(text).toContain("Rust crates (3)");
    expect(text).toContain(
      "linked 1.0.0\n    License: MIT OR Apache-2.0\n    Source:  https://crates.io/crates/linked/1.0.0\n",
    );
    expect(text).toContain("MIT, linked authors");
    expect(text).not.toContain("test authors");
  });
});
