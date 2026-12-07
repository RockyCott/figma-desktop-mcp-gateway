import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocket } from "ws";
import { z } from "zod";
import { commands } from "../packages/protocol/src/commands.js";
import {
  PROTOCOL,
  GatewayError,
  docMeta,
  dispatch,
  panelState,
  result,
  parseJson,
} from "../packages/protocol/src/wire.js";
import { signedProof } from "../apps/gateway/src/auth.js";
import { Client } from "../apps/gateway/src/client.js";
import { type Config, randomToken } from "../apps/gateway/src/config.js";
import { Gateway } from "../apps/gateway/src/gateway.js";
import { Storage } from "../apps/gateway/src/storage.js";

type Meta = z.infer<typeof docMeta>;
let config: Config;
let gateway: Gateway;
let adapterA: Client;
let adapterB: Client;
const room: WebSocket[] = [];

function availablePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject).listen(0, "127.0.0.1", () => {
      const addr = server.address();
      assert(addr && typeof addr === "object");
      server.close(() => resolve(addr.port));
    });
  });
}

before(async () => {
  process.env.FIGMA_GATEWAY_HOME = await mkdtemp(
    join(tmpdir(), "figma-gateway-test-"),
  );
  process.env.FIGMA_GATEWAY_PORT = String(await availablePort());
  process.env.FIGMA_GATEWAY_TIMEOUT = "300";
  const { configuration } = await import("../apps/gateway/src/config.js");
  config = await configuration();
  gateway = await new Gateway(config).listen();
  adapterA = new Client("client", false);
  adapterB = new Client("client", false);
});

after(async () => {
  adapterA?.close();
  adapterB?.close();
  room.forEach((socket) => socket.terminate());
  await gateway?.close();
  if (config) await rm(config.dir, { recursive: true, force: true });
});

function waitFor<T>(
  socket: WebSocket,
  match: (
    value: Record<string, unknown>,
  ) => value is T & Record<string, unknown>,
) {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Test WebSocket message timeout"));
    }, 2500);
    function cleanup() {
      clearTimeout(timeout);
      socket.off("message", listener);
    }
    function listener(buffer: Buffer) {
      const data = parseJson(buffer.toString()) as Record<string, unknown>;
      if (data && match(data)) {
        cleanup();
        resolve(data);
      }
    }
    socket.on("message", listener);
  });
}

function message<K extends string>(socket: WebSocket, kind: K) {
  return waitFor<{ type: K } & Record<string, unknown>>(
    socket,
    (value): value is { type: K } & Record<string, unknown> =>
      value.type === kind,
  );
}

async function plugin(
  filename: string,
  mode: Meta["mode"] = "full",
  resumeRef?: string,
) {
  const socket = new WebSocket("ws://127.0.0.1:" + config.port + "/plugin", {
    origin: "null",
  });
  room.push(socket);
  await once(socket, "open");
  const tx = (data: object) =>
    socket.send(JSON.stringify({ v: PROTOCOL, ...data }));
  const first = randomToken();
  const phase = message(socket, "challenge");
  tx({ type: "hello", role: "plugin", nonce: first });
  const { nonce, proof } = await phase;
  const second = z.string().parse(nonce);
  assert.equal(
    proof,
    signedProof(config.secrets.plugin, "gateway", "plugin", first, second),
  );
  const greeting = message(socket, "ready");
  tx({
    type: "authenticate",
    proof: signedProof(config.secrets.plugin, "peer", "plugin", first, second),
  });
  await greeting;
  const meta: Meta = {
    name: filename,
    editor: "figma",
    currentPage: { id: "0:1", name: "Integration - prueba IA" },
    selectionCount: 0,
    mode,
    revision: 0,
    testOnly: true,
  };
  const registration = message(socket, "registered");
  tx({ type: "register", instance: randomUUID(), document: meta, resumeRef });
  const ref = z
    .object({ document: z.object({ ref: z.string() }) })
    .parse(await registration).document.ref;
  const history: string[] = [];
  let responder: (command: string, id: string, input: unknown) => void = (
    command,
    id,
  ) => {
    tx({ type: "result", id, ok: true, data: { filename, command } });
  };
  socket.on("message", (buffer) => {
    const request = dispatch.safeParse(parseJson(buffer.toString()));
    if (request.success) {
      history.push(request.data.command);
      responder(request.data.command, request.data.id, request.data.input);
    }
  });
  return {
    socket,
    ref,
    tx,
    meta,
    history,
    respond(fn: typeof responder) {
      responder = fn;
    },
    async control(action: string, input: object) {
      const id = randomUUID();
      const response = waitFor(
        socket,
        (value): value is Record<string, unknown> =>
          value.type === "result" && value.id === id,
      );
      tx({ type: "control", id, action, input });
      return result.parse(await response);
    },
    async close() {
      const done = once(socket, "close");
      socket.close();
      await done;
      await delay(20);
    },
  };
}

const error = (code: GatewayError["code"]) => (reason: unknown) =>
  reason instanceof GatewayError && reason.code === code;
const invoke = (
  client: Client,
  ref: string,
  command: string,
  params: object = {},
  signal?: AbortSignal,
) => client.call("execute", { documentRef: ref, command, params }, { signal });

test("schema validation rejects unknown commands, unbounded inputs and implicit destinations", () => {
  assert.equal(
    commands.node_create.safeParse({ type: "FRAME", arbitraryCode: "1" })
      .success,
    false,
  );
  assert.equal(
    commands.node_create.safeParse({
      type: "FRAME",
      parentId: "1:2",
      width: 90_000,
    }).success,
    false,
  );
  assert.equal(commands.export_node.parse({ nodeId: "1:2" }).format, "PNG");
  assert.equal(dispatch.safeParse({ v: 2, type: "dispatch" }).success, false);
});

test("authenticated routing differentiates documents, sessions and disconnected knowledge", async () => {
  const a = await plugin("Library");
  const b = await plugin("Mockups");
  assert.notEqual(a.ref, b.ref);
  const [one, two] = await Promise.all([
    invoke(adapterA, a.ref, "document_info"),
    invoke(adapterB, b.ref, "document_info"),
  ]);
  assert.equal(
    (one as { value: { filename: string } }).value.filename,
    "Library",
  );
  assert.equal(
    (two as { value: { filename: string } }).value.filename,
    "Mockups",
  );
  adapterA.close();
  await a.close();
  await assert.rejects(
    invoke(adapterB, a.ref, "document_info"),
    error("USER_ACTION_REQUIRED"),
  );
  assert.equal(
    (
      (await adapterB.call("documents")) as { status: string; ref: string }[]
    ).find((doc) => doc.ref === a.ref)?.status,
    "disconnected",
  );
  const resume = await plugin("Library", "read", a.ref);
  assert.equal(resume.ref, a.ref);
  await assert.rejects(
    invoke(adapterB, resume.ref, "page_create", { name: "No edit" }),
    error("PERMISSION_DENIED"),
  );
  assert.equal(resume.history.length, 0);
});

test("rejects incorrect pairing, foreign origins, Host and version", async () => {
  for (const headers of [
    { origin: "https://foreign.example" },
    { origin: "null", headers: { host: "foreign.example" } },
  ]) {
    const socket = new WebSocket(
      "ws://127.0.0.1:" + config.port + "/plugin",
      headers,
    );
    const [reason] = await once(socket, "error");
    assert.match(String(reason), /403/);
  }
  const socket = new WebSocket("ws://127.0.0.1:" + config.port + "/plugin", {
    origin: "null",
  });
  room.push(socket);
  await once(socket, "open");
  const rejected = message(socket, "fatal");
  socket.send(
    JSON.stringify({
      v: 100,
      type: "hello",
      role: "plugin",
      nonce: randomToken(),
    }),
  );
  assert.equal(
    (await rejected).error &&
      z.object({ code: z.string() }).parse((await rejected).error).code,
    "PROTOCOL_VERSION_MISMATCH",
  );

  const bad = new WebSocket("ws://127.0.0.1:" + config.port + "/plugin", {
    origin: "null",
  });
  room.push(bad);
  await once(bad, "open");
  const response = message(bad, "challenge");
  bad.send(
    JSON.stringify({
      v: PROTOCOL,
      type: "hello",
      role: "plugin",
      nonce: randomToken(),
    }),
  );
  await response;
  const denied = message(bad, "fatal");
  bad.send(
    JSON.stringify({ v: PROTOCOL, type: "authenticate", proof: randomToken() }),
  );
  assert.equal(
    z.object({ code: z.string() }).parse((await denied).error).code,
    "PERMISSION_DENIED",
  );
});

test("serializes mutations and preserves their results", async () => {
  const a = await plugin("Queue");
  let handled = 0;
  a.respond((_name, id) => {
    const n = ++handled;
    if (n === 1)
      setTimeout(() => a.tx({ type: "result", id, ok: true, data: n }), 80);
    else a.tx({ type: "result", id, ok: true, data: n });
  });
  const first = invoke(adapterA, a.ref, "page_create", { name: "One" });
  await delay(20);
  const second = invoke(adapterB, a.ref, "page_create", { name: "Two" });
  await delay(20);
  assert.equal(handled, 1);
  assert.equal(((await first) as { value: number }).value, 1);
  assert.equal(((await second) as { value: number }).value, 2);
});

test("timeout fences uncertain writes and a late Figma result reconciles the activity record", async () => {
  const a = await plugin("Interrupted");
  let sent = "";
  a.respond((_, id) => {
    sent = id;
  });
  await assert.rejects(
    invoke(adapterA, a.ref, "page_create", { name: "Timeout" }),
    error("OPERATION_STATE_UNKNOWN"),
  );
  await assert.rejects(
    invoke(adapterB, a.ref, "page_create", { name: "Blocked" }),
    error("OPERATION_STATE_UNKNOWN"),
  );
  assert.equal(a.history.length, 1);
  a.tx({ type: "result", id: sent, ok: true, data: "finished" });
  await delay(30);
  const reconciled = (await adapterA.call("operation_status", {
    operationId: sent,
  })) as { status: string };
  assert.equal(reconciled.status, "done");
  a.respond((_, id) => a.tx({ type: "result", id, ok: true, data: "second" }));
  await invoke(adapterA, a.ref, "page_create", { name: "New" });
  assert.equal(a.history.length, 2);
});

test("read cancellation sends a request to the sandbox and does not fence writes", async () => {
  const a = await plugin("Cancel");
  a.respond(() => undefined);
  const abort = new AbortController();
  const request = invoke(adapterA, a.ref, "document_info", {}, abort.signal);
  const cancel = message(a.socket, "cancel");
  await delay(40);
  abort.abort();
  await assert.rejects(request, error("OPERATION_CANCELLED"));
  assert.equal((await cancel).type, "cancel");
  a.respond((_, id) => a.tx({ type: "result", id, ok: true, data: "written" }));
  await invoke(adapterA, a.ref, "page_create", { name: "Safe" });
});

test("only the target plugin can approve an exact one-use plan for the originating client", async () => {
  const a = await plugin("Plan");
  const b = await plugin("Other document");
  a.respond((command, id) =>
    a.tx({
      type: "result",
      id,
      ok: true,
      data:
        command === "_delete_check"
          ? {
              name: "Example layer",
              fingerprint: "same",
              affected: 1,
              revision: 0,
            }
          : { deleted: "1:2" },
    }),
  );
  const draft = (await adapterA.call("prepare_delete", {
    documentRef: a.ref,
    nodeId: "1:2",
  })) as { id: string };
  await assert.rejects(
    adapterA.call("execute_plan", { planId: draft.id }),
    error("APPROVAL_REQUIRED"),
  );
  assert.equal(
    (await b.control("decide", { planId: draft.id, approve: true })).ok,
    false,
  );
  assert.equal(
    (await a.control("decide", { planId: draft.id, approve: true })).ok,
    true,
  );
  await assert.rejects(
    adapterB.call("execute_plan", { planId: draft.id }),
    error("PERMISSION_DENIED"),
  );
  await adapterA.call("execute_plan", { planId: draft.id });
  await assert.rejects(
    adapterA.call("execute_plan", { planId: draft.id }),
    error("APPROVAL_REQUIRED"),
  );
  assert.deepEqual(a.history, ["_delete_check", "_delete_apply"]);
  const nextPanel = message(a.socket, "panel");
  await a.control("pause", { paused: true });
  assert.equal(panelState.parse(await nextPanel).paused, true);
  await assert.rejects(
    invoke(adapterB, b.ref, "document_info"),
    error("PERMISSION_DENIED"),
  );
  await a.control("pause", { paused: false });
});

test("catalog retains known provenance and survives gateway and plugin loss", async () => {
  const fixture = await plugin("Catalog");
  fixture.respond((_, id) =>
    fixture.tx({
      type: "result",
      id,
      ok: true,
      data: {
        entries: [
          {
            id: "1:1",
            name: "Primary Button",
            kind: "component",
            importability: "unknown",
            key: "known-key",
          },
        ],
        complete: true,
        pages: ["0:1"],
        warnings: [],
      },
    }),
  );
  const { catalogId } = (await adapterA.call("sync_catalog", {
    documentRef: fixture.ref,
    pageIds: ["0:1"],
  })) as { catalogId: string };
  await fixture.close();
  const search = (await adapterB.call("search_catalog", {
    catalogId,
    query: "button",
  })) as {
    entries: {
      sourceConnected: boolean;
      sourceDocumentRef: string;
      importability: string;
    }[];
  };
  assert.equal(search.entries[0]?.sourceConnected, false);
  assert.equal(search.entries[0]?.sourceDocumentRef, fixture.ref);
  assert.equal(search.entries[0]?.importability, "unknown");
  const database = new Storage(config.dir);
  try {
    assert.equal(
      database.snapshot(catalogId).entries[0]?.name,
      "Primary Button",
    );
  } finally {
    database.close();
  }
});

test("HTTP fallback authenticates the plugin and preserves explicit routing", async () => {
  const url = "http://localhost:" + config.port + "/plugin-channel";
  function post(payload: object, origin = "null") {
    return fetch(url, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "text/plain" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });
  }
  assert.equal(
    (await post({ action: "open" }, "https://foreign.example")).status,
    403,
  );
  const response = await post({ action: "open" });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("access-control-allow-origin"), "null");
  const { channel } = z
    .object({ channel: z.string() })
    .parse(await response.json());
  const write = async (frame: object) => {
    const sent = await post({
      action: "send",
      channel,
      frame: JSON.stringify({ v: PROTOCOL, ...frame }),
    });
    assert.equal(sent.status, 204);
  };
  const receive = async () => {
    const incoming = await post({ action: "receive", channel });
    assert.equal(incoming.status, 200);
    return incoming.json();
  };
  try {
    assert.equal(
      (await post({ action: "receive", channel }, "https://figma.com")).status,
      404,
    );
    const nonce = randomToken();
    await write({ type: "hello", role: "plugin", nonce });
    const challenge = z
      .object({ nonce: z.string(), proof: z.string() })
      .parse(await receive());
    assert.equal(
      challenge.proof,
      signedProof(
        config.secrets.plugin,
        "gateway",
        "plugin",
        nonce,
        challenge.nonce,
      ),
    );
    await write({
      type: "authenticate",
      proof: signedProof(
        config.secrets.plugin,
        "peer",
        "plugin",
        nonce,
        challenge.nonce,
      ),
    });
    assert.equal(((await receive()) as { type: string }).type, "ready");
    await write({
      type: "register",
      instance: randomUUID(),
      document: {
        name: "HTTP transport",
        editor: "figma",
        currentPage: { id: "0:1", name: "HTTP - prueba IA" },
        selectionCount: 0,
        mode: "read",
        revision: 0,
        testOnly: true,
      },
    });
    const { document } = z
      .object({ document: z.object({ ref: z.string() }) })
      .parse(await receive());
    const call = invoke(adapterA, document.ref, "document_info");
    const job = dispatch.parse(await receive());
    await write({
      type: "result",
      id: job.id,
      ok: true,
      data: { transport: "http" },
    });
    assert.equal(
      ((await call) as { value: { transport: string } }).value.transport,
      "http",
    );
  } finally {
    await post({ action: "close", channel });
  }
});

test("incremental catalog refresh preserves untouched pages and marks their freshness", async () => {
  const fixture = await plugin("Incremental");
  fixture.respond((_command, id, input) => {
    const { pageIds: pages } = z
      .object({ pageIds: z.array(z.string()) })
      .parse(input);
    fixture.tx({
      type: "result",
      id,
      ok: true,
      data: {
        pages,
        complete: true,
        warnings: [],
        entries: pages.map((pageId) => ({
          id: pageId,
          pageId,
          name: "Page " + pageId,
          kind: "page",
          importability: "reference-only",
        })),
      },
    });
  });
  const initial = z.object({ catalogId: z.string() }).parse(
    await adapterA.call("sync_catalog", {
      documentRef: fixture.ref,
      name: "Reusable components",
      pageIds: ["0:1", "0:2"],
    }),
  );
  await delay(15);
  const refresh = z.object({ version: z.number(), count: z.number() }).parse(
    await adapterA.call("sync_catalog", {
      documentRef: fixture.ref,
      catalogId: initial.catalogId,
      incremental: true,
      pageIds: ["0:2"],
    }),
  );
  assert.deepEqual(refresh, { version: 2, count: 2 });
  const items = z
    .object({
      entries: z.array(z.object({ id: z.string(), stale: z.boolean() })),
    })
    .parse(
      await adapterA.call("search_catalog", { catalogId: initial.catalogId }),
    );
  assert.deepEqual(items.entries, [
    { id: "0:1", stale: true },
    { id: "0:2", stale: false },
  ]);
});

test("the plugin can choose pages and update the same saved scope", async () => {
  const fixture = await plugin("Portal demo");
  const pages = [
    { id: "0:1", name: "Home" },
    { id: "0:2", name: "Solicitud" },
  ];
  fixture.respond((command, id, input) => {
    if (command === "page_list") {
      fixture.tx({ type: "result", id, ok: true, data: { entries: pages } });
      return;
    }
    const { pageIds } = z.object({ pageIds: z.array(z.string()) }).parse(input);
    fixture.tx({
      type: "result",
      id,
      ok: true,
      data: {
        pages: pageIds,
        complete: true,
        warnings: [],
        entries: pages
          .filter((page) => pageIds.includes(page.id))
          .map((page) => ({
            ...page,
            pageId: page.id,
            kind: "page",
            importability: "reference-only",
          })),
      },
    });
  });
  const listed = await fixture.control("pages", { limit: 50 });
  assert.equal(listed.ok, true);
  if (!listed.ok) return;
  assert.deepEqual(listed.data, { entries: pages });
  const both = pages.map(({ id }) => id);
  const synced = await fixture.control("sync", {
    name: "Portal · 2 páginas",
    pageIds: both,
  });
  assert.equal(synced.ok, true);
  if (!synced.ok) return;
  const { catalogId } = z.object({ catalogId: z.string() }).parse(synced.data);
  const panelMessage = waitFor(
    fixture.socket,
    (value): value is Record<string, unknown> => value.type === "panel",
  );
  const updated = await fixture.control("sync", { catalogId, pageIds: both });
  assert.equal(updated.ok, true);
  const panel = z
    .object({
      catalogs: z.array(
        z.object({
          id: z.string(),
          pages: z.array(z.string()),
          complete: z.boolean(),
          version: z.number(),
        }),
      ),
    })
    .parse(await panelMessage);
  assert.deepEqual(
    panel.catalogs.find((catalog) => catalog.id === catalogId),
    {
      id: catalogId,
      pages: both,
      complete: true,
      version: 2,
    },
  );
  await fixture.close();
});
