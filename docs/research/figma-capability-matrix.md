# Figma capability matrix

| Classification | Capability | Implication |
| --- | --- | --- |
| Direct | Sandboxed plugin code and themed UI iframe | Keep editor calls in the sandbox and WebSocket in the iframe. Use postMessage and validate both boundaries. |
| Direct | Dynamic page loading, node lookup and page events | Use async API variants. Observe the current page and avoid eagerly loading the whole file. |
| Direct | Components, variants, styles, variables, fonts, prototypes and exports | Use published keys and supported imports subject to access. Load fonts before writing text. Return PNG bytes for previews. |
| Direct | Undo boundaries and plugin data | Use commitUndo for distinct changes. Node plugin data supports screen keys and persists with the file. |
| Local workaround | Identity without fileKey | Use an opaque session reference and ask the user to explicitly resume a known reference. File duplication can copy plugin data. Do not infer identity from name or node IDs. |
| Local workaround | Persisted design-system context | Store snapshots in local SQLite. Cache metadata with source and freshness. |
| Manual | Install and run an unpublished development plugin | Import manifest in Figma Desktop, open a Design file and launch the plugin. |
| Manual | Local unpublished component reuse across files | Use Figma's supported manual transfer workflow. Serialized metadata alone cannot preserve a component link. |
| Client-dependent | Loopback WebSocket and concurrent tabs | Manifest allows the loopback address for development. Iframe origin and concurrent runtime vary with desktop environment and require a live check. |
| Unsupported | Programmatically open another document, activate Desktop tabs or start a plugin in another file | Return an actionable reconnect request. The public plugin API operates on the current file. |
| Unsupported | Depend on fileKey from a standard local plugin | Figma documents private-plugin restrictions for fileKey. Use it only if exposed. |

[Figma plugin API](https://developers.figma.com/docs/plugins/api/figma/) · [Manifest](https://developers.figma.com/docs/plugins/manifest/) · [Lifecycle](https://developers.figma.com/docs/plugins/how-plugins-run/) · [Dynamic loading](https://developers.figma.com/docs/plugins/migrating-to-dynamic-loading/) · [Document access](https://developers.figma.com/docs/plugins/accessing-document/)
