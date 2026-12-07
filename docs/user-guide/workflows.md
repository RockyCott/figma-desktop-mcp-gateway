# Example AI conversations

## Discover a workspace

**Designer** — Show me the open Figma files and synchronized design systems.

**Assistant** — Calls `figma_workspace_list` and `figma_catalog_list`. Reports exact document references, connected or disconnected state, and available snapshot dates.

## Analyze a component library

**Designer** — Catalog the mobile design-system components and variables. Identify layout patterns.

**Assistant** — Lists the named document's pages, asks which source files to open only if disconnected, and synchronizes relevant pages. Searches component sets, variables and frames in the resulting catalog and reports cached provenance.

## Create a mockup using cached knowledge

**Designer** — Create an administration screen using the enterprise design system.

**Assistant** — Finds appropriate cached components and compatible target tokens. Verifies the target's new page and returns a dry-run plan. Builds a native screen using local component IDs and published keys it can access. Exports a PNG and checks that the layouts and labels are readable.

## Compare two documents

**Designer** — Which components in the mockups differ from our design system?

**Assistant** — Searches the system catalog and inspects instances in explicitly targeted mockups. Compares IDs and keys where available, then properties and version freshness. Identifies gaps where the cached record lacks evidence.

## Improve an existing screen

**Designer** — Improve the spacing in the selected screen using our existing tokens.

**Assistant** — Inspects selection and layout. Finds relevant variables, applies changes to the exact nodes, and previews and reviews the result. Uses a local approval plan for sensitive deletion.

## Handle a disconnected document

**Designer** — Update the prototype in the disconnected mockup file.

**Assistant** — Reports the named file and its document reference. Retains cached catalog access. Asks the operator to open that file in Figma Desktop, launch the plugin and resume the known reference. Continues on that reference once connected.
