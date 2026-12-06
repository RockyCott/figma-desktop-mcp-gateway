# Limitations and verification

- A plugin can work only in the file where it is running. Reopening it after switching files may be required. Published-library imports depend on access, keys, the editor and the user's plan.
- Dynamic loading limits the document-wide change event without loading all pages. Track known revisions and check live properties of affected objects when executing a plan. A revision is not a global transaction counter.
- A new plugin session gets a new opaque reference unless the user explicitly maps it to an existing document or Figma exposes a stable key. Names and node IDs can repeat across documents.
- The catalog preserves knowledge, not an editable duplicate of the source file. Importing library assets has permission and publishing prerequisites.
- macOS and Windows are official Figma desktop platforms. Linux wrappers are separate projects. Compatibility on Arch/Wayland depends on the wrapper and must be reported as a live test outcome.
- Record real Figma observations independently of the sandbox harness. Use new pages named `<nombre> - prueba IA` in any live smoke test.

[Figma downloads](https://www.figma.com/downloads/) · [Figma documentation](https://developers.figma.com/docs/plugins/)
