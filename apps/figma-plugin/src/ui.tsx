import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import { z } from "zod";
import { catalogSnapshot } from "../../../packages/protocol/src/catalog.js";
import { access } from "../../../packages/protocol/src/commands.js";
import {
  PROTOCOL,
  VERSION,
  control,
} from "../../../packages/protocol/src/wire.js";
import {
  Connection,
  endpoint,
  type Meta,
  type Panel,
  type Status,
} from "./connection.js";

const tabs = [
  "Overview",
  "Workspace",
  "Libraries",
  "Activity",
  "Approvals",
  "Settings",
  "Help",
] as const;
type Tab = (typeof tabs)[number];
const labels = {
  read: "Read only",
  create: "Read and create",
  edit: "Read and edit",
  full: "Full access with approvals",
};
const preferences = z.object({
  reconnect: z.boolean(),
  testOnly: z.boolean(),
  theme: z.enum(["figma", "light", "dark"]),
});
type Preferences = z.infer<typeof preferences>;
const output = z.object({
  entries: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      kind: z.string(),
      importability: z.string(),
    }),
  ),
});
const stamp = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
function App() {
  const [tab, setTab] = useState<Tab>("Overview");
  const [status, setStatus] = useState<Status>("Disconnected");
  const [detail, setDetail] = useState(
    "Pair this Figma file with the local gateway.",
  );
  const [meta, setMeta] = useState<Meta>();
  const [ref, setRef] = useState<string>();
  const [panel, setPanel] = useState<Panel>();
  const [secret, setSecret] = useState("");
  const [resume, setResume] = useState("");
  const [alias, setAlias] = useState("");
  const [settings, setSettings] = useState<Preferences>({
    reconnect: true,
    testOnly: false,
    theme: "figma",
  });
  const [message, setMessage] = useState("");
  const [running, setRunning] = useState("");
  const [catalogId, setCatalogId] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [entries, setEntries] = useState<z.infer<typeof output>["entries"]>([]);
  const [deleteId, setDeleteId] = useState("");
  const [wide, setWide] = useState(false);
  const bridge = useRef<Connection | undefined>(undefined);

  useEffect(() => {
    bridge.current = new Connection(
      (value, text) => {
        setStatus(value);
        setDetail(text);
        if (value !== "Connected") setPanel(undefined);
      },
      (docRef, doc) => {
        setRef(docRef);
        setMeta(doc);
      },
      setPanel,
      (value) => {
        const parsed = preferences.safeParse(value);
        if (parsed.success) setSettings(parsed.data);
      },
      setRunning,
    );
    return () => bridge.current?.close();
  }, []);

  const connected = status === "Connected";
  const document = panel?.documents.find((doc) => doc.ref === ref);
  const pending =
    panel?.plans.filter((plan) => plan.status === "pending").length ?? 0;
  const catalogs = panel?.catalogs ?? [];
  const selectedCatalog = catalogs.find((catalog) => catalog.id === catalogId);
  const latest = catalogs.find((catalog) => catalog.documentRef === ref);

  function changeSettings(next: Preferences) {
    setSettings(next);
    bridge.current?.setReconnect(next.reconnect);
    bridge.current?.sendLocal({ type: "settings", value: next });
  }
  const connect = (event: FormEvent) => {
    event.preventDefault();
    setMessage("");
    bridge.current?.begin({
      secret: secret.trim().toLowerCase(),
      resumeRef: resume.trim() || undefined,
      alias: alias.trim() || undefined,
      reconnect: settings.reconnect,
    });
  };
  async function act(
    action: z.infer<typeof control>["action"],
    input: Record<string, unknown>,
    done?: string,
  ) {
    setMessage("");
    try {
      const value = await bridge.current?.call(action, input);
      if (done) setMessage(done);
      return value;
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "The action did not complete.",
      );
    }
  }
  async function sync() {
    if (!meta) return;
    setRunning("Starting catalog synchronization…");
    try {
      await act(
        "sync",
        {
          pageIds: [meta.currentPage.id],
          catalogId: latest?.id,
          name: latest?.name,
        },
        "Catalog synchronized.",
      );
    } finally {
      setRunning("");
    }
  }
  async function download() {
    const data = await act("export_catalog", { catalogId });
    if (!data) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = "figma-catalog-" + catalogId + ".json";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("Catalog export prepared.");
  }

  return (
    <div className="shell" data-theme={settings.theme}>
      <header>
        <div className="identity">
          <span className="mark" aria-hidden="true">
            ↔
          </span>
          <div>
            <h1>Figma Gateway</h1>
            <p>Desktop · Local workspace</p>
          </div>
        </div>
        <span className="state" data-connected={connected}>
          <span aria-hidden="true" />
          {status}
        </span>
      </header>
      <nav aria-label="Gateway panels">
        {tabs.map((name) => (
          <button
            key={name}
            aria-current={tab === name ? "page" : undefined}
            onClick={() => {
              setTab(name);
              setMessage("");
            }}
          >
            {name}
            {name === "Approvals" && pending > 0 ? (
              <small>{pending}</small>
            ) : null}
          </button>
        ))}
      </nav>
      <main>
        {tab === "Overview" && (
          <>
            <Section title="Current document">
              <p className="file">{meta?.name ?? "Opening Figma document…"}</p>
              <p className="muted">
                {meta?.currentPage.name ?? "Page unavailable"}
                {settings.testOnly && " · Test pages only"}
              </p>
              {ref && (
                <code className="ref" title={ref}>
                  {ref}
                </code>
              )}
            </Section>
            {!connected && (
              <Section title="Pair with the gateway">
                <p className="muted">{detail}</p>
                <form onSubmit={connect}>
                  <label>
                    Pairing code
                    <input
                      autoComplete="off"
                      spellCheck={false}
                      type="password"
                      value={secret}
                      onChange={(e) => setSecret(e.target.value)}
                      required
                    />
                  </label>
                  <button className="primary" type="submit">
                    {status === "Disconnected" ? "Connect" : "Reconnect now"}
                  </button>
                </form>
              </Section>
            )}
            {connected && (
              <Section title="Session controls">
                <div className="metrics">
                  <div>
                    <strong>{panel?.clients ?? 0}</strong>
                    <span>AI clients</span>
                  </div>
                  <div>
                    <strong>
                      {panel?.activity.filter(
                        (item) =>
                          item.documentRef === ref && item.status === "running",
                      ).length ?? 0}
                    </strong>
                    <span>Active operations</span>
                  </div>
                  <div>
                    <strong>{pending}</strong>
                    <span>Approvals</span>
                  </div>
                </div>
                <label>
                  Document access
                  <select
                    value={meta?.mode ?? "read"}
                    onChange={(e) =>
                      bridge.current?.sendLocal({
                        type: "mode",
                        mode: e.target.value,
                      })
                    }
                  >
                    {access.options.map((mode) => (
                      <option key={mode} value={mode}>
                        {labels[mode]}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="actions">
                  <button
                    className="primary"
                    disabled={!!running}
                    onClick={() => void sync()}
                  >
                    Sync current page
                  </button>
                  <button
                    onClick={() =>
                      void act("pause", { paused: !panel?.paused })
                    }
                  >
                    {panel?.paused ? "Resume AI" : "Pause AI"}
                  </button>
                  <button
                    onClick={() => {
                      if (ref) setResume(ref);
                      bridge.current?.disconnect();
                    }}
                  >
                    Disconnect
                  </button>
                </div>
                {latest && (
                  <p className="muted">Last sync {stamp(latest.updatedAt)}</p>
                )}
              </Section>
            )}
          </>
        )}
        {tab === "Workspace" && (
          <>
            <Section title="Document identity">
              <label>
                Alias
                <input
                  maxLength={160}
                  value={alias}
                  placeholder={document?.alias ?? "Optional name"}
                  onChange={(e) => setAlias(e.target.value)}
                />
              </label>
              {connected && (
                <button
                  onClick={() =>
                    void act(
                      "alias",
                      { alias: alias.trim() || undefined },
                      "Document alias updated.",
                    )
                  }
                >
                  Save alias
                </button>
              )}
              {!connected && (
                <label>
                  Resume a known reference
                  <input
                    autoComplete="off"
                    value={resume}
                    onChange={(e) => setResume(e.target.value)}
                    placeholder="doc_…"
                  />
                </label>
              )}
              {!connected && (
                <p className="muted">
                  Enter a known reference only when you have the corresponding
                  file open.
                </p>
              )}
            </Section>
            <Section title="Known documents">
              {!panel?.documents.length && (
                <p className="muted">Connect to discover this workspace.</p>
              )}
              {panel?.documents.map((doc) => (
                <article key={doc.ref}>
                  <div className="line">
                    <strong>{doc.alias ?? doc.name}</strong>
                    <span>{doc.status}</span>
                  </div>
                  <p className="muted">{doc.currentPage.name}</p>
                  <code>{doc.ref}</code>
                </article>
              ))}
            </Section>
          </>
        )}
        {tab === "Libraries" && (
          <>
            <Section title="Design-system catalogs">
              <button
                className="primary"
                disabled={!connected || !!running}
                onClick={() => void sync()}
              >
                Sync current page
              </button>
              <label>
                Catalog
                <select
                  value={catalogId}
                  onChange={(e) => {
                    setCatalogId(e.target.value);
                    setEntries([]);
                    setDeleteId("");
                  }}
                >
                  <option value="">Choose a snapshot</option>
                  {catalogs.map((catalog) => (
                    <option key={catalog.id} value={catalog.id}>
                      {catalog.name} · v{catalog.version}
                    </option>
                  ))}
                </select>
              </label>
              {selectedCatalog && (
                <p className="muted">
                  {selectedCatalog.count} entries · Updated{" "}
                  {stamp(selectedCatalog.updatedAt)}
                </p>
              )}
              <form
                className="actions search"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act("search_catalog", {
                    catalogId,
                    query,
                    kind: filter || undefined,
                  }).then((data) =>
                    setEntries(output.safeParse(data).data?.entries ?? []),
                  );
                }}
              >
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search catalog"
                  aria-label="Search catalog"
                />
                <select
                  aria-label="Entry type"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="">All types</option>
                  <option value="component">Components</option>
                  <option value="variable">Variables</option>
                  <option value="style">Styles</option>
                  <option value="screen">Screens</option>
                </select>
                <button disabled={!catalogId}>Search</button>
              </form>
              {entries.map((entry) => (
                <article className="line" key={entry.kind + entry.id}>
                  <strong>{entry.name}</strong>
                  <span>
                    {entry.kind} · {entry.importability}
                  </span>
                </article>
              ))}
              <div className="actions">
                <button disabled={!catalogId} onClick={() => void download()}>
                  Export JSON
                </button>
                <label className="filebutton">
                  Import JSON
                  <input
                    type="file"
                    accept=".json,application/json"
                    disabled={!connected}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      if (file.size > 2_000_000) {
                        setMessage("Catalog must be 2 MB or less.");
                        return;
                      }
                      void file
                        .text()
                        .then((text) =>
                          act(
                            "import_catalog",
                            {
                              snapshot: catalogSnapshot.parse(JSON.parse(text)),
                            },
                            "Catalog imported.",
                          ),
                        )
                        .catch(() =>
                          setMessage("Invalid version-1 catalog JSON."),
                        );
                    }}
                  />
                </label>
                <button
                  className="danger"
                  disabled={!catalogId}
                  onClick={() => setDeleteId(catalogId)}
                >
                  Delete
                </button>
              </div>
              {deleteId && (
                <div className="confirm">
                  <p>Delete the catalog and its local snapshot history?</p>
                  <div className="actions">
                    <button
                      className="danger"
                      onClick={() => {
                        void act(
                          "delete_catalog",
                          { catalogId: deleteId },
                          "Catalog deleted.",
                        );
                        setDeleteId("");
                        setCatalogId("");
                        setEntries([]);
                      }}
                    >
                      Confirm delete
                    </button>
                    <button onClick={() => setDeleteId("")}>
                      Keep catalog
                    </button>
                  </div>
                </div>
              )}
            </Section>
          </>
        )}
        {tab === "Activity" && (
          <Section title="Recent operations">
            {!panel?.activity.length && (
              <p className="muted">
                Completed and active operations appear here.
              </p>
            )}
            {panel?.activity.map((item) => (
              <article key={item.id}>
                <div className="line">
                  <strong>{item.command.replaceAll("_", " ")}</strong>
                  <span>{item.status}</span>
                </div>
                <p className="muted">
                  {stamp(item.startedAt)}
                  {item.durationMs === undefined
                    ? ""
                    : " · " + item.durationMs + " ms"}
                  {item.code ? " · " + item.code : ""}
                </p>
                <code title={item.client}>{item.id}</code>
                {item.status === "running" && item.documentRef === ref && (
                  <button
                    onClick={() =>
                      void act(
                        "cancel",
                        { operationId: item.id },
                        "Cancellation requested.",
                      )
                    }
                  >
                    Cancel
                  </button>
                )}
              </article>
            ))}
          </Section>
        )}
        {tab === "Approvals" && (
          <Section title="Sensitive changes">
            {!panel?.plans.length && (
              <p className="muted">No approvals for this file.</p>
            )}
            {panel?.plans.map((plan) => (
              <article key={plan.id}>
                <div className="line">
                  <strong>Delete {plan.nodeName}</strong>
                  <span>{plan.status}</span>
                </div>
                <p>
                  {plan.affected} layer{plan.affected === 1 ? "" : "s"} ·
                  Expires {stamp(plan.expiresAt)}
                </p>
                <p className="muted">
                  Requested by {plan.requester.slice(0, 12)} · Layer{" "}
                  {plan.nodeId}
                </p>
                {plan.status === "pending" && (
                  <div className="actions">
                    <button
                      className="danger"
                      onClick={() =>
                        void act(
                          "decide",
                          { planId: plan.id, approve: true },
                          "Deletion approved.",
                        )
                      }
                    >
                      Approve deletion
                    </button>
                    <button
                      onClick={() =>
                        void act(
                          "decide",
                          { planId: plan.id, approve: false },
                          "Deletion rejected.",
                        )
                      }
                    >
                      Reject
                    </button>
                  </div>
                )}
              </article>
            ))}
          </Section>
        )}
        {tab === "Settings" && (
          <>
            <Section title="Local connection">
              <code>{endpoint}</code>
              <label className="check">
                <input
                  type="checkbox"
                  checked={settings.reconnect}
                  onChange={(e) =>
                    changeSettings({ ...settings, reconnect: e.target.checked })
                  }
                />
                Reconnect automatically
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  disabled={status !== "Disconnected"}
                  checked={settings.testOnly}
                  onChange={(e) =>
                    changeSettings({ ...settings, testOnly: e.target.checked })
                  }
                />
                Test only on new pages ending in “- prueba IA”
              </label>
              <p className="muted">
                Rebuild the manifest to change the loopback port. Test mode can
                be changed while disconnected.
              </p>
            </Section>
            <Section title="Appearance">
              <label>
                Theme
                <select
                  value={settings.theme}
                  onChange={(e) =>
                    changeSettings({
                      ...settings,
                      theme: e.target.value as Preferences["theme"],
                    })
                  }
                >
                  <option value="figma">Match Figma</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </label>
              <button
                onClick={() => {
                  bridge.current?.sendLocal({
                    type: "resize",
                    width: wide ? 462 : 650,
                    height: wide ? 584 : 725,
                  });
                  setWide(!wide);
                }}
              >
                {wide ? "Restore window size" : "Expand panel"}
              </button>
            </Section>
          </>
        )}
        {tab === "Help" && (
          <>
            <Section title="Run locally">
              <ol>
                <li>
                  Run <code>npm ci</code> and <code>npm run build</code>.
                </li>
                <li>
                  Run <code>npm run setup</code> and <code>npm run start</code>.
                </li>
                <li>
                  Pair this panel and connect an MCP client to{" "}
                  <code>dist/mcp.js</code> over stdio.
                </li>
              </ol>
              <p>
                Start with <code>figma_workspace_list</code>. If a file is
                disconnected, open it in Figma Desktop and rerun the plugin.
              </p>
            </Section>
            <Section title="Diagnostics">
              <p>{detail}</p>
              <p className="muted">
                Plugin {VERSION} · Local protocol {PROTOCOL}
              </p>
              <button
                onClick={() => {
                  const report = JSON.stringify(
                    {
                      version: VERSION,
                      protocol: PROTOCOL,
                      endpoint,
                      status,
                      documentRef: ref,
                    },
                    null,
                    2,
                  );
                  if (!navigator.clipboard) {
                    setMessage(report);
                    return;
                  }
                  void navigator.clipboard.writeText(report).then(
                    () => setMessage("Diagnostics copied."),
                    () => setMessage(report),
                  );
                }}
              >
                Copy diagnostics
              </button>
            </Section>
          </>
        )}
        {(running || message) && (
          <p className="notice" role="status">
            {message || running}
          </p>
        )}
      </main>
      <footer>
        <span>
          {panel?.paused
            ? "AI operations paused"
            : meta
              ? labels[meta.mode]
              : "Connecting to Figma"}
        </span>
        <span>v{VERSION}</span>
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
