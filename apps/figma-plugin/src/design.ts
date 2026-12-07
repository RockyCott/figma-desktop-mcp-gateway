import type { Input } from "../../../packages/protocol/src/commands.js";
import { GatewayError } from "../../../packages/protocol/src/wire.js";
import { bindFill } from "./catalog.js";
import {
  collect,
  createLayer,
  invalid,
  loadFont,
  pageById,
  parentById,
  sceneById,
  short,
  validateAppearance,
  walk,
} from "./nodes.js";

export async function findScreen(input: Input<"design_find_screen">) {
  const page = await pageById(input.pageId);
  const result = collect(
    page,
    Infinity,
    false,
    0,
    3,
    (node) => node.getPluginData("screenKey") === input.key,
  );
  if (result.nodes.length > 1)
    throw new GatewayError(
      "DOCUMENT_REFERENCE_AMBIGUOUS",
      "Duplicate screen key on this page. Inspect candidate nodes before editing.",
      { nodes: result.nodes },
    );
  return result;
}

export async function screen(
  input: Input<"design_screen">,
  check: () => void,
  progress: (current: number, total: number, message: string) => void,
) {
  const parent = await parentById(input.parentId);
  const spec = input.spec;
  const layers = new Map<string, (typeof spec.layers)[number]>();
  const variables = new Map<string, Variable>();
  const result = collect(
    parent,
    Infinity,
    false,
    0,
    1,
    (node) => node.getPluginData("screenKey") === spec.key,
  );
  if (result.nodes.length)
    throw new GatewayError(
      "CONFLICT",
      "The target already contains this screen key. Inspect that screen before modifying it.",
    );
  if (result.truncated)
    throw new GatewayError(
      "BUSY",
      "The parent is too large to verify screen key uniqueness. Use a smaller section.",
    );
  for (const layer of spec.layers) {
    check();
    if (layers.has(layer.key))
      throw new GatewayError(
        "INVALID_REQUEST",
        "Duplicate layer key " + layer.key,
      );
    if (
      layer.parent &&
      !["FRAME", "SECTION", "COMPONENT"].includes(
        layers.get(layer.parent)?.type ?? "",
      )
    ) {
      throw invalid(
        "Layer " +
          layer.key +
          " must reference a previously declared container.",
      );
    }
    validateAppearance(layer.type, layer);
    if (layer.type === "TEXT")
      await loadFont(layer.font ?? { family: "Inter", style: "Regular" });
    if (layer.type === "INSTANCE") {
      if (!layer.componentId && !layer.componentKey)
        throw invalid(
          "Layer " +
            layer.key +
            " needs a local component ID or published key.",
        );
      if (
        layer.componentId &&
        !layer.componentKey &&
        (await figma.getNodeByIdAsync(layer.componentId))?.type !== "COMPONENT"
      ) {
        throw new GatewayError(
          "COMPONENT_NOT_IMPORTABLE",
          "The supplied local component ID is unavailable: " +
            layer.componentId,
        );
      }
    }
    if (layer.fillVariableId && !variables.has(layer.fillVariableId)) {
      const variable = await figma.variables.getVariableByIdAsync(
        layer.fillVariableId,
      );
      if (!variable || variable.resolvedType !== "COLOR")
        throw invalid(
          "A fill token must identify a local or imported color variable.",
        );
      variables.set(layer.fillVariableId, variable);
    }
    layers.set(layer.key, layer);
  }
  check();
  const preview = {
    key: spec.key,
    parentId: parent.id,
    count: layers.size + 1,
    order: [...layers.keys()],
  };
  if (input.dryRun)
    return {
      ...preview,
      status: "validated",
      warnings: [
        "Published component keys are verified when Figma imports them.",
      ],
    };
  const { node: frame } = await createLayer(parent, {
    type: "FRAME",
    name: spec.name,
    width: spec.width,
    height: spec.height,
    fill: spec.fill,
    layout: spec.layout,
  });
  if (frame.type !== "FRAME") throw invalid("Screen root must be a frame.");
  const created = new Map<string, SceneNode>();
  const sources: Record<string, string> = Object.create(null);
  try {
    frame.setPluginData("screenKey", spec.key);
    let completed = 1;
    for (const [key, definition] of layers) {
      check();
      const container = definition.parent
        ? created.get(definition.parent)
        : frame;
      if (
        !container ||
        (container.type !== "FRAME" &&
          container.type !== "COMPONENT" &&
          container.type !== "SECTION")
      )
        throw invalid("Layer container is unavailable.");
      const layer = await createLayer(container, definition);
      if (definition.fillVariableId)
        await bindFill(layer.node, variables.get(definition.fillVariableId)!);
      created.set(key, layer.node);
      if (layer.source) sources[key] = layer.source;
      if (++completed % 8 === 0 || completed === layers.size + 1) {
        progress(
          completed,
          layers.size + 1,
          "Creating " + short(definition.name ?? key),
        );
        await Promise.resolve();
      }
    }
    check();
    return {
      ...preview,
      status: "created",
      nodeId: frame.id,
      layerIds: Object.fromEntries(
        [...created].map(([key, node]) => [key, node.id]),
      ),
      sources,
    };
  } catch (error) {
    frame.remove();
    if (error instanceof GatewayError) throw error;
    throw new GatewayError(
      "PARTIAL_FAILURE",
      "Screen creation stopped and its root was removed. Imported Figma assets can remain in the file.",
    );
  }
}

export async function review(input: Input<"design_review">) {
  const root = await sceneById(input.nodeId);
  const findings: {
    nodeId: string;
    kind: "deterministic" | "heuristic";
    issue: string;
  }[] = [];
  let scanned = 0;
  const seen = new Set<string>();
  for (const { node } of walk(root, 16, true)) {
    if (++scanned > 1600 || findings.length >= 70) break;
    if (node.type === "TEXT" && node.hasMissingFont)
      findings.push({
        nodeId: node.id,
        kind: "deterministic",
        issue: "Text uses an unavailable font.",
      });
    if (node.type === "TEXT" && node.textAutoResize === "NONE")
      findings.push({
        nodeId: node.id,
        kind: "heuristic",
        issue: "Fixed-size text may clip when copy changes.",
      });
    if (node.type === "RECTANGLE" && node.name === "Rectangle")
      findings.push({
        nodeId: node.id,
        kind: "heuristic",
        issue: "Descriptive layer naming may improve handoff.",
      });
    if (node.type === "INSTANCE" && !(await node.getMainComponentAsync()))
      findings.push({
        nodeId: node.id,
        kind: "deterministic",
        issue: "Instance main component is unavailable.",
      });
    if (node.type === "COMPONENT") {
      if (seen.has(node.name))
        findings.push({
          nodeId: node.id,
          kind: "heuristic",
          issue: "Another component has the same name.",
        });
      seen.add(node.name);
    }
    if (
      "layoutMode" in node &&
      node.layoutMode !== "NONE" &&
      !node.boundVariables?.itemSpacing &&
      node.itemSpacing > 0
    ) {
      findings.push({
        nodeId: node.id,
        kind: "deterministic",
        issue: "Auto Layout spacing has no bound variable.",
      });
    }
  }
  return {
    scanned: Math.min(scanned, 1600),
    truncated: scanned > 1600 || findings.length >= 70,
    findings: findings.slice(0, 70),
  };
}
