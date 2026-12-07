import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { type z } from "zod";
import { extraction } from "../packages/protocol/src/catalog.js";
import { dispatch, result } from "../packages/protocol/src/wire.js";

class MockNode {
  parent: MockNode | null = null;
  children: MockNode[] = [];
  selection: MockNode[] = [];
  flowStartingPoints: { name: string; nodeId: string }[] = [];
  values = new Map<string, string>();
  constructor(
    readonly id: string,
    readonly type: string,
    public name: string,
  ) {}
  on() {}
  off() {}
  async loadAsync() {}
  appendChild(node: MockNode) {
    if (node.parent)
      node.parent.children = node.parent.children.filter(
        (child) => child !== node,
      );
    node.parent = this;
    this.children.push(node);
  }
  getPluginData(key: string) {
    return this.values.get(key) ?? "";
  }
}
class MockFrame extends MockNode {
  width = 100;
  height = 100;
  layoutSizingHorizontal = "FIXED";
  layoutSizingVertical = "FIXED";
  fills = [];
  private mode = "NONE";
  get layoutMode() {
    return this.mode;
  }
  set layoutMode(mode: string) {
    this.mode = mode;
    this.width = this.height = 1;
    this.layoutSizingHorizontal = this.layoutSizingVertical = "HUG";
  }
  resize(width: number, height: number) {
    if (this.layoutSizingHorizontal === "FIXED") this.width = width;
    if (this.layoutSizingVertical === "FIXED") this.height = height;
  }
}

const key = "doc_" + "a".repeat(32);

test("a compiled sandbox denies test writes to existing or wrong-session targets", async () => {
  const program = await readFile(
    new URL("../figma-plugin/sandbox.js", import.meta.url),
    "utf8",
  );
  const messages: unknown[] = [];
  const events = new Map<string, () => void>();
  const root = new MockNode("0:0", "DOCUMENT", "Fixture file");
  const original = new MockNode("0:1", "PAGE", "Existing page");
  root.appendChild(original);
  let page = original;
  let undo = 0;
  let sequence = 1;
  const figma = {
    editorType: "figma",
    root,
    get currentPage() {
      return page;
    },
    ui: {
      onmessage: (_: object) => undefined as void,
      postMessage: (msg: unknown) => messages.push(msg),
    },
    clientStorage: {
      getAsync: async () => undefined,
      setAsync: async () => undefined,
    },
    on: (event: string, fn: () => void) => events.set(event, fn),
    showUI: () => undefined,
    commitUndo: () => undo++,
    async getNodeByIdAsync(id: string) {
      return root.children.find((child) => child.id === id) ?? null;
    },
    createFrame() {
      const frame = new MockFrame("1:" + ++sequence, "FRAME", "Frame");
      page.appendChild(frame);
      return frame;
    },
    createPage() {
      const next = new MockNode("0:" + ++sequence, "PAGE", "Page");
      root.appendChild(next);
      return next;
    },
    async setCurrentPageAsync(next: MockNode) {
      page = next;
      events.get("currentpagechange")?.();
    },
  };
  assert.doesNotMatch(program, /\bimport\s*\(/);
  runInNewContext(program, { figma, __html__: "<html></html>", console });
  const channel = "test-channel";
  figma.ui.onmessage({ type: "init", channel });
  const send = (body: object) => figma.ui.onmessage({ channel, body });
  send({
    type: "settings",
    value: { testOnly: true, reconnect: true, theme: "figma" },
  });
  send({ type: "attach", instance: "test", ref: key });
  send({ type: "mode", mode: "edit" });

  async function request(
    command: z.infer<typeof dispatch>["command"],
    input: object,
    instance = "test",
  ) {
    const id = "call-" + messages.length;
    send({
      v: 1,
      type: "dispatch",
      id,
      documentRef: key,
      client: "fixture",
      instance,
      command,
      input,
    });
    for (let i = 0; i < 10; i++) {
      await delay(5);
      const response = messages
        .map((item) => result.safeParse((item as { body: unknown }).body))
        .find((item) => item.success && item.data.id === id);
      if (response?.success) return response.data;
    }
    throw new Error("Sandbox did not answer " + command);
  }

  const initial = await request("page_create", { name: "Unmarked" });
  assert.equal(!initial.ok && initial.error.code, "PERMISSION_DENIED");
  assert.equal(root.children.length, 1);
  const create = await request("page_create", { name: "Created - prueba IA" });
  assert.equal(create.ok, true);
  assert.equal(page.name, "Created - prueba IA");
  const protectedPage = await request("page_rename", {
    pageId: original.id,
    name: "Changed - prueba IA",
  });
  assert.equal(
    !protectedPage.ok && protectedPage.error.code,
    "PERMISSION_DENIED",
  );
  assert.equal(original.name, "Existing page");
  const cross = await request(
    "page_rename",
    { pageId: page.id, name: "Changed - prueba IA" },
    "other",
  );
  assert.equal(!cross.ok && cross.error.code, "DOCUMENT_NOT_CONNECTED");
  const allowed = await request("page_rename", {
    pageId: page.id,
    name: "Confirmed - prueba IA",
  });
  assert.equal(allowed.ok, true);
  assert.equal(page.name, "Confirmed - prueba IA");
  assert.equal(undo, 3);

  const frame = await request("node_create", {
    type: "FRAME",
    parentId: page.id,
    width: 640,
    height: 240,
    layout: { mode: "HORIZONTAL" },
  });
  assert.equal(frame.ok, true);
  const built = page.children[0] as MockFrame;
  assert.equal(built.width, 640);
  assert.equal(built.height, 240);
  assert.equal(built.layoutSizingHorizontal, "FIXED");

  page.flowStartingPoints.push({ name: "Solicitud", nodeId: built.id });
  const remote = Object.assign(new MockNode("3:1", "INSTANCE", "Selector"), {
    getMainComponentAsync: async () =>
      new MockNode("4:1", "COMPONENT", "Date picker"),
  });
  const main = Object.assign(await remote.getMainComponentAsync(), {
    remote: true,
    key: "published-key",
    description: "Shared date picker",
  });
  remote.getMainComponentAsync = async () => main;
  built.appendChild(remote);
  const saved = await request("catalog_extract", {
    pageIds: [page.id],
    limit: 40,
  });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  const { entries } = extraction.parse(JSON.parse(JSON.stringify(saved.data)));
  assert.deepEqual(entries.find(({ kind }) => kind === "page")?.details, {
    flowStarts: [{ name: "Solicitud", nodeId: built.id }],
  });
  assert.equal(
    entries.find(({ name }) => name === "Date picker")?.key,
    "published-key",
  );
  assert.equal(
    entries.find(({ name }) => name === "Date picker")?.importability,
    "published",
  );
});
