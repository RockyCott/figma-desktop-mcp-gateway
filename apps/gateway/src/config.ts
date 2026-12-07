import { randomBytes } from "node:crypto";
import {
  chmod,
  link,
  mkdir,
  readFile,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import {
  DEFAULT_PORT,
  DEFAULT_TIMEOUT,
  token,
} from "../../../packages/protocol/src/wire.js";

const secrets = z.strictObject({ plugin: token, client: token, admin: token });
export type Config = Awaited<ReturnType<typeof configuration>>;
export const randomToken = () => randomBytes(32).toString("hex");
export async function configuration() {
  const dir = resolve(
    process.env.FIGMA_GATEWAY_HOME ?? join(homedir(), ".figma-desktop-mcp"),
  );
  const port = z.coerce
    .number()
    .int()
    .min(1024)
    .max(65535)
    .parse(process.env.FIGMA_GATEWAY_PORT ?? DEFAULT_PORT);
  const timeout = z.coerce
    .number()
    .int()
    .min(150)
    .max(180_000)
    .parse(process.env.FIGMA_GATEWAY_TIMEOUT ?? DEFAULT_TIMEOUT);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") await chmod(dir, 0o700);
  const file = join(dir, "credentials.json");
  const load = async () =>
    secrets.parse(JSON.parse(await readFile(file, "utf8")));
  try {
    return { dir, port, timeout, secrets: await load() };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const temp = join(dir, ".credentials-" + randomToken());
  try {
    await writeFile(
      temp,
      JSON.stringify({
        plugin: randomToken(),
        client: randomToken(),
        admin: randomToken(),
      }),
      { mode: 0o600, flag: "wx" },
    );
    try {
      await link(temp, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  } finally {
    await unlink(temp).catch(() => undefined);
  }
  return { dir, port, timeout, secrets: await load() };
}
