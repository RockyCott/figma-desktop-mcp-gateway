# MCP capability matrix

| Classification   | Feature                                                     | Decision                                                                                                                               |
| ---------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Direct           | Typed tools, annotations, structured JSON and image content | Register with the official SDK. Keep JSON text fallback and concise tool descriptions. Enforce policy in both the gateway and sandbox. |
| Direct           | Resources and prompts                                       | Expose bounded context and reusable workflows. Context carries provenance and should be treated as data.                               |
| Direct           | Stdio and current/legacy negotiation                        | Use the official stdio runner and verify it with legacy client initialization as well as current discovery.                            |
| Direct           | Request cancellation and progress                           | Propagate cancellation to safe boundaries. Return a distinct uncertainty status after a write has been dispatched.                     |
| Local workaround | Skills for hosts without Skills over MCP                    | Bundle portable SKILL.md files and expose guides as resources.                                                                         |
| Manual           | Request to connect a file or approve changes                | Return a structured action and use the local plugin UI for approvals.                                                                  |
| Client-dependent | Elicitation, MCP Apps, Skills extension, Tasks extension    | Supported by some protocol/SDK/host combinations. Basic tools and structured results keep the core workflows portable.                 |
| Unsupported      | Direct access by cloud-only clients to loopback             | A client must run locally or have an authorized local execution facility. The gateway has no hosted transport.                         |

[MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28) · [SDK v2](https://ts.sdk.modelcontextprotocol.io/v2/)
