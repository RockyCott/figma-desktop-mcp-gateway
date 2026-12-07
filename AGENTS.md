# Development instructions

- Use the public Figma Plugin API. Keep WebSocket handling in the iframe and validated, typed commands in the sandbox.
- Register command schemas and access policy in `packages/protocol` and map tool descriptions in `apps/mcp-server`.
- Keep stdio free of diagnostics and preserve explicit document, plugin session and operation identities.
- For live tests use newly created Figma pages named `<nombre> - prueba IA`. Enable the plugin's Test only mode.
- Run `npm run format`, `npm run typecheck`, and `npm test` before committing. Keep dependency versions reproducible.
