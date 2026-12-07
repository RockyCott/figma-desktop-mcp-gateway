import { type Input } from "../../../packages/protocol/src/commands.js";
import { GatewayError } from "../../../packages/protocol/src/wire.js";

type Appearance = Partial<Input<"node_update">>;
type Parent = PageNode | FrameNode | ComponentNode | SectionNode;
export const testSuffix = " - prueba IA";
export const missing = () =>
  new GatewayError(
    "NODE_NOT_FOUND",
    "The node was not found in this Figma file.",
  );
export const invalid = (message: string) =>
  new GatewayError("INVALID_NODE_TYPE", message);
export const unsupported = (message: string) =>
  new GatewayError("UNSUPPORTED_CAPABILITY", message);
export const short = (value: string, max = 160) => value.slice(0, max);
export const rgb = (hex: string): RGB => ({
  r: parseInt(hex.slice(1, 3), 16) / 255,
  g: parseInt(hex.slice(3, 5), 16) / 255,
  b: parseInt(hex.slice(5, 7), 16) / 255,
});

export async function nodeById(id: string) {
  const node = await figma.getNodeByIdAsync(id);
  if (!node) throw missing();
  return node;
}
export async function pageById(id: string) {
  const node = await nodeById(id);
  if (node.type !== "PAGE")
    throw invalid("The target ID must refer to a page.");
  await node.loadAsync();
  return node;
}
export async function sceneById(id: string): Promise<SceneNode> {
  const node = await nodeById(id);
  if (node.type === "DOCUMENT" || node.type === "PAGE")
    throw invalid("The target ID must refer to a layer.");
  return node;
}
export async function parentById(id: string): Promise<Parent> {
  const node = await nodeById(id);
  if (node.type === "PAGE") await node.loadAsync();
  if (
    node.type === "PAGE" ||
    node.type === "FRAME" ||
    node.type === "COMPONENT" ||
    node.type === "SECTION"
  )
    return node;
  throw invalid("Use a page, section, frame, or component as the parent.");
}
export function pageOf(node: BaseNode): PageNode | null {
  let current: BaseNode | null = node;
  while (current && current.type !== "PAGE") current = current.parent;
  return current?.type === "PAGE" ? current : null;
}

export function summarize(
  node: BaseNode,
  design = false,
): Record<string, unknown> {
  const info: Record<string, unknown> = {
    id: node.id,
    type: node.type,
    name: short(node.name),
    parentId: node.parent?.id,
  };
  if ("children" in node) info.childCount = node.children.length;
  if ("width" in node)
    Object.assign(info, {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      visible: node.visible,
    });
  if (!design) return info;
  if ("fills" in node && Array.isArray(node.fills))
    info.fills = node.fills.slice(0, 8);
  if ("strokes" in node) {
    info.strokes = node.strokes.slice(0, 8);
    info.strokeWeight = node.strokeWeight;
  }
  if ("layoutMode" in node)
    Object.assign(info, {
      layoutMode: node.layoutMode,
      layoutSizingHorizontal: node.layoutSizingHorizontal,
      layoutSizingVertical: node.layoutSizingVertical,
      itemSpacing: node.itemSpacing,
      padding: [
        node.paddingTop,
        node.paddingRight,
        node.paddingBottom,
        node.paddingLeft,
      ],
      alignment: [node.primaryAxisAlignItems, node.counterAxisAlignItems],
      clipsContent: node.clipsContent,
      minWidth: node.minWidth,
      maxWidth: node.maxWidth,
      minHeight: node.minHeight,
      maxHeight: node.maxHeight,
    });
  if ("constraints" in node) info.constraints = node.constraints;
  if ("boundVariables" in node) info.boundVariables = node.boundVariables;
  if ("fillStyleId" in node)
    Object.assign(info, {
      fillStyleId: node.fillStyleId,
      strokeStyleId: "strokeStyleId" in node ? node.strokeStyleId : undefined,
    });
  if (node.type === "TEXT")
    Object.assign(info, {
      text: short(node.characters, 1500),
      textLength: node.characters.length,
      fontName: node.fontName === figma.mixed ? "mixed" : node.fontName,
      fontSize: node.fontSize === figma.mixed ? "mixed" : node.fontSize,
      textStyleId:
        node.textStyleId === figma.mixed ? "mixed" : node.textStyleId,
      hasMissingFont: node.hasMissingFont,
      textAutoResize: node.textAutoResize,
    });
  if (node.type === "INSTANCE")
    info.componentProperties = node.componentProperties;
  if ("opacity" in node)
    Object.assign(info, { opacity: node.opacity, blendMode: node.blendMode });
  if ("cornerRadius" in node) info.cornerRadius = node.cornerRadius;
  const screenKey = node.getPluginData("screenKey");
  if (screenKey) info.screenKey = screenKey;
  return info;
}

export function* walk(
  root: BaseNode,
  depthLimit = Infinity,
  includeRoot = false,
) {
  const frames: {
    node: BaseNode;
    depth: number;
    index: number;
    children?: readonly BaseNode[];
  }[] = [{ node: root, depth: 0, index: -1 }];
  while (frames.length) {
    const cursor = frames[frames.length - 1]!;
    if (cursor.index === -1) {
      cursor.index = 0;
      if (includeRoot || cursor.depth > 0)
        yield { node: cursor.node, depth: cursor.depth };
    }
    if (cursor.depth >= depthLimit || !("children" in cursor.node)) {
      frames.pop();
      continue;
    }
    const children = (cursor.children ??= cursor.node.children);
    const child = children[cursor.index++];
    if (child) frames.push({ node: child, depth: cursor.depth + 1, index: -1 });
    else frames.pop();
  }
}

export function collect(
  root: BaseNode,
  depth: number,
  includeRoot: boolean,
  offset: number,
  limit: number,
  match: (node: BaseNode) => boolean = () => true,
  design = false,
) {
  const nodes = [];
  let scanned = 0;
  let matched = 0;
  const scanLimit = 6000;
  for (const entry of walk(root, depth, includeRoot)) {
    if (++scanned > scanLimit)
      return { nodes, nextOffset: null, truncated: true, scanned: scanLimit };
    if (!match(entry.node) || matched++ < offset) continue;
    if (nodes.length === limit)
      return {
        nodes,
        nextOffset: offset + nodes.length,
        truncated: false,
        scanned,
      };
    nodes.push({ ...summarize(entry.node, design), depth: entry.depth });
  }
  return { nodes, nextOffset: null, truncated: false, scanned };
}

export async function loadFont(font: FontName) {
  try {
    await figma.loadFontAsync(font);
  } catch {
    throw new GatewayError(
      "FONT_UNAVAILABLE",
      "Figma could not load " +
        font.family +
        " " +
        font.style +
        ". Use figma_text_fonts to find installed alternatives.",
    );
  }
}

export function validateAppearance(type: SceneNode["type"], input: Appearance) {
  if (
    (input.text !== undefined || input.font || input.fontSize !== undefined) &&
    type !== "TEXT"
  ) {
    throw invalid("Text characters, font and font size require a text node.");
  }
  if (
    input.layout &&
    !["FRAME", "COMPONENT", "INSTANCE", "COMPONENT_SET"].includes(type)
  ) {
    throw invalid(
      "Auto Layout requires a frame, component, component set or instance.",
    );
  }
  if (
    input.radius !== undefined &&
    ![
      "FRAME",
      "COMPONENT",
      "INSTANCE",
      "COMPONENT_SET",
      "RECTANGLE",
      "VECTOR",
      "POLYGON",
      "STAR",
    ].includes(type)
  ) {
    throw invalid("This layer type does not support corner radius.");
  }
  if (
    input.fill &&
    ["GROUP", "SECTION", "SLICE", "INSTANCE", "COMPONENT_SET"].includes(type)
  ) {
    throw invalid(
      "This layer type does not support direct solid fills in the gateway.",
    );
  }
  if (input.stroke && ["GROUP", "SECTION", "SLICE", "INSTANCE"].includes(type))
    throw invalid("This layer type does not support direct strokes.");
}

export async function applyAppearance(node: SceneNode, input: Appearance) {
  validateAppearance(node.type, input);
  if (
    node.type === "TEXT" &&
    (input.text !== undefined || input.font || input.fontSize !== undefined)
  ) {
    const fonts =
      node.fontName === figma.mixed
        ? node.getRangeAllFontNames(0, node.characters.length)
        : [node.fontName];
    for (const font of fonts) await loadFont(font);
    if (input.font) {
      await loadFont(input.font);
      node.fontName = input.font;
    }
    if (input.fontSize !== undefined) node.fontSize = input.fontSize;
    if (input.text !== undefined) node.characters = input.text;
  }
  if (input.name !== undefined) node.name = input.name;
  if (input.fill && "fills" in node)
    node.fills = [{ type: "SOLID", color: rgb(input.fill) }];
  if (input.stroke && "strokes" in node)
    node.strokes = [{ type: "SOLID", color: rgb(input.stroke) }];
  if (
    input.radius !== undefined &&
    (node.type === "FRAME" ||
      node.type === "COMPONENT" ||
      node.type === "INSTANCE" ||
      node.type === "COMPONENT_SET" ||
      node.type === "RECTANGLE" ||
      node.type === "VECTOR" ||
      node.type === "POLYGON" ||
      node.type === "STAR")
  )
    node.cornerRadius = input.radius;
  if (input.layout && "layoutMode" in node) {
    const settings = input.layout;
    node.layoutMode = settings.mode;
    if (settings.mode !== "NONE") {
      if (settings.gap !== undefined) node.itemSpacing = settings.gap;
      if (settings.padding !== undefined) {
        node.paddingTop =
          node.paddingRight =
          node.paddingBottom =
          node.paddingLeft =
            settings.padding;
      }
      if (settings.align !== undefined)
        node.primaryAxisAlignItems = settings.align;
      if (settings.crossAlign !== undefined)
        node.counterAxisAlignItems = settings.crossAlign;
    }
    if (settings.clip !== undefined && "clipsContent" in node)
      node.clipsContent = settings.clip;
  }
  // Enabling Auto Layout can switch a new frame to HUG and discard its initial dimensions.
  const autoLayout =
    input.layout && input.layout.mode !== "NONE" ? input.layout : undefined;
  const sizingHorizontal =
    input.sizingHorizontal ??
    (autoLayout &&
    (autoLayout.hugWidth !== undefined || input.width !== undefined)
      ? autoLayout.hugWidth
        ? "HUG"
        : "FIXED"
      : undefined);
  const sizingVertical =
    input.sizingVertical ??
    (autoLayout &&
    (autoLayout.hugHeight !== undefined || input.height !== undefined)
      ? autoLayout.hugHeight
        ? "HUG"
        : "FIXED"
      : undefined);
  if ("layoutSizingHorizontal" in node && sizingHorizontal === "FIXED")
    node.layoutSizingHorizontal = "FIXED";
  if ("layoutSizingVertical" in node && sizingVertical === "FIXED")
    node.layoutSizingVertical = "FIXED";
  if (input.width !== undefined || input.height !== undefined) {
    if (!("resize" in node)) throw invalid("This layer cannot be resized.");
    node.resize(
      input.width ?? node.width,
      input.height ?? Math.max(0.01, node.height),
    );
  }
  if ("layoutPositioning" in node && input.positioning !== undefined)
    node.layoutPositioning = input.positioning;
  if ("layoutSizingHorizontal" in node && sizingHorizontal !== undefined)
    node.layoutSizingHorizontal = sizingHorizontal;
  if ("layoutSizingVertical" in node && sizingVertical !== undefined)
    node.layoutSizingVertical = sizingVertical;
  if (input.x !== undefined) node.x = input.x;
  if (input.y !== undefined) node.y = input.y;
}

async function resolveComponent(componentId?: string, key?: string) {
  if (componentId) {
    const component = await figma.getNodeByIdAsync(componentId);
    if (component?.type === "COMPONENT")
      return {
        component,
        source: component.remote ? "already-imported" : "local",
      };
    if (!key)
      throw new GatewayError(
        "COMPONENT_NOT_IMPORTABLE",
        "The local component ID is unavailable in this file.",
      );
  }
  if (key) {
    try {
      return {
        component: await figma.importComponentByKeyAsync(key),
        source: "published-key",
      };
    } catch {
      throw new GatewayError(
        "COMPONENT_NOT_IMPORTABLE",
        "Figma could not import this library key. Verify publication and library access or transfer it manually.",
      );
    }
  }
  throw new GatewayError(
    "COMPONENT_NOT_IMPORTABLE",
    "Provide a target-file component ID or a published key.",
  );
}

export async function createLayer(
  parent: Parent,
  input: Input<"node_create"> | Omit<Input<"node_create">, "parentId">,
) {
  validateAppearance(input.type, input);
  let created: SceneNode | undefined;
  let source: string | undefined;
  try {
    switch (input.type) {
      case "FRAME": {
        const frame = figma.createFrame();
        frame.fills = [];
        created = frame;
        break;
      }
      case "SECTION":
        created = figma.createSection();
        break;
      case "TEXT":
        created = figma.createText();
        break;
      case "RECTANGLE":
        created = figma.createRectangle();
        break;
      case "ELLIPSE":
        created = figma.createEllipse();
        break;
      case "LINE":
        created = figma.createLine();
        break;
      case "VECTOR":
        created = figma.createVector();
        break;
      case "COMPONENT":
        created = figma.createComponent();
        break;
      case "INSTANCE": {
        const resolved = await resolveComponent(
          input.componentId,
          input.componentKey,
        );
        created = resolved.component.createInstance();
        source = resolved.source;
        break;
      }
    }
    parent.appendChild(created);
    await applyAppearance(created, input);
    return { node: created, source };
  } catch (error) {
    created?.remove();
    throw error;
  }
}

export function normalizedBinary(bytes: Uint8Array) {
  if (bytes.byteLength > 4_000_000)
    throw new GatewayError(
      "PAYLOAD_TOO_LARGE",
      "The export is over 4 MB. Reduce scale or export a smaller layer.",
    );
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const chunks: string[] = [];
  let chunk = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!,
      b = bytes[i + 1] ?? 0,
      c = bytes[i + 2] ?? 0;
    chunk += alphabet[a >> 2]! + alphabet[((a & 3) << 4) | (b >> 4)]!;
    chunk += i + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)]! : "=";
    chunk += i + 2 < bytes.length ? alphabet[c & 63]! : "=";
    if (chunk.length === 16384) {
      chunks.push(chunk);
      chunk = "";
    }
  }
  chunks.push(chunk);
  return chunks.join("");
}
