import { z } from "zod";
import {
  access,
  commands,
  documentRef,
  id,
  permitted,
  requiredAccess,
  type Access,
  type Command,
  type Input,
} from "../../../packages/protocol/src/commands.js";
import {
  PROTOCOL,
  GatewayError,
  cancel,
  dispatch,
  docMeta,
  errorBody,
  token,
} from "../../../packages/protocol/src/wire.js";
import { handlers, type Context } from "./handlers.js";
import { nodeById, pageOf, short, testSuffix } from "./nodes.js";

const preferences = z.object({
  reconnect: z.boolean().default(true),
  testOnly: z.boolean().default(false),
  theme: z.enum(["figma", "light", "dark"]).default("figma"),
});
const uiCommand = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("init"), channel: id }),
  z.strictObject({ type: z.literal("attach"), instance: id, ref: documentRef }),
  z.strictObject({ type: z.literal("detach") }),
  z.strictObject({ type: z.literal("mode"), mode: access }),
  z.strictObject({ type: z.literal("settings"), value: preferences }),
  z.strictObject({ type: z.literal("remember-code"), code: token.nullable() }),
  z.strictObject({
    type: z.literal("resize"),
    width: z.number().int().min(360).max(850),
    height: z.number().int().min(400).max(900),
  }),
]);
type Dispatch = z.infer<typeof dispatch>;
const testPages = new Set<string>();
const active = new Map<string, { cancelled: boolean }>();
const completed = new Set<string>();
let settings = preferences.parse({});
let mode: Access = "read";
let session: { instance: string; ref: string } | undefined;
let watchedPage: PageNode | undefined;
let revision = 0;
let metadataPending = false;
let writer = false;
let channel: string | undefined;

function sendToPanel(body: Record<string, unknown>) {
  if (channel) figma.ui.postMessage({ channel, body });
}

function meta() {
  let fileKey: string | undefined;
  try {
    fileKey = figma.fileKey || undefined;
  } catch {
    /* Local development plugin capabilities vary. */
  }
  return docMeta.parse({
    name: short(figma.root.name) || "Untitled file",
    fileKey,
    editor: figma.editorType,
    currentPage: {
      id: figma.currentPage.id,
      name: short(figma.currentPage.name) || "Untitled page",
    },
    selectionCount: figma.currentPage.selection.length,
    revision,
    mode,
    testOnly: settings.testOnly,
  });
}

function notify() {
  sendToPanel({ v: PROTOCOL, type: "metadata", document: meta() });
}
function update() {
  if (metadataPending) return;
  metadataPending = true;
  void Promise.resolve().then(() => {
    metadataPending = false;
    notify();
  });
}
function revisionChanged() {
  revision++;
  update();
}
function watchCurrentPage() {
  if (watchedPage) watchedPage.off("nodechange", revisionChanged);
  watchedPage = figma.currentPage;
  watchedPage.on("nodechange", revisionChanged);
  revisionChanged();
}

async function verifyTestScope(
  command: Command,
  params: unknown,
  writes: boolean,
) {
  if (!settings.testOnly || command === "page_create") return;
  if (writes && !testPages.has(figma.currentPage.id))
    throw new GatewayError(
      "PERMISSION_DENIED",
      "Create a new " + testSuffix + " page before editing.",
    );
  const input = params as Record<string, unknown>;
  const ids = [
    input.nodeId,
    input.pageId,
    input.parentId,
    input.destinationId,
    input.componentId,
  ].concat(
    Array.isArray(input.nodeIds) ? input.nodeIds : [],
    Array.isArray(input.pageIds) ? input.pageIds : [],
  );
  if (command === "design_screen") {
    const spec = (params as Input<"design_screen">).spec;
    ids.push(...spec.layers.map((layer) => layer.componentId));
  }
  for (const candidate of ids) {
    if (typeof candidate !== "string") continue;
    const node = await nodeById(candidate);
    const page = pageOf(node);
    if (!page || !testPages.has(page.id) || !page.name.endsWith(testSuffix)) {
      throw new GatewayError(
        "PERMISSION_DENIED",
        "This target is outside the test pages created in this plugin session.",
      );
    }
  }
  if (
    ["token_apply", "token_list", "style_create", "variable_create"].includes(
      command,
    )
  ) {
    throw new GatewayError(
      "PERMISSION_DENIED",
      "Document-wide tokens are outside test scope.",
    );
  }
}

async function execute(request: Dispatch) {
  const respond = (payload: Record<string, unknown>) =>
    sendToPanel({ v: PROTOCOL, type: "result", id: request.id, ...payload });
  const state = { cancelled: false };
  let hasWriter = false;
  let startedWrite = false;
  if (active.has(request.id) || completed.has(request.id)) return;
  active.set(request.id, state);
  try {
    const command = request.command;
    const parsed = commands[command].parse(request.input);
    const required = requiredAccess(command, parsed);
    const writes = required !== "read" && command !== "_delete_check";
    const check = () => {
      if (
        !session ||
        session.ref !== request.documentRef ||
        session.instance !== request.instance
      ) {
        throw new GatewayError(
          "DOCUMENT_NOT_CONNECTED",
          "This operation belongs to a different Figma session.",
        );
      }
      if (state.cancelled)
        throw new GatewayError(
          "OPERATION_CANCELLED",
          "The operation reached a safe cancellation boundary.",
        );
      if (!permitted(mode, required))
        throw new GatewayError(
          "PERMISSION_DENIED",
          "The current local permission mode blocks this operation.",
        );
    };
    check();
    if (active.size > 12 || (writes && writer))
      throw new GatewayError(
        "BUSY",
        "The sandbox operation limit has been reached.",
      );
    if (writes) {
      writer = true;
      hasWriter = true;
    }
    await verifyTestScope(command, parsed, writes);
    check();
    const context: Context = {
      check,
      revision: () => revision,
      testOnly: settings.testOnly,
      testPages,
      step: (current, total, message) =>
        sendToPanel({
          v: PROTOCOL,
          type: "progress",
          id: request.id,
          current,
          total,
          message,
        }),
    };
    const handler = handlers[command] as (
      input: typeof parsed,
      context: Context,
    ) => unknown;
    startedWrite = writes;
    const data = await handler(parsed, context);
    respond({ ok: true, data });
  } catch (error) {
    const body =
      error instanceof z.ZodError || error instanceof GatewayError
        ? errorBody(error)
        : {
            code: startedWrite ? "PARTIAL_FAILURE" : "UNSUPPORTED_CAPABILITY",
            message: short(
              error instanceof Error ? error.message : String(error),
              500,
            ),
          };
    respond({ ok: false, error: body });
  } finally {
    if (startedWrite) {
      revisionChanged();
      figma.commitUndo();
    }
    if (hasWriter) writer = false;
    active.delete(request.id);
    completed.add(request.id);
    if (completed.size > 2048)
      completed.delete(completed.values().next().value!);
  }
}

figma.showUI(__html__, { width: 462, height: 584, themeColors: true });
const envelope = z.strictObject({ channel: id, body: z.unknown() });
figma.ui.onmessage = (incoming: unknown) => {
  const wrapped = envelope.safeParse(incoming);
  if (wrapped.success && wrapped.data.channel !== channel) return;
  const message = wrapped.success ? wrapped.data.body : incoming;
  const operation = dispatch.safeParse(message);
  if (operation.success && wrapped.success) {
    void execute(operation.data);
    return;
  }
  const cancellation = cancel.safeParse(message);
  if (cancellation.success && wrapped.success) {
    const state = active.get(cancellation.data.id);
    if (state) state.cancelled = true;
    return;
  }
  const parsed = uiCommand.safeParse(message);
  if (!parsed.success) return;
  const data = parsed.data;
  if (data.type !== "init" && !wrapped.success) return;
  switch (data.type) {
    case "init":
      if (channel && data.channel !== channel) return;
      channel = data.channel;
      void Promise.all([
        figma.clientStorage.getAsync("settings").catch(() => undefined),
        figma.clientStorage.getAsync("pairing-code").catch(() => undefined),
      ])
        .then(([stored, code]: unknown[]) => {
          sendToPanel({ type: "saved-code", code: token.safeParse(code).data });
          if (!session)
            settings = preferences.safeParse(stored).data ?? settings;
        })
        .catch(() => undefined)
        .finally(() => {
          sendToPanel({ type: "preferences", value: settings });
          notify();
        });
      break;
    case "attach":
      session = { instance: data.instance, ref: data.ref };
      break;
    case "detach":
      session = undefined;
      mode = "read";
      for (const state of active.values()) state.cancelled = true;
      notify();
      break;
    case "mode":
      mode = data.mode;
      notify();
      break;
    case "settings":
      if (session && data.value.testOnly !== settings.testOnly) return;
      settings = data.value;
      void figma.clientStorage
        .setAsync("settings", settings)
        .catch(() => undefined);
      notify();
      break;
    case "remember-code":
      if (data.code && !session) return;
      void (
        data.code
          ? figma.clientStorage.setAsync("pairing-code", data.code)
          : figma.clientStorage.deleteAsync("pairing-code")
      ).catch(() => sendToPanel({ type: "saved-code-error" }));
      break;
    case "resize":
      figma.ui.resize(data.width, data.height);
      break;
  }
};

watchCurrentPage();
figma.on("currentpagechange", watchCurrentPage);
figma.on("selectionchange", update);
figma.on("stylechange", revisionChanged);
