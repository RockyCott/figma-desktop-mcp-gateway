import { z } from "zod";
import { catalogKind, catalogSnapshot } from "./catalog.js";
import { documentRef, id, index, name } from "./commands.js";
import { commandName } from "./commands.js";

export const listArgs = z.strictObject({});
export const target = z.strictObject({ documentRef });
export const executeArgs = target.extend({
  command: commandName,
  params: z.unknown(),
});
export const planArgs = target.extend({ nodeId: id });
export const operationArgs = z.strictObject({ operationId: id });
export const syncArgs = target.extend({
  pageIds: z.array(id).min(1).max(12),
  catalogId: id.optional(),
  incremental: z.boolean().default(false),
  name: name.optional(),
  limit: z.number().int().min(1).max(600).default(300),
});
export const catalogArgs = z.strictObject({ catalogId: id });
export const searchArgs = catalogArgs.extend({
  query: z.string().max(160).default(""),
  kind: catalogKind.optional(),
  offset: index.default(0),
  limit: z.number().int().min(1).max(60).default(30),
});
export const snapshotArgs = catalogArgs.extend({
  version: z.number().int().positive().optional(),
});
export const importArgs = z.strictObject({ snapshot: catalogSnapshot });
export const renameArgs = catalogArgs.extend({ name });
