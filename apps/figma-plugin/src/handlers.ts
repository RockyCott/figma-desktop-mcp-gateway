import type {
  Command,
  Input,
} from "../../../packages/protocol/src/commands.js";
import { GatewayError } from "../../../packages/protocol/src/wire.js";
import { styleCreate, variableCreate, textStyleRange } from "./authoring.js";
import { applyToken, extractCatalog, tokens } from "./catalog.js";
import { findScreen, review, screen } from "./design.js";
import {
  applyAppearance,
  collect,
  createLayer,
  invalid,
  normalizedBinary,
  pageById,
  pageOf,
  parentById,
  sceneById,
  short,
  summarize,
  testSuffix,
  walk,
} from "./nodes.js";

export type Context = {
  check(): void;
  step(current: number, total: number, message: string): void;
  revision(): number;
  testOnly: boolean;
  testPages: Set<string>;
};

function paginate<T>(items: ArrayLike<T>, offset: number, limit: number) {
  return {
    entries: Array.prototype.slice.call(items, offset, offset + limit) as T[],
    nextOffset: items.length > offset + limit ? offset + limit : null,
  };
}
async function siblings(ids: string[]) {
  if (new Set(ids).size !== ids.length)
    throw invalid("Node IDs must be distinct.");
  const nodes = await Promise.all(ids.map(sceneById));
  const parent = nodes[0]?.parent;
  if (
    !parent ||
    parent.type === "DOCUMENT" ||
    nodes.some((node) => node.parent?.id !== parent.id)
  )
    throw invalid("Select sibling nodes with the same parent.");
  return { nodes, parent };
}

async function deleteState(input: Input<"_delete_check">, ctx: Context) {
  const node = await sceneById(input.nodeId);
  if (pageOf(node)?.id !== figma.currentPage.id)
    throw invalid("Navigate to the node's page before preparing a deletion.");
  const snapshots = [];
  for (const { node: child } of walk(node, Infinity, true)) {
    if (snapshots.length >= 100)
      throw new GatewayError(
        "BUSY",
        "Delete plans support up to 100 layers. Inspect and split the change.",
      );
    if (["COMPONENT", "COMPONENT_SET"].includes(child.type))
      throw invalid(
        "Deletion of shared component definitions is outside the supported plan.",
      );
    snapshots.push(summarize(child, true));
  }
  const fingerprint = JSON.stringify(snapshots);
  if (fingerprint.length > 512_000)
    throw new GatewayError(
      "BUSY",
      "Too many affected properties for a safe delete plan.",
    );
  return {
    node,
    fingerprint,
    revision: ctx.revision(),
    affected: snapshots.length,
    name: short(node.name) || "Untitled layer",
  };
}

type Handlers = {
  [K in Command]: (
    input: Input<K>,
    context: Context,
  ) => unknown | Promise<unknown>;
};
export const handlers: Handlers = {
  document_info(_input, ctx) {
    return {
      name: short(figma.root.name),
      editor: figma.editorType,
      page: summarize(figma.currentPage),
      pageCount: ctx.testOnly ? ctx.testPages.size : figma.root.children.length,
      revision: ctx.revision(),
    };
  },
  page_list({ offset, limit }, ctx) {
    const pages = ctx.testOnly
      ? figma.root.children.filter(({ id }) => ctx.testPages.has(id))
      : figma.root.children;
    const { entries, nextOffset } = paginate(pages, offset, limit);
    return {
      entries: entries.map(({ id, name }) => ({ id, name: short(name) })),
      nextOffset,
    };
  },
  async page_create({ name }, ctx) {
    if (ctx.testOnly && !name.endsWith(testSuffix))
      throw new GatewayError(
        "PERMISSION_DENIED",
        "Test pages must end with " + testSuffix,
      );
    const page = figma.createPage();
    page.name = name;
    if (ctx.testOnly) {
      ctx.testPages.add(page.id);
      await figma.setCurrentPageAsync(page);
    }
    return { id: page.id, name: page.name };
  },
  async page_rename({ pageId, name }, ctx) {
    if (ctx.testOnly && !name.endsWith(testSuffix))
      throw new GatewayError(
        "PERMISSION_DENIED",
        "Keep the test page suffix " + testSuffix,
      );
    const page = await pageById(pageId);
    page.name = name;
    return { id: page.id, name };
  },
  async page_navigate({ pageId }) {
    const page = await pageById(pageId);
    await figma.setCurrentPageAsync(page);
    return { id: page.id, name: page.name };
  },
  async node_inspect(input) {
    const node = await sceneById(input.nodeId);
    const data = collect(
      node,
      input.depth,
      false,
      input.offset,
      input.limit,
      undefined,
      input.fields === "design",
    );
    if (node.type === "INSTANCE") {
      const main = await node.getMainComponentAsync();
      return {
        ...data,
        root: {
          ...summarize(node, input.fields === "design"),
          component: main && {
            id: main.id,
            key: main.key,
            remote: main.remote,
            name: main.name,
          },
        },
      };
    }
    return { ...data, root: summarize(node, input.fields === "design") };
  },
  async node_search(input) {
    const page = await pageById(input.pageId);
    const query = input.query.toLowerCase();
    return collect(
      page,
      Infinity,
      false,
      input.offset,
      input.limit,
      (node) =>
        (!input.type || node.type === input.type.toUpperCase()) &&
        node.name.toLowerCase().includes(query),
    );
  },
  async node_select(input) {
    const page = await pageById(input.pageId);
    const nodes = await Promise.all(input.nodeIds.map(sceneById));
    if (nodes.some((node) => pageOf(node)?.id !== page.id))
      throw invalid("All selected layers must be on the target page.");
    await figma.setCurrentPageAsync(page);
    page.selection = nodes;
    if (input.focus && nodes.length)
      figma.viewport.scrollAndZoomIntoView(nodes);
    return { pageId: page.id, selected: nodes.map(({ id }) => id) };
  },
  async node_create(input) {
    const { node, source } = await createLayer(
      await parentById(input.parentId),
      input,
    );
    return { ...summarize(node, true), source };
  },
  async node_update(input) {
    const node = await sceneById(input.nodeId);
    await applyAppearance(node, input);
    return summarize(node, true);
  },
  async node_arrange(input) {
    const node = await sceneById(input.nodeId);
    const parent = input.parentId
      ? await parentById(input.parentId)
      : undefined;
    for (
      let ancestor: BaseNode | null = parent ?? null;
      ancestor;
      ancestor = ancestor.parent
    ) {
      if (ancestor.id === node.id)
        throw invalid(
          "A layer cannot be inserted into itself or its descendants.",
        );
    }
    const originalParent = node.parent;
    if (
      !parent &&
      input.order !== undefined &&
      (!originalParent || !("insertChild" in originalParent))
    )
      throw invalid("The original parent cannot reorder this layer.");
    const arranged = input.duplicate ? node.clone() : node;
    try {
      const target = parent ?? originalParent;
      if (target && "insertChild" in target && input.order !== undefined)
        target.insertChild(
          Math.min(input.order, target.children.length),
          arranged,
        );
      else if (parent) parent.appendChild(arranged);
      if (input.duplicate && arranged.getPluginData("screenKey"))
        arranged.setPluginData("screenKey", "");
      return summarize(arranged);
    } catch (error) {
      if (input.duplicate) arranged.remove();
      throw error;
    }
  },
  async node_group({ nodeIds, name }) {
    const { nodes, parent } = await siblings(nodeIds);
    const group = figma.group(nodes, parent);
    group.name = name;
    return summarize(group);
  },
  async node_ungroup({ nodeId }) {
    const node = await sceneById(nodeId);
    if (node.type !== "GROUP")
      throw invalid("Only plain groups can be ungrouped by this tool.");
    return { children: figma.ungroup(node).map((item) => summarize(item)) };
  },
  selection_get(_input, ctx) {
    return {
      pageId: figma.currentPage.id,
      nodes:
        ctx.testOnly && !ctx.testPages.has(figma.currentPage.id)
          ? []
          : figma.currentPage.selection
              .slice(0, 40)
              .map((node) => summarize(node, true)),
    };
  },
  async text_fonts({ query, offset, limit }) {
    const fonts = await figma.listAvailableFontsAsync();
    return paginate(
      fonts
        .map(({ fontName }) => fontName)
        .filter((item) =>
          (item.family + " " + item.style)
            .toLowerCase()
            .includes(query.toLowerCase()),
        ),
      offset,
      limit,
    );
  },
  text_style_range: textStyleRange,
  style_create: styleCreate,
  variable_create: variableCreate,
  async component_use(input) {
    const { node, source } = await createLayer(
      await parentById(input.parentId),
      {
        type: "INSTANCE",
        name: input.name,
        componentId: input.componentId,
        componentKey: input.key,
      },
    );
    return { ...summarize(node, true), source };
  },
  async component_set(input) {
    const { nodes, parent } = await siblings(input.nodeIds);
    const components = nodes.filter(
      (node): node is ComponentNode => node.type === "COMPONENT",
    );
    if (components.length !== nodes.length)
      throw invalid("All layers must be components.");
    const set = figma.combineAsVariants(components, parent);
    set.name = input.name;
    return summarize(set, true);
  },
  async component_update(input) {
    const node = await sceneById(input.nodeId);
    if (node.type !== "INSTANCE")
      throw invalid("The target must be an instance.");
    if (input.componentId) {
      const component = await sceneById(input.componentId);
      if (component.type !== "COMPONENT")
        throw invalid("The swap target must be a component.");
      node.swapComponent(component);
    }
    if (input.properties) node.setProperties(input.properties);
    return summarize(node, true);
  },
  async token_list({ kind, offset, limit }) {
    const entries = await tokens(kind, Math.min(offset + limit + 1, 2000));
    return { ...paginate(entries, offset, limit), scanLimit: 2000 };
  },
  token_apply: applyToken,
  async image_place(input) {
    const bytes = figma.base64Decode(input.base64);
    const image = figma.createImage(bytes);
    const { node } = await createLayer(await parentById(input.parentId), {
      type: "RECTANGLE",
      name: input.name,
      width: input.width,
      height: input.height,
    });
    if (node.type !== "RECTANGLE")
      throw invalid("Image fill requires a rectangle.");
    try {
      node.fills = [
        { type: "IMAGE", imageHash: image.hash, scaleMode: "FILL" },
      ];
    } catch (error) {
      node.remove();
      throw error;
    }
    return summarize(node, true);
  },
  async prototype_read({ nodeId }) {
    const node = await sceneById(nodeId);
    if (!("reactions" in node))
      throw invalid("The target does not support prototype reactions.");
    return {
      nodeId,
      reactions: node.reactions.slice(0, 40),
      flows: pageOf(node)?.flowStartingPoints.slice(0, 40),
    };
  },
  async prototype_link({ nodeId, destinationId }) {
    const [source, destination] = await Promise.all([
      sceneById(nodeId),
      sceneById(destinationId),
    ]);
    if (
      !("setReactionsAsync" in source) ||
      destination.type !== "FRAME" ||
      pageOf(source)?.id !== pageOf(destination)?.id ||
      (destination.parent?.type !== "PAGE" &&
        destination.parent?.type !== "SECTION")
    ) {
      throw invalid(
        "Use a prototype-capable source and a top-level frame on the same page.",
      );
    }
    if (
      source.reactions.some((reaction) => reaction.trigger?.type === "ON_CLICK")
    ) {
      throw new GatewayError(
        "CONFLICT",
        "The source already has an on-click reaction. Inspect it before changing the interaction.",
      );
    }
    await source.setReactionsAsync([
      ...source.reactions,
      {
        trigger: { type: "ON_CLICK" },
        actions: [
          {
            type: "NODE",
            destinationId,
            navigation: "NAVIGATE" as const,
            transition: null,
            preserveScrollPosition: false,
          },
        ],
      },
    ]);
    return { nodeId, destinationId };
  },
  async export_node(input, ctx) {
    const node = await sceneById(input.nodeId);
    const { format, scale } = input;
    if (
      ["PNG", "JPG"].includes(format) &&
      (Math.max(node.width, node.height) * scale > 4096 ||
        node.width * node.height * scale ** 2 > 8_000_000)
    ) {
      throw new GatewayError(
        "PAYLOAD_TOO_LARGE",
        "Use a lower scale. Maximum raster export is 4096 px on one side and 8 megapixels in total.",
      );
    }
    const settings: ExportSettings =
      format === "PNG" || format === "JPG"
        ? { format, constraint: { type: "SCALE", value: scale } }
        : { format };
    const bytes = await node.exportAsync(settings);
    ctx.check();
    const mimeType = {
      PNG: "image/png",
      JPG: "image/jpeg",
      SVG: "image/svg+xml",
      PDF: "application/pdf",
    }[format];
    return {
      nodeId: node.id,
      format,
      mimeType,
      bytes: bytes.byteLength,
      base64: normalizedBinary(bytes),
    };
  },
  catalog_extract(input, ctx) {
    return extractCatalog(input, ctx.step, ctx.check, ctx.testOnly);
  },
  design_screen(input, ctx) {
    return screen(input, ctx.check, ctx.step);
  },
  design_find_screen: findScreen,
  design_review: review,
  async _delete_check(input, ctx) {
    const { fingerprint, revision, affected, name } = await deleteState(
      input,
      ctx,
    );
    return { fingerprint, revision, affected, name };
  },
  async _delete_apply(input, ctx) {
    const current = await deleteState(input, ctx);
    if (
      current.revision !== input.revision ||
      current.fingerprint !== input.fingerprint ||
      input.expiresAt <= Date.now()
    ) {
      throw new GatewayError(
        "STALE_PLAN",
        "The plan expired or target changed since preview. Prepare a fresh plan.",
      );
    }
    ctx.check();
    current.node.remove();
    return { deleted: input.nodeId, affected: current.affected };
  },
};
