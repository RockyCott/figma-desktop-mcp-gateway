import { z } from "zod";
import {
  access,
  commandName,
  documentRef,
  id,
  name,
  page,
} from "./commands.js";

declare const __VERSION__: string;
declare const __DEFAULT_PORT__: number;
export const VERSION = __VERSION__;
export const DEFAULT_PORT = __DEFAULT_PORT__;
export const PROTOCOL = 1 as const;
export const HOST = "127.0.0.1";
export const MAX_PAYLOAD = 8 * 1024 * 1024;
export const DEFAULT_TIMEOUT = 45_000;
export const service = "figma-desktop-mcp-gateway";
export const token = z.string().regex(/^[a-f0-9]{64}$/);
export const role = z.enum(["plugin", "client", "admin"]);
export const sendRecord = z.record(z.string(), z.unknown());
export const docMeta = z.strictObject({
  name,
  fileKey: id.optional(),
  editor: z.literal("figma"),
  currentPage: page,
  selectionCount: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
  mode: access,
  testOnly: z.boolean(),
});
export const documentEntry = docMeta.extend({
  ref: documentRef,
  instance: id,
  connectedAt: z.string(),
  lastSeen: z.string(),
  status: z.enum(["connected", "disconnected", "stale"]),
  alias: name.optional(),
});
export const failure = z.strictObject({
  code: z.enum([
    "GATEWAY_UNAVAILABLE",
    "PLUGIN_NOT_CONNECTED",
    "DOCUMENT_NOT_FOUND",
    "DOCUMENT_NOT_CONNECTED",
    "DOCUMENT_REFERENCE_AMBIGUOUS",
    "USER_ACTION_REQUIRED",
    "NODE_NOT_FOUND",
    "INVALID_NODE_TYPE",
    "PAGE_NOT_LOADED",
    "FONT_UNAVAILABLE",
    "COMPONENT_NOT_IMPORTABLE",
    "LIBRARY_UNAVAILABLE",
    "PERMISSION_DENIED",
    "APPROVAL_REQUIRED",
    "PLAN_EXPIRED",
    "STALE_PLAN",
    "OPERATION_TIMEOUT",
    "OPERATION_CANCELLED",
    "OPERATION_STATE_UNKNOWN",
    "PARTIAL_FAILURE",
    "UNSUPPORTED_CAPABILITY",
    "PROTOCOL_VERSION_MISMATCH",
    "INVALID_REQUEST",
    "BUSY",
    "CONFLICT",
    "PAYLOAD_TOO_LARGE",
    "INTERNAL_ERROR",
  ]),
  message: z.string().max(500),
  details: sendRecord.optional(),
});
export type ErrorCode = z.infer<typeof failure>["code"];
export class GatewayError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}
export function errorBody(error: unknown) {
  if (error instanceof GatewayError)
    return {
      code: error.code,
      message: error.message.slice(0, 500),
      details: error.details,
    };
  if (error instanceof z.ZodError)
    return {
      code: "INVALID_REQUEST" as const,
      message: error.issues
        .map((issue) =>
          [issue.path.join("."), issue.message].filter(Boolean).join(": "),
        )
        .join("; ")
        .slice(0, 500),
    };
  return {
    code: "INTERNAL_ERROR" as const,
    message:
      "The operation failed in the gateway. Check the local diagnostics.",
  };
}

export const versioned = { v: z.literal(PROTOCOL) };
export const hello = z.strictObject({
  ...versioned,
  type: z.literal("hello"),
  role,
  nonce: token,
});
export const challenge = z.strictObject({
  ...versioned,
  type: z.literal("challenge"),
  nonce: token,
  proof: token,
});
export const authenticate = z.strictObject({
  ...versioned,
  type: z.literal("authenticate"),
  proof: token,
});
export const ready = z.strictObject({
  ...versioned,
  type: z.literal("ready"),
  session: id,
  version: name,
});
export const fatal = z.strictObject({
  ...versioned,
  type: z.literal("fatal"),
  error: failure,
});
export const register = z.strictObject({
  ...versioned,
  type: z.literal("register"),
  instance: id,
  document: docMeta,
  resumeRef: documentRef.optional(),
  alias: name.optional(),
});
export const registered = z.strictObject({
  ...versioned,
  type: z.literal("registered"),
  document: documentEntry,
});
export const metadata = z.strictObject({
  ...versioned,
  type: z.literal("metadata"),
  document: docMeta,
});
export const dispatch = z.strictObject({
  ...versioned,
  type: z.literal("dispatch"),
  id,
  documentRef,
  instance: id,
  client: id,
  command: commandName,
  input: z.unknown(),
});
export const result = z.discriminatedUnion("ok", [
  z.strictObject({
    ...versioned,
    type: z.literal("result"),
    id,
    ok: z.literal(true),
    data: z.unknown(),
  }),
  z.strictObject({
    ...versioned,
    type: z.literal("result"),
    id,
    ok: z.literal(false),
    error: failure,
  }),
]);
export const call = z.strictObject({
  ...versioned,
  type: z.literal("call"),
  id,
  action: z
    .string()
    .regex(/^[a-z_]+$/)
    .max(50),
  input: sendRecord,
});
export const cancel = z.strictObject({
  ...versioned,
  type: z.literal("cancel"),
  id,
});
export const progress = z.strictObject({
  ...versioned,
  type: z.literal("progress"),
  id,
  current: z.number().nonnegative(),
  total: z.number().positive(),
  message: z.string().max(160),
});
export const control = z.strictObject({
  ...versioned,
  type: z.literal("control"),
  id,
  action: z.enum([
    "pause",
    "alias",
    "decide",
    "cancel",
    "sync",
    "pages",
    "client_setup",
    "search_catalog",
    "export_catalog",
    "import_catalog",
    "rename_catalog",
    "delete_catalog",
  ]),
  input: sendRecord,
});
export const planView = z.strictObject({
  id,
  documentRef,
  nodeId: id,
  nodeName: name,
  affected: z.number().int().positive(),
  requester: id,
  expiresAt: z.string(),
  risk: z.literal("destructive"),
  status: z.enum(["pending", "approved", "rejected", "executed"]),
});
export const activityEntry = z.strictObject({
  id,
  documentRef,
  command: id,
  client: id,
  startedAt: z.string(),
  status: z.enum(["running", "done", "failed", "unknown", "cancelled"]),
  durationMs: z.number().nonnegative().optional(),
  code: failure.shape.code.optional(),
});
export const panelState = z.strictObject({
  ...versioned,
  type: z.literal("panel"),
  paused: z.boolean(),
  clients: z.number().int().nonnegative(),
  documents: z.array(documentEntry).max(100),
  activity: z.array(activityEntry).max(60),
  plans: z.array(planView).max(30),
  catalogs: z
    .array(
      z.strictObject({
        id,
        name,
        documentRef,
        version: z.number().int(),
        updatedAt: z.string(),
        count: z.number().int(),
        pages: z.array(id).max(12).optional(),
        complete: z.boolean().optional(),
      }),
    )
    .max(100),
});

export function parseJson(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch {
    return undefined;
  }
}
export function proofMessage(
  side: "gateway" | "peer",
  peerRole: z.infer<typeof role>,
  first: string,
  second: string,
) {
  return [service, PROTOCOL, side, peerRole, first, second].join("|");
}
