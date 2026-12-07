# Desktop verification

## Procedure

Use a new draft, enable **Probar solo en páginas nuevas, sin tocar mi diseño** in the disconnected panel and create a new page named `<nombre> - prueba IA`. The sandbox tracks pages created during that plugin run and checks the suffix on every targeted operation.

| Check                    | Expected behavior                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Import and launch        | Figma loads the generated manifest and opens a themed panel. It displays the active file and page.                                                           |
| Pairing                  | The panel shows Connected. CLI `status` reports one live document, and `documents` shows its exact reference.                                                |
| Explicit routing         | Launch two stdio clients. Use the same gateway and target exact references. Closing one client keeps the remaining client and plugin connected.              |
| Page and edits           | Create a suffixed page. Add a frame, editable text and Auto Layout. Page list and node inspect report their IDs.                                             |
| Components and variables | Add a local or published native instance and bind an available color variable. Confirm that permissions and import failures are reported.                    |
| Visual export            | Run the [administration example](../../examples/mockups/README.md), export PNG, and check the actual preview and visible editable layers.                    |
| Approval                 | Prepare a deletion of a disposable layer. Reject it and confirm it remains. Prepare a fresh plan, approve it and confirm it is deleted.                      |
| Reconnect                | Close and relaunch the panel. Reuse the document reference explicitly. Switch between separate test files and note whether simultaneous panels are retained. |
| Persistence              | Sync a small test catalog, close the source, and search from another client. Check cached source metadata and its timestamp.                                 |
| Large file               | Use a generated test hierarchy and verify bounded pagination and a responsive panel.                                                                         |

## Recorded run

Use the [implementation report](../implementation-report.md) for the actual desktop and automated results.
