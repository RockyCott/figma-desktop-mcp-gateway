import { z } from "zod";
import { documentRef, id, name } from "./commands.js";

export const catalogKind = z.enum([
  "page",
  "section",
  "screen",
  "component",
  "component-set",
  "collection",
  "variable",
  "style",
  "library",
  "guideline",
]);
export const catalogEntry = z.strictObject({
  id,
  name,
  kind: catalogKind,
  pageId: id.optional(),
  extractedAt: z.iso.datetime().optional(),
  key: id.optional(),
  importability: z.enum([
    "unknown",
    "local-only",
    "reference-only",
    "published",
  ]),
  details: z.record(z.string(), z.unknown()).optional(),
});
export const extraction = z.strictObject({
  entries: z.array(catalogEntry).max(1000),
  complete: z.boolean(),
  pages: z.array(id).max(12),
  warnings: z.array(z.string().max(220)).max(30),
});
export const catalogSnapshot = extraction.extend({
  schema: z.literal(1),
  name,
  documentRef,
  extractedAt: z.iso.datetime(),
});
export type CatalogSnapshot = z.infer<typeof catalogSnapshot>;
