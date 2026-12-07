# Fieldwork people administration

This example creates native layers for a header, sidebar, page title, primary action, search, filters, table rows, status indicators and pagination. It uses native Auto Layout and illustrative colors. For real projects, replace these styles with established tokens and use compatible instances.

1. In the intended document use `figma_page_create` with `{"name":"Fieldwork - prueba IA"}` in test mode. Note the new page ID.
2. Run `node examples/mockups/administration.mjs <page-id>` to generate tool parameters. Call `figma_design_screen` with the explicit documentRef and the generated `params`.
3. After validating, generate again using `--apply`. Use the returned root node ID to call `figma_export_node` and inspect the PNG.

You can also save the generated parameters to a local JSON file and run `node dist/cli.js execute <documentRef> design_screen /path/to/params.json`. Use `node dist/cli.js export <documentRef> <nodeId> PNG` for a local preview path.
