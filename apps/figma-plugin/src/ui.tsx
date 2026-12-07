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
  "Inicio",
  "Archivos guardados",
  "Actividad",
  "Aprobaciones",
  "Ajustes",
] as const;
type Tab = (typeof tabs)[number];
const labels = {
  read: "Solo lectura",
  create: "Leer y crear",
  edit: "Leer y editar",
  full: "Acceso completo con aprobaciones",
};
const entryLabels: Record<string, string> = {
  page: "Página",
  section: "Sección",
  screen: "Pantalla",
  component: "Componente",
  "component-set": "Variantes",
  collection: "Colección de variables",
  variable: "Variable",
  style: "Estilo",
  library: "Librería",
  guideline: "Guía",
};
const sourceLabels: Record<string, string> = {
  published: "Publicado",
  "local-only": "Local",
  "reference-only": "Referencia",
  unknown: "Verificar en Figma",
};
const states: Record<Status, string> = {
  Disconnected: "Sin conectar",
  Connecting: "Conectando…",
  Reconnecting: "Reconectando…",
  Connected: "Conectado",
};
const pagesResult = z.object({
  entries: z.array(z.object({ id: z.string(), name: z.string() })),
  nextOffset: z.number().nullish(),
});
const clientSetup = z.object({ command: z.string(), argument: z.string() });
const syncResult = z.object({
  catalogId: z.string(),
  count: z.number(),
  complete: z.boolean(),
  warnings: z.array(z.string()),
});
const pageLimit = 12;
const suggestedMessage =
  "Usa las herramientas del plugin de Figma Gateway. Dime qué archivo de Figma tengo conectado y qué prototipos o librerías tengo guardados. Resume las páginas y los componentes disponibles por nombre. Por ahora, solo consulta y no cambies nada.";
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
  new Date(date).toLocaleString("es", {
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
  const [tab, setTab] = useState<Tab>("Inicio");
  const [status, setStatus] = useState<Status>("Disconnected");
  const [detail, setDetail] = useState("");
  const [meta, setMeta] = useState<Meta>();
  const [ref, setRef] = useState<string>();
  const [panel, setPanel] = useState<Panel>();
  const [secret, setSecret] = useState("");
  const [remember, setRemember] = useState(false);
  const [copyFallback, setCopyFallback] = useState("");
  const [aiSetup, setAiSetup] = useState<z.infer<typeof clientSetup>>();
  const [pageList, setPageList] = useState<
    z.infer<typeof pagesResult>["entries"]
  >([]);
  const [pageOffset, setPageOffset] = useState<number>();
  const [chosenIds, setChosenIds] = useState<string[]>();
  const [loadingPages, setLoadingPages] = useState(false);
  const [saving, setSaving] = useState(false);
  const [emptySearch, setEmptySearch] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const submitted = useRef<{ code: string; remember: boolean }>(undefined);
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
  const copyBox = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (copyFallback) copyBox.current?.focus();
  }, [copyFallback]);

  useEffect(() => {
    bridge.current = new Connection(
      (value, text) => {
        setStatus(value);
        setDetail(text);
        if (value !== "Connected") setPanel(undefined);
        if (value === "Connected" && submitted.current) {
          const { code, remember } = submitted.current;
          bridge.current?.sendLocal({
            type: "remember-code",
            code: remember ? code : null,
          });
          submitted.current = undefined;
        }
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
      (code) => {
        if (!code) return;
        setSecret((current) => current || code);
        setRemember(true);
      },
      () => setMessage("Figma no pudo guardar el código en este dispositivo."),
    );
    return () => bridge.current?.close();
  }, []);

  const connected = status === "Connected";
  const document = panel?.documents.find((doc) => doc.ref === ref);
  const pending =
    panel?.plans.filter((plan) => plan.status === "pending").length ?? 0;
  const visibleTabs = tabs.filter((name) =>
    name === "Actividad"
      ? tab === name
      : name === "Aprobaciones"
        ? tab === name || pending > 0
        : true,
  );
  const catalogs = panel?.catalogs ?? [];
  const selectedCatalog = catalogs.find((catalog) => catalog.id === catalogId);
  const currentCatalogs = catalogs.filter(
    (catalog) => catalog.documentRef === ref,
  );
  const pageIds = chosenIds ?? (meta ? [meta.currentPage.id] : []);
  const existing = currentCatalogs.find(
    (catalog) =>
      catalog.pages?.length === pageIds.length &&
      pageIds.every((id) => catalog.pages?.includes(id)),
  );
  const canSave =
    pageIds.length > 0 &&
    (!settings.testOnly ||
      (chosenIds
        ? pageIds.every((id) => pageList.some((page) => page.id === id))
        : !!meta?.currentPage.name.endsWith(" - prueba IA")));

  function selectCatalog(id: string) {
    setCatalogId(id);
    setEntries([]);
    setEmptySearch(false);
    setDeleteId("");
  }

  async function copyText(text: string, confirmation: string) {
    setCopyFallback("");
    try {
      await navigator.clipboard.writeText(text);
      setMessage(confirmation);
    } catch {
      setCopyFallback(text);
      setMessage("Selecciona y copia el texto del recuadro.");
    }
  }

  function changeSettings(next: Preferences) {
    setSettings(next);
    if (next.testOnly !== settings.testOnly) {
      setChosenIds(undefined);
      setPageList([]);
    }
    bridge.current?.setReconnect(next.reconnect);
    bridge.current?.sendLocal({ type: "settings", value: next });
  }
  const connect = (event: FormEvent) => {
    event.preventDefault();
    setMessage("");
    const code = secret.trim().toLowerCase();
    submitted.current = { code, remember };
    bridge.current?.begin({
      secret: code,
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
        "No se pudo completar. " +
          (error instanceof Error ? error.message : ""),
      );
    }
  }
  async function listPages(offset = 0) {
    setLoadingPages(true);
    try {
      const result = pagesResult.safeParse(
        await act("pages", { offset, limit: 50 }),
      );
      if (!result.success) return;
      setPageList((current) =>
        offset ? [...current, ...result.data.entries] : result.data.entries,
      );
      setPageOffset(result.data.nextOffset ?? undefined);
    } finally {
      setLoadingPages(false);
    }
  }

  async function sync() {
    if (!meta || !canSave) return;
    const file = document?.alias ?? meta.name;
    const page =
      pageIds.length === 1
        ? (pageList.find(({ id }) => id === pageIds[0])?.name ??
          meta.currentPage.name)
        : `${pageIds.length} páginas`;
    setSaving(true);
    setSaveMessage("");
    try {
      const result = syncResult.safeParse(
        await act("sync", {
          pageIds,
          limit: 600,
          catalogId: existing?.id,
          name: existing?.name ?? `${file} · ${page}`.slice(0, 160),
        }),
      );
      if (!result.success) return;
      selectCatalog(result.data.catalogId);
      setSaveMessage(
        result.data.complete
          ? `Guardado para la IA. ${result.data.count} elementos.`
          : `Guardado parcial. ${result.data.count} elementos. Divide el archivo en grupos más pequeños si falta contenido.`,
      );
    } finally {
      setSaving(false);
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
    setMessage("Copia descargada.");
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
            <p>Figma Desktop e IA</p>
          </div>
        </div>
        <span className="state" data-connected={connected}>
          <span aria-hidden="true" />
          {states[status]}
        </span>
      </header>
      <nav aria-label="Paneles del plugin">
        {visibleTabs.map((name) => (
          <button
            key={name}
            aria-current={tab === name ? "page" : undefined}
            onClick={() => {
              setTab(name);
              setMessage("");
              setCopyFallback("");
            }}
          >
            {name}
            {name === "Aprobaciones" && pending > 0 ? (
              <small>{pending}</small>
            ) : null}
          </button>
        ))}
      </nav>
      <main>
        {tab === "Inicio" && (
          <>
            <div className="file-context">
              <div className="file-icon" aria-hidden="true">
                ▤
              </div>
              <div>
                <p className="file">
                  {document?.alias ??
                    meta?.name ??
                    "Abriendo archivo de Figma…"}
                </p>
                <p className="muted">
                  {meta?.currentPage.name ?? "Buscando la página actual"}
                </p>
              </div>
            </div>
            {!connected && (
              <Section title="Conecta este archivo">
                <p>
                  Prepara el plugin una vez en tu computadora. En la carpeta del
                  proyecto abre la terminal y ejecuta:
                </p>
                <div className="command">
                  <code>npm run local</code>
                  <button
                    onClick={() =>
                      void copyText("npm run local", "Comando copiado.")
                    }
                  >
                    Copiar
                  </button>
                </div>
                <form onSubmit={connect}>
                  <label>
                    Código de conexión
                    <input
                      autoComplete="off"
                      spellCheck={false}
                      type="password"
                      value={secret}
                      placeholder="Pega el código que aparece en la terminal"
                      onChange={(e) => setSecret(e.target.value)}
                      required
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(e) => {
                        setRemember(e.target.checked);
                        if (!e.target.checked)
                          bridge.current?.sendLocal({
                            type: "remember-code",
                            code: null,
                          });
                      }}
                    />
                    Recordar el código en este dispositivo
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={settings.testOnly}
                      disabled={status !== "Disconnected"}
                      onChange={(e) =>
                        changeSettings({
                          ...settings,
                          testOnly: e.target.checked,
                        })
                      }
                    />
                    Probar solo en páginas nuevas, sin tocar mi diseño
                  </label>
                  <details>
                    <summary>Volver a vincular un archivo guardado</summary>
                    <label>
                      Referencia guardada del archivo
                      <input
                        value={resume}
                        onChange={(e) => setResume(e.target.value)}
                        placeholder="doc_…"
                      />
                    </label>
                    <p className="muted">
                      Úsala con el archivo original abierto. Puedes copiarla en
                      Ajustes cuando esté conectado.
                    </p>
                  </details>
                  <button
                    className="primary hero-action"
                    type="submit"
                    disabled={!meta || status === "Connecting"}
                  >
                    {status === "Connecting"
                      ? "Conectando…"
                      : "Conectar este archivo"}
                  </button>
                </form>
                {status === "Disconnected" && detail && (
                  <p className="muted">{detail}</p>
                )}
              </Section>
            )}
            {connected && (
              <>
                <Section title="Guarda lo que usará la IA">
                  <p>
                    Guarda las páginas de tu prototipo o librería. La IA podrá
                    consultar esta copia incluso después de cerrar el archivo.
                  </p>
                  <details
                    className="page-options"
                    onToggle={(e) => {
                      if (
                        e.currentTarget.open &&
                        !pageList.length &&
                        !loadingPages
                      )
                        void listPages();
                    }}
                  >
                    <summary>
                      {chosenIds
                        ? `${chosenIds.length} páginas elegidas`
                        : "Página actual · Elegir páginas"}
                    </summary>
                    {loadingPages && <p className="muted">Cargando páginas…</p>}
                    {pageList.length > 0 && (
                      <>
                        <div className="actions">
                          <button onClick={() => setChosenIds(undefined)}>
                            Usar página actual
                          </button>
                          {pageList.length <= pageLimit &&
                            pageOffset === undefined && (
                              <button
                                onClick={() =>
                                  setChosenIds(pageList.map(({ id }) => id))
                                }
                              >
                                Elegir todas
                              </button>
                            )}
                        </div>
                        <p className="muted">
                          Puedes guardar hasta {pageLimit} páginas por tanda.
                        </p>
                        <div className="page-list">
                          {pageList.map((page) => (
                            <label className="check" key={page.id}>
                              <input
                                type="checkbox"
                                checked={pageIds.includes(page.id)}
                                disabled={
                                  saving ||
                                  (pageIds.length >= pageLimit &&
                                    !pageIds.includes(page.id))
                                }
                                onChange={(e) => {
                                  setChosenIds(
                                    e.target.checked
                                      ? [...pageIds, page.id]
                                      : pageIds.filter((id) => id !== page.id),
                                  );
                                }}
                              />
                              {page.name}
                            </label>
                          ))}
                        </div>
                        {pageOffset !== undefined && (
                          <button
                            disabled={loadingPages}
                            onClick={() => void listPages(pageOffset)}
                          >
                            Ver más páginas
                          </button>
                        )}
                      </>
                    )}
                    {settings.testOnly &&
                      pageList.length === 0 &&
                      !loadingPages && (
                        <p className="muted">
                          En modo de prueba solo aparecen páginas creadas con el
                          plugin durante esta sesión.
                        </p>
                      )}
                  </details>
                  <button
                    className="primary hero-action"
                    disabled={!canSave || saving}
                    onClick={() => void sync()}
                  >
                    {saving
                      ? "Guardando…"
                      : existing
                        ? "Actualizar copia para la IA"
                        : "Guardar para la IA"}
                  </button>
                  {settings.testOnly && !canSave && (
                    <p className="muted">
                      Para guardar, crea primero una página desde la IA con el
                      sufijo “- prueba IA”.
                    </p>
                  )}
                  {saveMessage && (
                    <p className="saved" role="status">
                      {saveMessage}
                    </p>
                  )}
                  {!saveMessage && existing && (
                    <p className="muted">
                      Última copia {stamp(existing.updatedAt)}
                      {existing.complete === false && " · Parcial"}
                    </p>
                  )}
                </Section>
                <Section title="Prueba con tu IA">
                  <p className="ai-state">
                    {panel?.clients ? "IA conectada" : "Esperando a tu IA"}
                  </p>
                  <p className="muted">
                    Abre el asistente que configuraste en este equipo y pega el
                    mensaje de prueba.
                  </p>
                  <div className="actions">
                    <button
                      onClick={() =>
                        void copyText(
                          suggestedMessage,
                          "Mensaje copiado. Pégalo en el chat de tu IA.",
                        )
                      }
                    >
                      Copiar mensaje de prueba
                    </button>
                    <button
                      onClick={() => {
                        setTab("Ajustes");
                        setMessage("");
                      }}
                    >
                      Permisos del archivo
                    </button>
                  </div>
                  <details
                    onToggle={(e) => {
                      if (e.currentTarget.open && !aiSetup)
                        void act("client_setup", {}).then((data) =>
                          setAiSetup(clientSetup.safeParse(data).data),
                        );
                    }}
                  >
                    <summary>Configurar mi asistente</summary>
                    <p>
                      En tu asistente de escritorio abre{" "}
                      <strong>
                        Ajustes → Servidores MCP → Añadir servidor
                      </strong>
                      . Ponle el nombre <strong>figma-gateway</strong> y elige{" "}
                      <strong>STDIO</strong>.
                    </p>
                    {aiSetup && (
                      <div className="setup-fields">
                        <label>
                          Comando
                          <input
                            value={aiSetup.command}
                            readOnly
                            onFocus={(e) => e.currentTarget.select()}
                          />
                        </label>
                        <button
                          onClick={() =>
                            void copyText(aiSetup.command, "Comando copiado.")
                          }
                        >
                          Copiar comando
                        </button>
                        <label>
                          Argumento
                          <input
                            value={aiSetup.argument}
                            readOnly
                            onFocus={(e) => e.currentTarget.select()}
                          />
                        </label>
                        <button
                          onClick={() =>
                            void copyText(
                              aiSetup.argument,
                              "Argumento copiado.",
                            )
                          }
                        >
                          Copiar argumento
                        </button>
                      </div>
                    )}
                    <p className="muted">
                      Guarda la configuración, reinicia el asistente y abre un
                      chat nuevo.
                    </p>
                  </details>
                </Section>
              </>
            )}
          </>
        )}
        {tab === "Archivos guardados" && (
          <Section title="Prototipos y librerías">
            <p className="muted">
              {connected
                ? "Aquí puedes consultar las copias locales de todos los archivos que guardaste, aunque estén cerrados."
                : "Conecta el archivo abierto para ver todas las copias guardadas en este equipo."}
            </p>
            {catalogs.length > 0 && (
              <>
                <label>
                  Elige una copia
                  <select
                    value={catalogId}
                    onChange={(e) => selectCatalog(e.target.value)}
                  >
                    <option value="">
                      Selecciona un archivo y sus páginas
                    </option>
                    {catalogs.map((catalog) => (
                      <option key={catalog.id} value={catalog.id}>
                        {catalog.name}
                      </option>
                    ))}
                  </select>
                </label>
                {selectedCatalog && (
                  <p className="muted">
                    {selectedCatalog.count} elementos ·{" "}
                    {stamp(selectedCatalog.updatedAt)}
                    {selectedCatalog.complete === false && " · Copia parcial"}
                  </p>
                )}
                <form
                  className="actions search"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setEmptySearch(false);
                    void act("search_catalog", {
                      catalogId,
                      query,
                      kind: filter || undefined,
                    }).then((data) => {
                      const found = output.safeParse(data);
                      if (!found.success) return;
                      setEntries(found.data.entries);
                      setEmptySearch(!found.data.entries.length);
                    });
                  }}
                >
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar por nombre"
                    aria-label="Buscar por nombre"
                  />
                  <select
                    aria-label="Tipo de elemento"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="">Todos los tipos</option>
                    <option value="component">Componentes</option>
                    <option value="variable">Variables</option>
                    <option value="style">Estilos</option>
                    <option value="screen">Pantallas</option>
                  </select>
                  <button disabled={!catalogId}>Buscar</button>
                </form>
                {emptySearch && (
                  <p className="muted">
                    No hay resultados con ese nombre o tipo.
                  </p>
                )}
                {entries.map((entry) => (
                  <article className="line" key={entry.kind + entry.id}>
                    <strong>{entry.name}</strong>
                    <span>
                      {entryLabels[entry.kind] ?? entry.kind} ·{" "}
                      {sourceLabels[entry.importability] ?? entry.importability}
                    </span>
                  </article>
                ))}
                <div className="actions">
                  <button disabled={!catalogId} onClick={() => void download()}>
                    Descargar copia
                  </button>
                  <label className="filebutton">
                    Importar copia
                    <input
                      type="file"
                      accept=".json,application/json"
                      disabled={!connected}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file) return;
                        if (file.size > 2_000_000) {
                          setMessage("El archivo debe pesar 2 MB o menos.");
                          return;
                        }
                        void file
                          .text()
                          .then((text) =>
                            act(
                              "import_catalog",
                              {
                                snapshot: catalogSnapshot.parse(
                                  JSON.parse(text),
                                ),
                              },
                              "Copia importada.",
                            ),
                          )
                          .catch(() =>
                            setMessage(
                              "El archivo no es una copia compatible.",
                            ),
                          );
                      }}
                    />
                  </label>
                  <button
                    className="danger"
                    disabled={!catalogId}
                    onClick={() => setDeleteId(catalogId)}
                  >
                    Eliminar
                  </button>
                </div>
                {deleteId && (
                  <div className="confirm">
                    <p>¿Eliminar esta copia y sus versiones del equipo?</p>
                    <div className="actions">
                      <button
                        className="danger"
                        onClick={() => {
                          void act(
                            "delete_catalog",
                            { catalogId: deleteId },
                            "Copia eliminada.",
                          );
                          setDeleteId("");
                          setCatalogId("");
                          setEntries([]);
                        }}
                      >
                        Confirmar eliminación
                      </button>
                      <button onClick={() => setDeleteId("")}>
                        Conservar copia
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
            {connected && catalogs.length === 0 && (
              <p>
                En Inicio, pulsa <strong>Guardar para la IA</strong> para añadir
                tu primera copia.
              </p>
            )}
          </Section>
        )}
        {tab === "Actividad" && (
          <Section title="Actividad reciente">
            {!panel?.activity.length && (
              <p className="muted">
                Aquí verás las operaciones activas y recientes.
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
                        "Cancelación solicitada.",
                      )
                    }
                  >
                    Cancelar
                  </button>
                )}
              </article>
            ))}
          </Section>
        )}
        {tab === "Aprobaciones" && (
          <Section title="Cambios que requieren aprobación">
            {!panel?.plans.length && (
              <p className="muted">
                Este archivo no tiene solicitudes de aprobación.
              </p>
            )}
            {panel?.plans.map((plan) => (
              <article key={plan.id}>
                <div className="line">
                  <strong>Eliminar {plan.nodeName}</strong>
                  <span>{plan.status}</span>
                </div>
                <p>
                  {plan.affected} capa{plan.affected === 1 ? "" : "s"} · Vence{" "}
                  {stamp(plan.expiresAt)}
                </p>
                <p className="muted">
                  Solicitud de {plan.requester.slice(0, 12)} · Capa{" "}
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
                          "Eliminación aprobada.",
                        )
                      }
                    >
                      Aprobar eliminación
                    </button>
                    <button
                      onClick={() =>
                        void act(
                          "decide",
                          { planId: plan.id, approve: false },
                          "Eliminación rechazada.",
                        )
                      }
                    >
                      Rechazar
                    </button>
                  </div>
                )}
              </article>
            ))}
          </Section>
        )}
        {tab === "Ajustes" && (
          <>
            <Section title="Permisos del archivo">
              <label>
                Qué puede hacer la IA
                <select
                  disabled={!connected}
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
              <p className="muted">
                Para la primera prueba usa «Leer y crear». Cuando vuelves a
                conectar, el archivo empieza en «Solo lectura».
              </p>
              {settings.testOnly && (
                <p className="muted">
                  Modo de prueba activo. La IA solo puede trabajar en las
                  páginas de prueba que cree durante esta sesión.
                </p>
              )}
              <div className="actions">
                <button
                  disabled={!connected}
                  onClick={() => void act("pause", { paused: !panel?.paused })}
                >
                  {panel?.paused ? "Reanudar IA" : "Pausar IA"}
                </button>
                <button
                  disabled={!connected}
                  onClick={() => {
                    if (ref) setResume(ref);
                    bridge.current?.disconnect();
                    setTab("Inicio");
                  }}
                >
                  Desconectar archivo
                </button>
              </div>
            </Section>
            <Section title="Revisa lo que hace la IA">
              <div className="actions">
                <button onClick={() => setTab("Actividad")}>
                  Ver actividad
                </button>
                <button onClick={() => setTab("Aprobaciones")}>
                  Revisar aprobaciones
                </button>
              </div>
            </Section>
            <Section title="Referencia y conexión">
              <details>
                <summary>Opciones avanzadas</summary>
                {connected && (
                  <>
                    <label>
                      Nombre corto para la IA
                      <input
                        maxLength={160}
                        value={alias}
                        placeholder={document?.alias ?? "Opcional"}
                        onChange={(e) => setAlias(e.target.value)}
                      />
                    </label>
                    <button
                      onClick={() =>
                        void act(
                          "alias",
                          { alias: alias.trim() || undefined },
                          "Nombre actualizado.",
                        )
                      }
                    >
                      Guardar nombre
                    </button>
                    {ref && (
                      <div className="actions">
                        <button
                          onClick={() =>
                            void copyText(
                              ref,
                              "Referencia del archivo copiada.",
                            )
                          }
                        >
                          Copiar referencia del archivo
                        </button>
                      </div>
                    )}
                  </>
                )}
                <label className="check">
                  <input
                    type="checkbox"
                    checked={settings.reconnect}
                    onChange={(e) =>
                      changeSettings({
                        ...settings,
                        reconnect: e.target.checked,
                      })
                    }
                  />
                  Reintentar si se corta la conexión
                </label>
                <p className="muted">{detail}</p>
                <button
                  onClick={() =>
                    void copyText(
                      JSON.stringify(
                        {
                          version: VERSION,
                          protocol: PROTOCOL,
                          endpoint,
                          status,
                          documentRef: ref,
                        },
                        null,
                        2,
                      ),
                      "Diagnóstico copiado.",
                    )
                  }
                >
                  Copiar diagnóstico
                </button>
              </details>
            </Section>
            <Section title="Apariencia">
              <label>
                Tema
                <select
                  value={settings.theme}
                  onChange={(e) =>
                    changeSettings({
                      ...settings,
                      theme: e.target.value as Preferences["theme"],
                    })
                  }
                >
                  <option value="figma">Como Figma</option>
                  <option value="light">Claro</option>
                  <option value="dark">Oscuro</option>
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
                {wide ? "Restaurar tamaño" : "Ampliar panel"}
              </button>
            </Section>
          </>
        )}
        {copyFallback && (
          <textarea
            ref={copyBox}
            aria-label="Texto para copiar"
            readOnly
            value={copyFallback}
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
        {(running || message) && (
          <p className="notice" role="status">
            {message || (running ? "Procesando en Figma…" : "")}
          </p>
        )}
      </main>
      <footer>
        <span>
          {panel?.paused
            ? "IA en pausa"
            : meta
              ? labels[meta.mode]
              : "Abriendo Figma"}
        </span>
        <span>v{VERSION}</span>
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
