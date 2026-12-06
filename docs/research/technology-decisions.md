# Technology decisions

1. **Shared daemon.** The listener owns the port, all registered sessions and write queues. Each stdio adapter verifies daemon identity using a separate local credential, then uses the same daemon. Concurrent startup converges through the OS bind. A port override requires rebuilding the plugin allowlist.
2. **Development manifest.** Bundle the iframe and sandbox without external assets. Enable dynamic-page and restrict development connections to one loopback WebSocket. Publish neither the plugin nor a public relay.
3. **Runtime validation.** Use TypeScript strict, Zod for commands and envelopes, official Figma typings, ws for the daemon, and MCP SDK v2 (official stable line). Use React in the iframe and esbuild for standalone bundles. npm workspaces group deployable apps and shared definitions without a registry publish step.
4. **Storage.** Use Node's bundled SQLite for indexed local snapshots and history, within an owner-only data directory. Node 22.13+ is the compatibility floor and CI includes current LTS. Use the built-in test runner on compiled TypeScript tests to avoid a separate test runtime. Use Playwright only where a browser environment is available.
5. **Write safety.** Read-only is the default per plugin. Scoped create and edit modes opt in from the local panel. Sensitive deletion requires an expiring, one-use plan and a decision in the local UI. Capture target state and compare immediately before applying. Timeouts do not replay writes.

[Node SQLite](https://nodejs.org/api/sqlite.html) · [SDK v2](https://ts.sdk.modelcontextprotocol.io/v2/) · [Figma manifest](https://developers.figma.com/docs/plugins/manifest/)
