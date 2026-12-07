# Tool reference

Figma commands take `{documentRef, params}` unless listed under workspace, catalog or operations. `tools/list` returns the authoritative input schema, output envelope and MCP annotations. Every successful result contains `status: "ok"` and `result`. Errors carry a stable code, a brief explanation and optional recovery details.

| Area                 | Available tools (prefix `figma_`)                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace            | `workspace_list`, `diagnostics_status`, `document_info`                                                                                     |
| Pages and viewport   | `page_list`, `page_create`, `page_rename`, `page_navigate`, `selection_get`, `node_select`                                                  |
| Layers               | `node_inspect`, `node_search`, `node_create`, `node_update`, `node_arrange`, `node_group`, `node_ungroup`, `text_fonts`, `text_style_range` |
| Native reuse         | `component_use`, `component_set`, `component_update`, `token_list`, `token_apply`, `style_create`, `variable_create`                        |
| Assets and prototype | `image_place`, `export_node`, `prototype_read`, `prototype_link`                                                                            |
| Screens and review   | `design_screen`, `design_find_screen`, `design_review`                                                                                      |
| Catalog              | `catalog_list`, `catalog_sync`, `catalog_search`, `catalog_export`, `catalog_import`, `catalog_rename`                                      |
| Sensitive operations | `operation_prepare_delete`, `operation_execute_plan`, `operation_status`                                                                    |

Read-only APIs generally return bounded results and pagination offsets. The local Figma access mode controls creation, editing and sensitive operations. Use `figma_operation_status` with the operation ID when returned. A timeout after a write returns `OPERATION_STATE_UNKNOWN`. Do not automatically repeat it.

Resource groups include `figma://workspace/{overview,capabilities}`, `figma://documents/{documentRef}/{summary,pages}`, `figma://catalogs/{catalogId}/{overview,components,tokens}`, `figma://guides/{design-workflow,component-reuse,auto-layout,troubleshooting}` and `figma://skills/{name}`.

Available prompts are `create_mockup`, `analyze_screen`, `redesign_interface`, `generate_screens`, `inspect_design_system`, `review_consistency`, `responsive_layout`, `create_prototype`, `frontend_handoff` and `document_project`.
