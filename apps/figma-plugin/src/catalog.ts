import type { Input } from "../../../packages/protocol/src/commands.js";
import type { CatalogSnapshot } from "../../../packages/protocol/src/catalog.js";
import { GatewayError } from "../../../packages/protocol/src/wire.js";
import {
  invalid,
  pageById,
  rgb,
  sceneById,
  short,
  summarize,
  walk,
} from "./nodes.js";

type Entry = CatalogSnapshot["entries"][number];

async function styles() {
  const groups = await Promise.all([
    figma.getLocalPaintStylesAsync(),
    figma.getLocalTextStylesAsync(),
    figma.getLocalEffectStylesAsync(),
    figma.getLocalGridStylesAsync(),
  ]);
  return groups.flat();
}

export async function tokens(
  kind: Input<"token_list">["kind"],
  cap = 1000,
): Promise<Entry[]> {
  if (kind === "style") {
    return (await styles()).slice(0, cap).map((style) => ({
      id: style.id,
      key: style.key,
      name: short(style.name),
      kind,
      importability: "unknown",
      details: {
        type: style.type,
        description: short(style.description, 400),
        ...(style.type === "PAINT" ? { paints: style.paints.slice(0, 6) } : {}),
        ...(style.type === "TEXT"
          ? {
              fontName: style.fontName,
              fontSize: style.fontSize,
              lineHeight: style.lineHeight,
              letterSpacing: style.letterSpacing,
            }
          : {}),
        ...(style.type === "EFFECT"
          ? { effects: style.effects.slice(0, 6) }
          : {}),
        ...(style.type === "GRID"
          ? { grids: style.layoutGrids.slice(0, 6) }
          : {}),
      },
    }));
  }
  if (kind === "collection") {
    return (await figma.variables.getLocalVariableCollectionsAsync())
      .slice(0, cap)
      .map((collection) => ({
        id: collection.id,
        name: short(collection.name),
        key: collection.key,
        kind,
        importability: "unknown",
        details: {
          defaultModeId: collection.defaultModeId,
          modes: collection.modes,
          remote: collection.remote,
        },
      }));
  }
  if (kind === "library") {
    try {
      return (
        await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync()
      )
        .slice(0, cap)
        .map((collection) => ({
          id: collection.key,
          key: collection.key,
          name: short(collection.name),
          kind,
          importability: "reference-only",
          details: { libraryName: short(collection.libraryName) },
        }));
    } catch {
      throw new GatewayError(
        "LIBRARY_UNAVAILABLE",
        "Figma could not list accessible library variable collections.",
      );
    }
  }
  return (await figma.variables.getLocalVariablesAsync())
    .slice(0, cap)
    .map((variable) => ({
      id: variable.id,
      key: variable.key,
      kind,
      name: short(variable.name),
      importability: "unknown",
      details: {
        type: variable.resolvedType,
        collectionId: variable.variableCollectionId,
        valuesByMode: variable.valuesByMode,
        description: short(variable.description, 400),
        scopes: variable.scopes,
      },
    }));
}

export async function extractCatalog(
  input: Input<"catalog_extract">,
  step: (current: number, total: number, message: string) => void,
  check: () => void,
  testOnly: boolean,
) {
  const result: Entry[] = [];
  const warnings: string[] = [];
  if (testOnly)
    warnings.push(
      "Test mode excluded document-wide styles, variables and libraries.",
    );
  let scanned = 0;
  let remainingInstanceLookups = 160;
  let unresolvedInstances = false;
  let complete = true;
  const add = (entry: Entry) => {
    if (result.length < input.limit) result.push(entry);
    else complete = false;
  };
  for (const [index, id] of input.pageIds.entries()) {
    check();
    const page = await pageById(id);
    add({
      id,
      name: short(page.name) || "Untitled page",
      pageId: id,
      kind: "page",
      importability: "reference-only",
      details: {
        flowStarts: page.flowStartingPoints.slice(0, 25).map((flow) => ({
          name: short(flow.name),
          nodeId: flow.nodeId,
        })),
      },
    });
    const publishedKeys = new Set<string>();
    for (const { node } of walk(page)) {
      if (++scanned > 9000 || result.length >= input.limit) {
        complete = false;
        break;
      }
      if (node.type === "COMPONENT" || node.type === "COMPONENT_SET") {
        const set = node.type === "COMPONENT_SET";
        add({
          id: node.id,
          name: short(node.name),
          key: node.key || undefined,
          pageId: id,
          kind: set ? "component-set" : "component",
          importability: node.remote
            ? "published"
            : node.key
              ? "unknown"
              : "local-only",
          details: {
            description: short(node.description, 800),
            ...(set || node.parent?.type !== "COMPONENT_SET"
              ? { properties: node.componentPropertyDefinitions }
              : { variant: node.variantProperties }),
            ...(set
              ? {
                  variants: node.children
                    .slice(0, 25)
                    .map((child) => summarize(child)),
                }
              : {}),
          },
        });
      }
      if (node.type === "INSTANCE") {
        if (remainingInstanceLookups > 0) {
          remainingInstanceLookups--;
          try {
            const source = await node.getMainComponentAsync();
            if (
              source?.remote &&
              source.key &&
              !publishedKeys.has(source.key)
            ) {
              publishedKeys.add(source.key);
              const set =
                source.parent?.type === "COMPONENT_SET"
                  ? source.parent.name
                  : undefined;
              add({
                id: node.id,
                name:
                  short(set ? set + " / " + source.name : source.name) ||
                  "Published component",
                key: source.key,
                pageId: id,
                kind: "component",
                importability: "published",
                details: {
                  source: "placed-instance",
                  instanceName: short(node.name),
                  description: short(source.description, 800),
                  variant: source.variantProperties,
                  ...(set ? { componentSet: short(set) } : {}),
                },
              });
            }
          } catch {
            unresolvedInstances = true;
          }
          check();
        } else {
          unresolvedInstances = true;
        }
      }
      if (node.type === "SECTION")
        add({
          id: node.id,
          name: short(node.name),
          kind: "section",
          pageId: id,
          importability: "reference-only",
        });
      if (
        node.type === "FRAME" &&
        (node.parent?.type === "PAGE" || node.parent?.type === "SECTION")
      ) {
        add({
          id: node.id,
          name: short(node.name),
          kind: "screen",
          pageId: id,
          importability: "reference-only",
          details: summarize(node, true),
        });
      }
    }
    step(index + 1, input.pageIds.length + 1, "Indexed " + short(page.name));
  }
  for (const kind of testOnly
    ? []
    : (["style", "collection", "variable", "library"] as const)) {
    check();
    if (result.length >= input.limit) {
      complete = false;
      break;
    }
    try {
      for (const entry of await tokens(kind, input.limit - result.length + 1))
        add(entry);
    } catch (error) {
      if (kind !== "library") throw error;
      warnings.push("Published variable libraries could not be listed.");
    }
  }
  if (unresolvedInstances) {
    complete = false;
    warnings.push(
      "Some placed instances could not be resolved. Save fewer pages or a page with the specific components you need.",
    );
  }
  if (!complete)
    warnings.push(
      "Snapshot may be incomplete. Check page scope, scan and result limits, and library access.",
    );
  step(
    input.pageIds.length + 1,
    input.pageIds.length + 1,
    "Catalog extraction complete",
  );
  return { entries: result, complete, pages: input.pageIds, warnings };
}

export async function bindFill(
  node: SceneNode,
  variable: Variable,
  field: "fill" | "stroke" = "fill",
) {
  const key = field === "fill" ? "fills" : "strokes";
  const paints =
    key === "fills" && "fills" in node
      ? node.fills
      : key === "strokes" && "strokes" in node
        ? node.strokes
        : null;
  if (!Array.isArray(paints) || variable.resolvedType !== "COLOR")
    throw invalid(
      "A color variable and a node with solid paints are required.",
    );
  const first = paints[0] ?? { type: "SOLID", color: rgb("#000000") };
  if (first.type !== "SOLID") throw invalid("The first paint must be solid.");
  const next = [
    figma.variables.setBoundVariableForPaint(first, "color", variable),
    ...paints.slice(1),
  ];
  if (key === "fills" && "fills" in node) node.fills = next;
  else if ("strokes" in node) node.strokes = next;
}

export async function applyToken(input: Input<"token_apply">) {
  const node = await sceneById(input.nodeId);
  const { field } = input;
  if (input.kind === "variable") {
    let variable = input.id
      ? await figma.variables.getVariableByIdAsync(input.id)
      : null;
    if (!variable && input.key) {
      try {
        variable = await figma.variables.importVariableByKeyAsync(input.key);
      } catch {
        throw new GatewayError(
          "LIBRARY_UNAVAILABLE",
          "Figma could not import that variable key.",
        );
      }
    }
    if (!variable)
      throw new GatewayError(
        "NODE_NOT_FOUND",
        "The variable was not found in the target file.",
      );
    if (field === "fill" || field === "stroke")
      await bindFill(node, variable, field);
    else if (field === "text" || field === "effect" || field === "grid")
      throw unsupportedBinding();
    else node.setBoundVariable(field, variable);
    return { id: node.id, variableId: variable.id, field };
  }
  let style = input.id ? await figma.getStyleByIdAsync(input.id) : null;
  if (!style && input.key) {
    try {
      style = await figma.importStyleByKeyAsync(input.key);
    } catch {
      throw new GatewayError(
        "LIBRARY_UNAVAILABLE",
        "Figma could not import that style key.",
      );
    }
  }
  if (!style)
    throw new GatewayError(
      "NODE_NOT_FOUND",
      "The style was not found in the target file.",
    );
  if (
    field === "fill" &&
    style.type === "PAINT" &&
    "setFillStyleIdAsync" in node
  )
    await node.setFillStyleIdAsync(style.id);
  else if (
    field === "stroke" &&
    style.type === "PAINT" &&
    "setStrokeStyleIdAsync" in node
  )
    await node.setStrokeStyleIdAsync(style.id);
  else if (field === "text" && style.type === "TEXT" && node.type === "TEXT") {
    try {
      const fonts =
        node.fontName === figma.mixed
          ? node.getRangeAllFontNames(0, node.characters.length)
          : [node.fontName];
      await Promise.all(
        [...fonts, style.fontName].map((font) => figma.loadFontAsync(font)),
      );
    } catch {
      throw new GatewayError(
        "FONT_UNAVAILABLE",
        "One of the text or style fonts is unavailable in Figma.",
      );
    }
    await node.setTextStyleIdAsync(style.id);
  } else if (
    field === "effect" &&
    style.type === "EFFECT" &&
    "setEffectStyleIdAsync" in node
  )
    await node.setEffectStyleIdAsync(style.id);
  else if (
    field === "grid" &&
    style.type === "GRID" &&
    "setGridStyleIdAsync" in node
  )
    await node.setGridStyleIdAsync(style.id);
  else throw unsupportedBinding();
  return { id: node.id, styleId: style.id, field };
}

function unsupportedBinding() {
  return invalid(
    "The selected field, token type and node type do not support this binding.",
  );
}
