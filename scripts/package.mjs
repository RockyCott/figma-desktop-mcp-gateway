import { cp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const destination = resolve("release");
const manifest = JSON.parse(
  await readFile("dist/figma-plugin/manifest.json", "utf8"),
);
for (const filename of ["manifest.json", manifest.main, manifest.ui])
  await stat(join("dist/figma-plugin", filename));
await mkdir(destination, { recursive: true });
const runtime = join(destination, "runtime");
await mkdir(join(runtime, "dist"), { recursive: true });
for (const source of [
  "package.json",
  "package-lock.json",
  "LICENSE",
  "README.md",
  "SECURITY.md",
  "CONTRIBUTING.md",
  "AGENTS.md",
  "CHANGELOG.md",
  "skills",
  "docs",
  "examples",
]) {
  await cp(join(root, source), join(runtime, source), { recursive: true });
}
for (const source of ["mcp.js", "gateway.js", "cli.js", "figma-plugin"]) {
  await cp(join(root, "dist", source), join(runtime, "dist", source), {
    recursive: true,
  });
}
const pkg = JSON.parse(await readFile("package.json", "utf8"));
for (const relative of [
  "apps/cli",
  "apps/figma-plugin",
  "apps/gateway",
  "apps/mcp-server",
  "packages/protocol",
]) {
  await mkdir(join(runtime, relative), { recursive: true });
  await cp(
    join(root, relative, "package.json"),
    join(runtime, relative, "package.json"),
  );
}
await writeFile(
  join(runtime, "INSTALL.txt"),
  "Run npm ci --omit=dev, node dist/cli.js setup, then node dist/cli.js start.\n",
);
const tag = "figma-desktop-mcp-" + pkg.version;
execFileSync(
  "zip",
  [
    "-q",
    "-FS",
    join(destination, tag + "-plugin.zip"),
    "manifest.json",
    manifest.main,
    manifest.ui,
  ],
  { cwd: join(root, "dist/figma-plugin") },
);
execFileSync(
  "tar",
  ["-czf", join(destination, tag + "-runtime.tar.gz"), "runtime"],
  { cwd: destination },
);
execFileSync(
  "tar",
  ["-czf", join(destination, tag + "-skills.tar.gz"), "skills", "LICENSE"],
  { cwd: root },
);
for (const suffix of ["plugin.zip", "runtime.tar.gz", "skills.tar.gz"])
  console.log(join(destination, tag + "-" + suffix));
