import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { z } from "zod";

function startMcp(env: NodeJS.ProcessEnv) {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("../mcp.js", import.meta.url))],
    { env, stdio: ["pipe", "pipe", "pipe"] },
  );
  const lines = createInterface({ input: child.stdout });
  let id = 0;
  function send(method: string, params?: object) {
    const request = ++id;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("MCP method timed out: " + method));
      }, 5000);
      const closed = () => {
        cleanup();
        reject(new Error("MCP exited before " + method));
      };
      const listener = (line: string) => {
        try {
          const response = JSON.parse(line);
          if (response.id !== request) return;
          cleanup();
          if (response.error) reject(new Error(JSON.stringify(response.error)));
          else resolve(response.result);
        } catch (error) {
          cleanup();
          reject(error);
        }
      };
      function cleanup() {
        clearTimeout(timer);
        lines.off("line", listener);
        child.off("exit", closed);
      }
      lines.on("line", listener);
      child.on("exit", closed);
      child.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", id: request, method, params }) + "\n",
      );
    });
  }
  return {
    send,
    notify(method: string) {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n");
    },
    async close() {
      if (child.exitCode !== null) return;
      const force = setTimeout(() => child.kill(), 3000).unref();
      const exited = once(child, "exit");
      child.stdin.end();
      await exited;
      clearTimeout(force);
    },
  };
}

test("legacy stdio and modern discovery share an independent daemon on concurrent startup", async () => {
  const dir = await mkdtemp(join(tmpdir(), "figma-mcp-stdio-"));
  const port = await new Promise<number>((resolve, reject) => {
    const server = createServer()
      .once("error", reject)
      .listen(0, "127.0.0.1", () => {
        const address = server.address();
        assert(address && typeof address === "object");
        server.close(() => resolve(address.port));
      });
  });
  const env = {
    ...process.env,
    FIGMA_GATEWAY_HOME: dir,
    FIGMA_GATEWAY_PORT: String(port),
  };
  const legacy = startMcp(env);
  const modern = startMcp(env);
  const meta = {
    _meta: {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {},
      "io.modelcontextprotocol/clientInfo": {
        name: "modern-test",
        version: "1.0",
      },
    },
  };
  const info = z.object({
    structuredContent: z.object({
      status: z.literal("ok"),
      result: z.object({ port: z.number(), clients: z.number() }),
    }),
  });
  try {
    const initialization = await legacy.send("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "legacy-test", version: "1.0" },
    });
    assert.equal(
      z.object({ protocolVersion: z.string() }).parse(initialization)
        .protocolVersion,
      "2025-11-25",
    );
    legacy.notify("notifications/initialized");
    const discovery = await modern.send("server/discover", meta);
    assert.match(JSON.stringify(discovery), /2026-07-28/);
    const list = z.object({
      tools: z.array(z.object({ name: z.string(), inputSchema: z.unknown() })),
    });
    assert(
      list
        .parse(await legacy.send("tools/list"))
        .tools.some((tool) => tool.name === "figma_design_screen"),
    );
    assert(
      list
        .parse(await modern.send("tools/list", meta))
        .tools.some((tool) => tool.name === "figma_export_node"),
    );
    const [one, two] = await Promise.all([
      legacy.send("tools/call", {
        name: "figma_diagnostics_status",
        arguments: {},
      }),
      modern.send("tools/call", {
        ...meta,
        name: "figma_diagnostics_status",
        arguments: {},
      }),
    ]);
    assert.equal(info.parse(one).structuredContent.result.port, port);
    assert.equal(info.parse(two).structuredContent.result.port, port);
    await legacy.close();
    const live = await modern.send("tools/call", {
      ...meta,
      name: "figma_diagnostics_status",
      arguments: {},
    });
    assert.equal(info.parse(live).structuredContent.result.clients, 1);
    const listed = await modern.send("resources/list", meta);
    assert.match(JSON.stringify(listed), /figma:\/\/workspace\/overview/);
    const prompt = await modern.send("prompts/get", {
      ...meta,
      name: "create_mockup",
      arguments: { brief: "An admin screen" },
    });
    assert.match(JSON.stringify(prompt), /An admin screen/);
  } finally {
    await legacy.close();
    await modern.close();
    const cli = spawn(
      process.execPath,
      [fileURLToPath(new URL("../cli.js", import.meta.url)), "stop"],
      { env, stdio: "ignore" },
    );
    await once(cli, "exit");
    await rm(dir, { recursive: true, force: true });
  }
});
