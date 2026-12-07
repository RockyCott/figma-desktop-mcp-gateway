import type { Input } from "../../../packages/protocol/src/commands.js";
import { GatewayError } from "../../../packages/protocol/src/wire.js";
import { invalid, loadFont, rgb, sceneById } from "./nodes.js";

export async function styleCreate(input: Input<"style_create">) {
  if (input.kind === "paint") {
    const styles = await figma.getLocalPaintStylesAsync();
    if (styles.some((style) => style.name === input.name))
      throw new GatewayError(
        "CONFLICT",
        "A paint style with this name already exists.",
      );
    const style = figma.createPaintStyle();
    try {
      style.name = input.name;
      style.paints = [{ type: "SOLID", color: rgb(input.color) }];
      return {
        id: style.id,
        key: style.key,
        name: style.name,
        kind: input.kind,
      };
    } catch (error) {
      style.remove();
      throw error;
    }
  }
  const styles = await figma.getLocalTextStylesAsync();
  if (styles.some((style) => style.name === input.name))
    throw new GatewayError(
      "CONFLICT",
      "A text style with this name already exists.",
    );
  await loadFont(input.font);
  const style = figma.createTextStyle();
  try {
    style.name = input.name;
    style.fontName = input.font;
    style.fontSize = input.fontSize;
    return { id: style.id, key: style.key, name: style.name, kind: input.kind };
  } catch (error) {
    style.remove();
    throw error;
  }
}

export async function variableCreate(input: Input<"variable_create">) {
  let collection: VariableCollection | null;
  let createdCollection: VariableCollection | undefined;
  let variable: Variable | undefined;
  if (input.collectionId) {
    collection = await figma.variables.getVariableCollectionByIdAsync(
      input.collectionId,
    );
    if (!collection || collection.remote)
      throw new GatewayError(
        "NODE_NOT_FOUND",
        "Choose a local variable collection by ID.",
      );
  } else {
    const collections =
      await figma.variables.getLocalVariableCollectionsAsync();
    if (collections.some((item) => item.name === input.collectionName)) {
      throw new GatewayError(
        "CONFLICT",
        "Use the ID of the existing variable collection.",
      );
    }
    collection = null;
  }
  if (
    collection &&
    (await figma.variables.getLocalVariablesAsync(input.type)).some(
      (item) =>
        item.variableCollectionId === collection?.id &&
        item.name === input.name,
    )
  ) {
    throw new GatewayError(
      "CONFLICT",
      "A variable with this name already exists in that collection.",
    );
  }
  const alias = input.aliasId
    ? await figma.variables.getVariableByIdAsync(input.aliasId)
    : undefined;
  if (input.aliasId && (!alias || alias.resolvedType !== input.type))
    throw invalid(
      "The variable alias target must exist and have the same type.",
    );
  const mode = input.modeId ?? collection?.defaultModeId;
  if (
    input.modeId &&
    !collection?.modes.some(({ modeId }) => modeId === input.modeId)
  )
    throw invalid("The mode ID is outside the selected collection.");
  const value = alias
    ? figma.variables.createVariableAlias(alias)
    : input.type === "COLOR"
      ? rgb(input.value!)
      : input.value!;
  try {
    collection ??= createdCollection = figma.variables.createVariableCollection(
      input.collectionName!,
    );
    variable = figma.variables.createVariable(
      input.name,
      collection,
      input.type,
    );
    variable.setValueForMode(mode ?? collection.defaultModeId, value);
    return {
      id: variable.id,
      key: variable.key,
      name: variable.name,
      collectionId: collection.id,
      modeId: mode ?? collection.defaultModeId,
    };
  } catch (error) {
    variable?.remove();
    createdCollection?.remove();
    throw error;
  }
}

export async function textStyleRange(input: Input<"text_style_range">) {
  const node = await sceneById(input.nodeId);
  if (node.type !== "TEXT") throw invalid("The target must be a text layer.");
  const { start, end } = input;
  if (end > node.characters.length || start >= end)
    throw invalid("The UTF-16 range is outside this text layer.");
  const style = input.styleId
    ? await figma.getStyleByIdAsync(input.styleId)
    : undefined;
  if (input.styleId && style?.type !== "TEXT")
    throw invalid("Choose a local or imported text style.");
  const fonts = node.getRangeAllFontNames(start, end);
  await Promise.all(
    [
      ...fonts,
      ...(style?.type === "TEXT" ? [style.fontName] : []),
      ...(input.font ? [input.font] : []),
    ].map(loadFont),
  );
  if (style?.type === "TEXT")
    await node.setRangeTextStyleIdAsync(start, end, style.id);
  if (input.font) node.setRangeFontName(start, end, input.font);
  if (input.fontSize !== undefined)
    node.setRangeFontSize(start, end, input.fontSize);
  if (input.color)
    node.setRangeFills(start, end, [
      { type: "SOLID", color: rgb(input.color) },
    ]);
  return { nodeId: node.id, start, end };
}
