# Internal architecture

| Layer               | Responsibilities                                                                                                        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `packages/protocol` | Versioned Zod wire messages, command contracts, access classes and catalog formats.                                     |
| `apps/mcp-server`   | Official MCP SDK over stdio, tool descriptions, output schemas, image content, progress and cancellation.               |
| `apps/gateway`      | Session authentication, document registry, write serialization, status reconciliation, local approval plans and SQLite. |
| `apps/figma-plugin` | React panel with WebSocket, sandbox with typed handlers and public Figma API access.                                    |
| `apps/cli`          | Local setup, runtime controls, client examples, exports and portable skills installation.                               |

## ADR 001 · Process ownership and transport

A standalone loopback listener survives after a client closes. Adapters probe the known endpoint and authenticate the peer before trusting it. Concurrent first use lets the OS pick one listener via the port bind. Only an absent listener triggers a detached launch. Explicit start and stop remain available for operators. TCP socket pings detect stale connections at 15-second intervals. All application work is event driven. If the iframe cannot establish a WebSocket, its fallback uses an authenticated local HTTP channel with bounded long polling. Both transports share the same typed messages, session controls and document routing.

## ADR 002 · Document identity

The connection ID and Figma sandbox instance ID are short lived. The logical document reference is an opaque gateway ID that remains in SQLite after disconnection. Where Figma supplies a native file key, it is validated and used in registration. For typical local plugins use an explicit user mapping after reopening. Duplicate active mappings are rejected. A document alias is display metadata.

## ADR 003 · Serialized writes and approval

Commands parse at MCP, gateway and sandbox boundaries. A per-document queue targets the exact plugin session selected before enqueueing. A dispatched write with an unknown outcome fences new writes until a late result settles or the plugin disconnects. Read inspect and activity remain available for reconciliation. Deletion requires local panel approval bound to the originating client, live plugin instance, target, expiry, and current-page revision and affected-layer snapshot. Approval is consumed before dispatch. Figma undo provides editor-level recovery. Complex screen creation attempts to remove its new root on failure, while imported references may remain.

## ADR 004 · Local catalogs

SQLite stores bounded JSON snapshots and indexes current entry names and kinds. Up to 10 versions for each catalog include scoped page IDs and extraction time. A complete incremental extraction replaces entries for the selected pages and retains earlier timestamps on the untouched pages. Imports remain data. A published key is a candidate for a native import and still requires access. Catalogs carry cached provenance while the source is offline. See the [research decisions](../research/technology-decisions.md).
