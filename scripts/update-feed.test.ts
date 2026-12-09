import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { feed, feedUrl } from "./update-feed.mjs";

const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const tauriConf = readJson("src-tauri/tauri.conf.json");
const repository = "https://github.com/someone/bakrac";
const release = { version: "0.2.0", repository, signature: "dW50cnVzdGVkIGNvbW1lbnQ=\n", date: new Date(0) };

describe("feed", () => {
  it("offers the version with the archive of its own release and the signature of that archive", () => {
    expect(feed(release)).toEqual({
      version: "0.2.0",
      notes: "https://github.com/someone/bakrac/releases/tag/v0.2.0",
      pub_date: "1970-01-01T00:00:00.000Z",
      platforms: {
        "darwin-aarch64": {
          signature: "dW50cnVzdGVkIGNvbW1lbnQ=",
          url: "https://github.com/someone/bakrac/releases/download/v0.2.0/Bakrac.app.tar.gz",
        },
      },
    });
  });

  it("reads the repository as package.json writes it", () => {
    const { url } = feed({ ...release, repository: `${repository}.git` }).platforms["darwin-aarch64"];
    expect(url).toBe("https://github.com/someone/bakrac/releases/download/v0.2.0/Bakrac.app.tar.gz");
  });

  it("names the archive the way the build does, after the product", () => {
    const { url } = feed(release).platforms["darwin-aarch64"];
    expect(url.endsWith(`/${tauriConf.productName}.app.tar.gz`)).toBe(true);
  });

  it.each(["", " \n"])("refuses to offer an update without a signature (%j)", (signature) => {
    expect(() => feed({ ...release, signature })).toThrow("signature");
  });

  it("refuses a version that is not one", () => {
    expect(() => feed({ ...release, version: "latest" })).toThrow("version");
  });
});

describe("feedUrl", () => {
  it("is where the app looks: the address in tauri.conf.json", () => {
    expect(tauriConf.plugins.updater.endpoints).toEqual([feedUrl(readJson("package.json").repository.url)]);
  });
});
