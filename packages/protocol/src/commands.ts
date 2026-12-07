import { z } from "zod";

z.config({ jitless: true });

export const id = z.string().min(1).max(160);
export const documentRef = z.string().regex(/^doc_[a-f0-9]{32}$/);
export const name = z.string().trim().min(1).max(160);
export const pageName = name;
export const access = z.enum(["read", "create", "edit", "full"]);
export const page = z.strictObject({ id, name });
export const color = z.string().regex(/^#[0-9a-f]{6}$/i);
export const dimension = z.number().positive().max(32_768);
export const coordinate = z.number().min(-100_000).max(100_000);
export const index = z.number().int().min(0).max(100_000);
export const font = z.strictObject({ family: name, style: name });
export const layout = z.strictObject({
  mode: z.enum(["NONE", "HORIZONTAL", "VERTICAL"]),
  gap: z.number().min(0).max(1000).optional(),
  padding: z.number().min(0).max(1000).optional(),
  align: z.enum(["MIN", "CENTER", "MAX", "SPACE_BETWEEN"]).optional(),
  crossAlign: z.enum(["MIN", "CENTER", "MAX"]).optional(),
  hugWidth: z.boolean().optional(),
  hugHeight: z.boolean().optional(),
  clip: z.boolean().optional(),
});

const appearance = {
  name: name.optional(),
  x: coordinate.optional(),
  y: coordinate.optional(),
  width: dimension.optional(),
  height: dimension.optional(),
  fill: color.optional(),
  stroke: color.optional(),
  radius: z.number().min(0).max(4096).optional(),
  layout: layout.optional(),
  text: z.string().max(8000).optional(),
  font: font.optional(),
  fontSize: z.number().min(1).max(512).optional(),
  sizingHorizontal: z.enum(["FIXED", "HUG", "FILL"]).optional(),
  sizingVertical: z.enum(["FIXED", "HUG", "FILL"]).optional(),
  positioning: z.enum(["AUTO", "ABSOLUTE"]).optional(),
};

export const createNode = z.strictObject({
  ...appearance,
  type: z.enum([
    "FRAME",
    "SECTION",
    "TEXT",
    "RECTANGLE",
    "ELLIPSE",
    "LINE",
    "VECTOR",
    "COMPONENT",
    "INSTANCE",
  ]),
  componentId: id.optional(),
  componentKey: id.optional(),
});

const screenLayer = createNode.extend({
  key: name,
  parent: name.optional(),
  fillVariableId: id.optional(),
});
export const screenSpec = z.strictObject({
  version: z.literal(1),
  name,
  key: name,
  width: dimension,
  height: dimension,
  fill: color.optional(),
  layout: layout.optional(),
  layers: z.array(screenLayer).min(1).max(120),
});

const nodeTarget = {
  nodeId: id.describe("Exact Figma node ID from this document"),
};
const pageTarget = {
  pageId: id.describe("Exact Figma page ID from figma_page_list"),
};
const range = {
  offset: index.default(0),
  limit: z.number().int().min(1).max(100).default(40),
};

export const inspectDelete = z.strictObject({
  ...nodeTarget,
});
const applyDelete = inspectDelete.extend({
  fingerprint: z.string().max(512_000),
  expiresAt: z.number().int().positive(),
  revision: index.max(Number.MAX_SAFE_INTEGER),
});
const newVariable = {
  name,
  collectionId: id.optional(),
  collectionName: name.optional(),
  modeId: id.optional(),
  aliasId: id.optional(),
};

export const commands = {
  document_info: z.strictObject({}),
  page_list: z.strictObject(range),
  page_create: z.strictObject({ name: pageName }),
  page_rename: z.strictObject({ ...pageTarget, name: pageName }),
  page_navigate: z.strictObject(pageTarget),
  node_inspect: z.strictObject({
    ...nodeTarget,
    depth: z.number().int().min(0).max(6).default(1),
    fields: z.enum(["structure", "design"]).default("design"),
    ...range,
  }),
  node_search: z.strictObject({
    ...pageTarget,
    query: z.string().max(160).default(""),
    type: z.string().max(32).optional(),
    ...range,
  }),
  node_select: z.strictObject({
    ...pageTarget,
    nodeIds: z.array(id).max(30),
    focus: z.boolean().default(true),
  }),
  node_create: createNode.extend({ parentId: id }),
  node_update: z.strictObject({ ...nodeTarget, ...appearance }),
  node_arrange: z.strictObject({
    ...nodeTarget,
    parentId: id.optional(),
    order: index.optional(),
    duplicate: z.boolean().default(false),
  }),
  node_group: z.strictObject({ nodeIds: z.array(id).min(2).max(30), name }),
  node_ungroup: z.strictObject(nodeTarget),
  selection_get: z.strictObject({}),
  text_fonts: z.strictObject({
    query: z.string().max(160).default(""),
    ...range,
  }),
  text_style_range: z
    .strictObject({
      ...nodeTarget,
      start: index,
      end: index,
      font: font.optional(),
      styleId: id.optional(),
      color: color.optional(),
      fontSize: z.number().min(1).max(512).optional(),
    })
    .refine(
      (input) =>
        input.start < input.end &&
        !!(input.font || input.styleId || input.color || input.fontSize),
      "Provide a non-empty range and at least one text property",
    ),
  style_create: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("paint"), name, color }),
    z.strictObject({
      kind: z.literal("text"),
      name,
      font,
      fontSize: z.number().min(1).max(512),
    }),
  ]),
  variable_create: z
    .discriminatedUnion("type", [
      z.strictObject({
        ...newVariable,
        type: z.literal("COLOR"),
        value: color.optional(),
      }),
      z.strictObject({
        ...newVariable,
        type: z.literal("FLOAT"),
        value: z.number().min(-100_000).max(100_000).optional(),
      }),
      z.strictObject({
        ...newVariable,
        type: z.literal("STRING"),
        value: z.string().max(8000).optional(),
      }),
      z.strictObject({
        ...newVariable,
        type: z.literal("BOOLEAN"),
        value: z.boolean().optional(),
      }),
    ])
    .refine(
      (input) =>
        !!input.collectionId !== !!input.collectionName &&
        (input.value !== undefined) !== !!input.aliasId,
      "Choose one collection ID or new collection name, and one initial value or alias ID",
    ),
  component_use: z
    .strictObject({
      parentId: id,
      componentId: id.optional(),
      key: id.optional(),
      name: name.optional(),
    })
    .refine(
      (input) => !!(input.componentId || input.key),
      "Provide a local componentId or a published key",
    ),
  component_set: z.strictObject({ nodeIds: z.array(id).min(2).max(30), name }),
  component_update: z.strictObject({
    ...nodeTarget,
    componentId: id.optional(),
    properties: z
      .record(name, z.union([z.string().max(8000), z.boolean()]))
      .optional(),
  }),
  token_list: z.strictObject({
    kind: z.enum(["variable", "collection", "style", "library"]),
    ...range,
  }),
  token_apply: z
    .strictObject({
      ...nodeTarget,
      kind: z.enum(["variable", "style"]),
      id: id.optional(),
      key: id.optional(),
      field: z.enum([
        "fill",
        "stroke",
        "text",
        "effect",
        "grid",
        "width",
        "height",
        "opacity",
        "itemSpacing",
        "cornerRadius",
      ]),
    })
    .refine(
      (input) => !!(input.id || input.key),
      "Provide a local token ID or published key",
    ),
  image_place: z.strictObject({
    parentId: id,
    name,
    width: dimension,
    height: dimension,
    base64: z.base64().min(4).max(2_000_000),
  }),
  prototype_read: z.strictObject(nodeTarget),
  prototype_link: z.strictObject({ ...nodeTarget, destinationId: id }),
  export_node: z.strictObject({
    ...nodeTarget,
    format: z.enum(["PNG", "JPG", "SVG", "PDF"]).default("PNG"),
    scale: z.number().min(0.1).max(3).default(1),
  }),
  catalog_extract: z.strictObject({
    pageIds: z.array(id).min(1).max(12),
    limit: z.number().int().min(1).max(600).default(300),
  }),
  design_screen: z.strictObject({
    parentId: id,
    spec: screenSpec,
    dryRun: z.boolean().default(true),
  }),
  design_find_screen: z.strictObject({ ...pageTarget, key: name }),
  design_review: z.strictObject(nodeTarget),
  _delete_check: inspectDelete,
  _delete_apply: applyDelete,
} as const;

export type Command = keyof typeof commands;
export type Input<K extends Command> = z.output<(typeof commands)[K]>;
export type Access = z.infer<typeof access>;
export const commandName = z.custom<Command>(
  (value) =>
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(commands, value),
  "Unknown Figma command",
);
export const commandAccess: Record<Command, Access> = {
  document_info: "read",
  page_list: "read",
  page_create: "create",
  page_rename: "edit",
  page_navigate: "edit",
  node_inspect: "read",
  node_search: "read",
  node_select: "edit",
  node_create: "create",
  node_update: "edit",
  node_arrange: "edit",
  node_group: "edit",
  node_ungroup: "edit",
  selection_get: "read",
  text_fonts: "read",
  text_style_range: "edit",
  style_create: "create",
  variable_create: "create",
  component_use: "create",
  component_set: "edit",
  component_update: "edit",
  token_list: "read",
  token_apply: "edit",
  image_place: "create",
  prototype_read: "read",
  prototype_link: "edit",
  export_node: "read",
  catalog_extract: "read",
  design_screen: "create",
  design_find_screen: "read",
  design_review: "read",
  _delete_check: "full",
  _delete_apply: "full",
};
export function requiredAccess(command: Command, input: unknown): Access {
  if (command === "design_screen" && (input as Input<"design_screen">).dryRun)
    return "read";
  return commandAccess[command];
}
export function permitted(mode: Access, required: Access) {
  const levels = access.options;
  return levels.indexOf(mode) >= levels.indexOf(required);
}
