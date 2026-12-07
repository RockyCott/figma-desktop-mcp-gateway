#!/usr/bin/env node
import { cp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { Client } from "../../gateway/src/client.js";
import { configuration } from "../../gateway/src/config.js";
import { catalogSnapshot } from "../../../packages/protocol/src/catalog.js";
import {
  commandName,
  documentRef,
  requiredAccess,
  commands,
} from "../../../packages/protocol/src/commands.js";
import {
  DEFAULT_PORT,
  PROTOCOL,
  VERSION,
  GatewayError,
  errorBody,
  sendRecord,
} from "../../../packages/protocol/src/wire.js";

const [, , action = "help", first, second, third] = process.argv;
const cli = new Client("admin", action === "start");
const client = new Client("client", false);
const json = (value: unknown) => console.log(JSON.stringify(value, null, 2));
const home = fileURLToPath(new URL("../", import.meta.url));
const manifest = join(home, "dist", "figma-plugin", "manifest.json");
const mcp = join(home, "dist", "mcp.js");

async function main() {
  if (action === "help") {
    console.log(
      "figma-mcp setup | configure | start | stop | status | doctor | clients | documents | catalogs | install-skills <directory>",
    );
    console.log(
      "figma-mcp execute <documentRef> <command> <input.json> | export <documentRef> <nodeId> [PNG|JPG|SVG|PDF]",
    );
    return;
  }
  const config = await configuration();
  switch (action) {
    case "setup":
      await stat(manifest);
      console.log(
        "Archivo para importar en Figma Desktop (manifest.json)\n" + manifest,
      );
      console.log(
        "\nDirección de la conexión local\nws://localhost:" +
          config.port +
          "/plugin",
      );
      console.log(
        "\nCódigo de conexión para el plugin de Figma\n" +
          config.secrets.plugin,
      );
      console.log(
        "\nImporta el manifiesto en Figma Desktop. Abre el plugin y pega el código.",
      );
      console.log(
        "Para configurar tu asistente de IA, ejecuta node dist/cli.js configure.",
      );
      if (config.port !== DEFAULT_PORT)
        console.log(
          "Port differs from the plugin build. Rebuild with the same FIGMA_GATEWAY_PORT.",
        );
      break;
    case "configure":
    case "clients":
      json({
        command: process.execPath,
        args: [mcp],
        ...(process.env.FIGMA_GATEWAY_HOME || process.env.FIGMA_GATEWAY_PORT
          ? {
              env: {
                FIGMA_GATEWAY_HOME: config.dir,
                FIGMA_GATEWAY_PORT: String(config.port),
              },
            }
          : {}),
      });
      break;
    case "start":
    case "status":
      json(await cli.call("status"));
      break;
    case "stop":
      json(await cli.call("shutdown"));
      break;
    case "doctor": {
      const packaged = await stat(manifest).then(
        () => true,
        () => false,
      );
      const gateway = await cli
        .call("status")
        .catch((error: unknown) => errorBody(error));
      json({
        node: process.version,
        version: VERSION,
        protocol: PROTOCOL,
        localPort: config.port,
        manifest,
        manifestBuilt: packaged,
        manifestPortMatches: config.port === DEFAULT_PORT,
        gateway,
      });
      break;
    }
    case "documents":
    case "catalogs":
      json(await cli.call(action));
      break;
    case "catalog-delete":
      if (second !== "--confirm" || !first)
        throw new GatewayError(
          "INVALID_REQUEST",
          "Pass the catalog ID and --confirm to delete it and its snapshot history.",
        );
      json(
        await cli.call(
          "delete_catalog",
          { catalogId: first },
          { mutation: true },
        ),
      );
      break;
    case "catalog-export":
      json(await cli.call("export_catalog", { catalogId: first }));
      break;
    case "catalog-import": {
      const file = resolve(z.string().parse(first));
      if ((await stat(file)).size > 2_000_000)
        throw new GatewayError(
          "PAYLOAD_TOO_LARGE",
          "Catalog must be 2 MB or smaller.",
        );
      const snapshot = catalogSnapshot.parse(
        JSON.parse(await readFile(file, "utf8")),
      );
      json(await cli.call("import_catalog", { snapshot }, { mutation: true }));
      break;
    }
    case "install-skills": {
      const to = resolve(z.string().min(1).parse(first));
      await mkdir(to, { recursive: true });
      const skills = [
        "workspace",
        "design-system",
        "mockup-design",
        "auto-layout",
        "component-design",
        "design-review",
        "prototyping",
        "design-to-development",
      ];
      for (const skill of skills) {
        const folder = "figma-" + skill;
        await cp(join(home, "skills", folder), join(to, folder), {
          recursive: true,
          force: false,
          errorOnExist: true,
        });
      }
      console.log("Installed Figma skills in " + to);
      break;
    }
    case "execute": {
      const ref = documentRef.parse(first);
      const command = commandName.parse(second);
      const path = resolve(z.string().parse(third));
      if ((await stat(path)).size > 2_300_000)
        throw new GatewayError("PAYLOAD_TOO_LARGE", "Input file is too large.");
      const params = commands[command].parse(
        sendRecord.parse(JSON.parse(await readFile(path, "utf8"))),
      );
      json(
        await client.call(
          "execute",
          { documentRef: ref, command, params },
          { mutation: requiredAccess(command, params) !== "read" },
        ),
      );
      break;
    }
    case "export": {
      const ref = documentRef.parse(first);
      const nodeId = z.string().min(1).parse(second);
      const format = z.enum(["PNG", "JPG", "SVG", "PDF"]).parse(third ?? "PNG");
      const response = z
        .object({
          value: z.object({
            base64: z.base64(),
            bytes: z.number().int().max(4_000_000),
          }),
        })
        .parse(
          await client.call("execute", {
            documentRef: ref,
            command: "export_node",
            params: { nodeId, format, scale: 1 },
          }),
        );
      const dir = join(config.dir, "exports");
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const path = join(dir, randomUUID() + "." + format.toLowerCase());
      await writeFile(path, Buffer.from(response.value.base64, "base64"), {
        mode: 0o600,
        flag: "wx",
      });
      json({ path, nodeId, format });
      break;
    }
    default:
      throw new GatewayError(
        "INVALID_REQUEST",
        "Unknown CLI command. Run figma-mcp help.",
      );
  }
}

try {
  await main();
} catch (error) {
  console.error(JSON.stringify(errorBody(error)));
  process.exitCode = 1;
} finally {
  cli.close();
  client.close();
}
