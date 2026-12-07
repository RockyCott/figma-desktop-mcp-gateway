# Figma Desktop MCP Gateway

A local bridge for AI-assisted design in Figma Desktop. Connect one or more MCP clients to a shared gateway, inspect an explicit Figma document, reuse components and tokens, build editable screens, and export previews. Design execution uses Figma's public Plugin API.

## Install locally

Use Node.js 22.13 or later and Figma Desktop with permission to edit a Figma Design file. An active Figma session is needed for live operations.

```sh
npm ci
npm run build
npm run setup
npm run start
```

1. In Figma Desktop open **Plugins → Development → Import plugin from manifest** and select `dist/figma-plugin/manifest.json`.
2. On the same menu, run **Figma Desktop MCP Gateway** and paste the pairing code printed by setup. Keep the panel open while working on the file.
3. Run `node dist/cli.js configure` for the absolute stdio command and arguments. Add them to your [client configuration](docs/installation/clients.md).
4. Call `figma_workspace_list` in that client, select the intended document reference and call `figma_page_list` with `{"documentRef":"doc_…","params":{}}`.
5. Use the panel's access selector when you need to create or edit. Mode starts at **Read only**. For isolated tests enable **Test only** before connecting and create a new page named `<nombre> - prueba IA`.

The plugin is imported as a development plugin and intended for local use. No Figma REST API token, AI provider account for the gateway, remote relay or Figma Community publication is required. Windows and macOS are official Figma Desktop platforms. Linux wrappers have their own compatibility limits. See the [installation and troubleshooting guide](docs/installation/local.md).

## Work with a file

- **Multiple files.** Launch the panel in each target file. Use **Workspace** to set an alias and copy its exact reference. If the editor closes a plugin when switching files, reopen it in the intended file and use **Resume a known reference** for the previous document. Live tools always require the exact `documentRef`.
- **Design system.** Run `figma_catalog_sync` with selected page IDs, or use **Sync current page**. Find cached components, variables and styles with `figma_catalog_search` after closing the source file. Use local component IDs or accessible published keys for genuine instances.
- **Mockup.** Consult the target's structure and tokens, pass a version-1 spec to `figma_design_screen` with `dryRun: true`, then build it and export the frame as PNG. See the [editable administration screen](examples/mockups/README.md).
- **Sensitive edit.** Plan deletion with `figma_operation_prepare_delete`, review the plan in **Approvals**, then execute it using the initiating client. Plans expire after two minutes and are single-use.

## Architecture

```mermaid
flowchart LR
    A["AI clients"] -->|"MCP stdio"| M["Per-client MCP adapters"]
    M -->|"Authenticated loopback WebSocket"| G["Shared gateway daemon"]
    G <-->|"Local SQLite"| C["Catalog snapshots and activity"]
    G <-->|"Paired loopback WebSocket or HTTP fallback"| U["Figma plugin React panel"]
    U <-->|"Validated postMessage"| S["Figma plugin sandbox"]
    S <-->|"Public Figma Plugin API"| F["Current design file"]
```

The gateway binds only to loopback (`127.0.0.1` and, where available, `::1`). Independent plugin, adapter and administrator credentials authenticate both ends. The panel controls writes and can pause AI operations globally. The sandbox validates commands and applies document-level permissions again. See [Security](SECURITY.md) and [architecture decisions](docs/architecture/overview.md).

## Develop

Use `npm run format`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run package`. The [contribution guide](CONTRIBUTING.md) covers extending typed tools. See the [tool reference](docs/tool-reference/README.md), [workflows](docs/user-guide/workflows.md), [verification](docs/developer-guide/desktop-verification.md) and [implementation report](docs/implementation-report.md).
