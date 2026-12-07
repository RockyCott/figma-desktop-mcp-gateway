import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { globSync } from "node:fs";

const config = JSON.parse(await readFile("package.json", "utf8"));
const port = Number(process.env.FIGMA_GATEWAY_PORT ?? 18767);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error("FIGMA_GATEWAY_PORT must be between 1024 and 65535.");
}
const define = {
  __DEFAULT_PORT__: String(port),
  __VERSION__: JSON.stringify(config.version),
};
const plugin = "dist/figma-plugin";
await mkdir(plugin, { recursive: true });
const entries = {
  cli: "apps/cli/src/index.ts",
  gateway: "apps/gateway/src/index.ts",
  mcp: "apps/mcp-server/src/index.ts",
  ...Object.fromEntries(
    globSync("tests/*.test.ts").map((file) => [
      file.replace(/\.ts$/, ""),
      file,
    ]),
  ),
};
const [, , ui] = await Promise.all([
  build({
    entryPoints: entries,
    bundle: true,
    packages: "external",
    platform: "node",
    format: "esm",
    target: "node22",
    outdir: "dist",
    define,
  }),
  build({
    entryPoints: ["apps/figma-plugin/src/sandbox.ts"],
    bundle: true,
    target: "es2017",
    // Figma's sandbox rejects import-like syntax in dependency comments.
    minifyWhitespace: true,
    legalComments: "none",
    format: "iife",
    outfile: plugin + "/sandbox.js",
    define,
  }),
  build({
    entryPoints: ["apps/figma-plugin/src/ui.tsx"],
    bundle: true,
    minify: true,
    target: "chrome110",
    format: "iife",
    write: false,
    define: { ...define, "process.env.NODE_ENV": '"production"' },
  }),
]);
const css = await readFile("apps/figma-plugin/src/ui.css", "utf8");
const script = ui.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
await writeFile(
  plugin + "/ui.html",
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Figma Gateway</title><style>' +
    css +
    '</style><div id="root"></div><script>' +
    script +
    "</script></html>",
);
const manifest = JSON.parse(
  await readFile("apps/figma-plugin/manifest.json", "utf8"),
);
manifest.networkAccess.devAllowedDomains = [
  "http://localhost:" + port,
  "ws://localhost:" + port,
];
await writeFile(
  plugin + "/manifest.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
