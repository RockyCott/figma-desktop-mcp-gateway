const [pageId, flag] = process.argv.slice(2);
if (!pageId || (flag && flag !== "--apply")) {
  console.error(
    "Usage: node examples/mockups/administration.mjs <page-id> [--apply]",
  );
  process.exit(1);
}

const layers = [];
function frame(key, parent, name, width, height, options = {}) {
  layers.push({ key, parent, type: "FRAME", name, width, height, ...options });
}
function text(key, parent, value, fontSize = 15, options = {}) {
  layers.push({
    key,
    parent,
    type: "TEXT",
    name: value.slice(0, 75),
    text: value,
    fontSize,
    fill: "#223027",
    font: { family: "Inter", style: "Regular" },
    ...options,
  });
}
const horizontal = (gap, padding = 0) => ({
  mode: "HORIZONTAL",
  gap,
  padding,
  crossAlign: "CENTER",
});
const vertical = (gap, padding = 0) => ({ mode: "VERTICAL", gap, padding });
const dark = "#1F332B";
const canvas = "#F4F6F0";
const light = "#FFFFFF";
const border = "#DCE4D9";
const muted = "#54675C";
const accent = "#17654D";

frame("header", undefined, "Application header", 1440, 74, {
  fill: dark,
  layout: horizontal(20, 28),
});
text("brand", "header", "Fieldwork", 23, {
  fill: light,
  font: { family: "Inter", style: "Bold" },
});
text("product", "header", "Workspace administration", 14, { fill: "#C5D8C7" });
frame("shell", undefined, "Main workspace", 1440, 826, {
  fill: canvas,
  layout: { mode: "HORIZONTAL", gap: 0 },
});
frame("sidebar", "shell", "Sidebar navigation", 246, 826, {
  fill: "#E8EFE4",
  layout: vertical(14, 24),
});
text("workspace", "sidebar", "WORKSPACE", 12, {
  fill: muted,
  font: { family: "Inter", style: "Bold" },
});
for (const [index, item] of [
  "Overview",
  "People",
  "Teams",
  "Activity",
  "Settings",
].entries()) {
  frame("nav-" + index, "sidebar", item, 196, 42, {
    radius: 7,
    ...(item === "People" ? { fill: "#CFDFCF" } : {}),
    layout: horizontal(0, 10),
  });
  text("link-" + index, "nav-" + index, item, 15, {
    fill: item === "People" ? accent : dark,
  });
}
frame("body", "shell", "People administration", 1194, 826, {
  layout: vertical(21, 36),
});
text("breadcrumb", "body", "Workspace  /  People", 14, { fill: muted });
frame("heading", "body", "Page title and primary action", 1122, 52, {
  layout: { ...horizontal(20), align: "SPACE_BETWEEN" },
});
text("title", "heading", "People", 41, {
  font: { family: "Inter", style: "Bold" },
});
frame("invite", "heading", "Invite member", 153, 46, {
  fill: accent,
  radius: 8,
  layout: { ...horizontal(0), align: "CENTER" },
});
text("action", "invite", "Invite member", 15, {
  fill: light,
  font: { family: "Inter", style: "Semi Bold" },
});
text(
  "subtitle",
  "body",
  "Manage access, roles and invitations for your workspace.",
  16,
  { fill: muted },
);
frame("toolbar", "body", "Search and filters", 1122, 46, {
  layout: horizontal(12),
});
for (const [index, [label, width]] of [
  ["Search name or email", 365],
  ["Role: All", 136],
  ["Status: All", 140],
].entries()) {
  frame("filter-" + index, "toolbar", label, width, 44, {
    fill: light,
    stroke: border,
    radius: 7,
    layout: horizontal(0, 13),
  });
  text("field-" + index, "filter-" + index, label, 14, { fill: muted });
}
frame("table", "body", "Directory table", 1122, 400, {
  fill: light,
  stroke: border,
  radius: 12,
  layout: vertical(0),
});
const rows = [
  ["Name", "Email", "Role", "Status", "Last active"],
  ["Amara Chen", "amara@fieldwork.design", "Administrator", "Active", "Today"],
  ["Niko Valdez", "niko@fieldwork.design", "Editor", "Active", "Yesterday"],
  ["Priya Raman", "priya@fieldwork.design", "Editor", "Invited", "—"],
  ["Theo Martin", "theo@fieldwork.design", "Viewer", "Active", "Nov 28"],
  ["Layla Okafor", "layla@fieldwork.design", "Viewer", "Paused", "Nov 21"],
];
const widths = [205, 310, 185, 170, 180];
for (const [index, row] of rows.entries()) {
  const key = "row-" + index;
  frame(
    key,
    "table",
    index ? "Directory row " + index : "Table headings",
    1121,
    index ? 59 : 48,
    {
      fill: index % 2 === 0 ? "#F2F6EF" : light,
      layout: horizontal(3, 20),
    },
  );
  row.forEach((value, i) => {
    const cell = key + "-" + i;
    frame(cell, key, value, widths[i], 32, { layout: horizontal(0) });
    const color =
      value === "Active" ? accent : value === "Invited" ? "#875C21" : muted;
    if (i === 3 && index)
      frame(cell + "-badge", cell, "Status badge", 80, 28, {
        fill:
          value === "Active"
            ? "#DCEFE3"
            : value === "Invited"
              ? "#F5E9D4"
              : "#E8EDE8",
        radius: 14,
        layout: { ...horizontal(0), align: "CENTER" },
      });
    text(cell + "-text", i === 3 && index ? cell + "-badge" : cell, value, 14, {
      fill: i === 3 ? color : dark,
    });
  });
}
frame("pagination", "table", "Pagination", 1121, 55, {
  layout: { ...horizontal(14, 17), align: "SPACE_BETWEEN" },
});
text("count", "pagination", "Showing 1–5 of 18 members", 13, { fill: muted });
text("pager", "pagination", "Previous     1     2     3     4     Next", 13, {
  fill: dark,
});

console.log(
  JSON.stringify(
    {
      parentId: pageId,
      dryRun: flag !== "--apply",
      spec: {
        version: 1,
        key: "fieldwork-people",
        name: "Fieldwork / People administration",
        width: 1440,
        height: 900,
        fill: canvas,
        layout: vertical(0),
        layers,
      },
    },
    null,
    2,
  ),
);
