# Local security

The runtime binds only to IPv4 and available IPv6 loopback. WebSocket Host must match the configured loopback endpoint. Iframe connections accept Figma or opaque `null` origins only, plus mandatory HMAC challenge-response with independent random nonces. The iframe supports a loopback HTTP fallback with the same origin checks and proof exchange. Session identifiers are cryptographically random and carried in request bodies. CLI and MCP use separate no-Origin routes and credentials. The gateway uses member-specific secrets stored in an owner-only data directory on POSIX. On Windows, protect the data directory using the user's profile ACLs. Local users and processes that can read the data directory share its trust boundary.

The daemon validates schemas, correlates IDs and bounds payloads, concurrent work and published logs. Secrets are printed only during explicit plugin setup. Logs contain operation metadata and stable error codes. Catalogs and exports can contain actual design information. Their confidentiality follows local filesystem permissions and the MCP host's data handling.

The default plugin mode is read only. Local permissions, explicit document routing and approval checks apply independently of MCP annotations. Global pause blocks new Figma operations and requests cooperative cancellation of active work. Close the plugin panel or disconnect to revoke the live document session. Stop the daemon to revoke all active sessions. Gateway metadata is local and may outlive a session.

Never expose the loopback service through a proxy or port forward. Report suspected vulnerabilities privately to the maintainer. Include affected versions and a high-level description. Keep real credentials and private design files out of reports.
