import {
  setInterval,
  setTimeout,
  clearInterval,
  clearTimeout,
} from "node:timers";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import * as args from "../../../packages/protocol/src/actions.js";
import {
  catalogSnapshot,
  extraction,
} from "../../../packages/protocol/src/catalog.js";
import {
  commands,
  documentRef,
  id,
  name,
  permitted,
  requiredAccess,
  type Command,
} from "../../../packages/protocol/src/commands.js";
import {
  HOST,
  MAX_PAYLOAD,
  PROTOCOL,
  VERSION,
  GatewayError,
  activityEntry,
  authenticate,
  call,
  cancel,
  control,
  dispatch,
  documentEntry,
  errorBody,
  hello,
  metadata,
  parseJson,
  planView,
  progress,
  register,
  result,
  role,
} from "../../../packages/protocol/src/wire.js";
import { sameProof, signedProof } from "./auth.js";
import { randomToken, type Config } from "./config.js";
import { Storage } from "./storage.js";
import { PluginHttp, pluginOrigin, type GatewaySocket } from "./plugin-http.js";

type DocumentEntry = z.infer<typeof documentEntry>;
type Role = z.infer<typeof role>;
type Activity = z.infer<typeof activityEntry>;
type Plan = {
  view: z.infer<typeof planView>;
  instance: string;
  fingerprint: string;
  revision: number;
  expires: number;
};
type Peer = {
  role: Role;
  id: string;
  socket: GatewaySocket;
  ref?: string;
  alive: boolean;
  requests: Map<string, AbortController>;
  seen: Set<string>;
};
type InFlight = {
  peer: Peer;
  finish: (error: unknown, data?: unknown) => void;
  progress?: (event: z.infer<typeof progress>) => void;
};
const now = () => new Date().toISOString();
const uuid = () => randomUUID().replaceAll("-", "");
const gatewayUnavailable = () =>
  new GatewayError(
    "GATEWAY_UNAVAILABLE",
    "Start the local gateway with npm run start.",
  );
const cancelled = () =>
  new GatewayError(
    "OPERATION_CANCELLED",
    "The operation was cancelled before dispatch.",
  );

export class Gateway {
  private readonly server: Server;
  private readonly ipv6: Server;
  private readonly pluginHttp: PluginHttp;
  private readonly pluginUpgrades = { accepted: 0, rejected: 0 };
  private readonly wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_PAYLOAD,
    perMessageDeflate: false,
  });
  private readonly peers = new Set<Peer>();
  private readonly live = new Map<string, Peer>();
  private readonly documents = new Map<string, DocumentEntry>();
  private readonly flight = new Map<string, InFlight>();
  private readonly writing = new Map<
    string,
    { tail: Promise<void>; count: number; fenced: boolean }
  >();
  private logs = new Map<string, Activity>();
  private readonly plans = new Map<string, Plan>();
  private store!: Storage;
  private heartbeat?: NodeJS.Timeout;
  private panelTimer?: NodeJS.Timeout;
  private paused = false;
  private stopped = false;

  constructor(private readonly config: Config) {
    this.pluginHttp = new PluginHttp(config.port, (socket) =>
      this.accept(socket, "plugin"),
    );
    const server = () =>
      createServer((req, res) => {
        void this.pluginHttp.handle(req, res).catch(() => {
          if (!res.headersSent) res.writeHead(400);
          res.end();
        });
      });
    this.server = server();
    this.ipv6 = server();
  }

  private configureUpgrade(server: Server) {
    server.on("upgrade", (request, socket, head) => {
      const route = request.url;
      const origin = request.headers.origin;
      const trustedHost =
        request.headers.host === HOST + ":" + this.config.port ||
        (route === "/plugin" &&
          request.headers.host === "localhost:" + this.config.port);
      const validOrigin =
        route === "/plugin" ? pluginOrigin(origin) : origin === undefined;
      if (
        !trustedHost ||
        !validOrigin ||
        !["/plugin", "/client", "/admin"].includes(route ?? "") ||
        this.wss.clients.size >= 64
      ) {
        if (route === "/plugin") this.pluginUpgrades.rejected++;
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        return;
      }
      this.wss.handleUpgrade(request, socket, head, (ws) => {
        if (route === "/plugin") this.pluginUpgrades.accepted++;
        this.accept(ws, route!.slice(1) as Role);
      });
    });
  }

  async listen() {
    this.configureUpgrade(this.server);
    this.configureUpgrade(this.ipv6);
    await new Promise<void>((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(this.config.port, HOST, () => {
        this.server.removeListener("error", reject);
        try {
          this.store = new Storage(this.config.dir);
          for (const doc of this.store.documents())
            this.documents.set(doc.ref, doc);
          for (const entry of this.store.activity())
            this.logs.set(entry.id, entry);
          resolve();
        } catch (error) {
          this.server.close();
          reject(error);
        }
      });
    });
    await new Promise<void>((resolve) => {
      // Browsers may resolve localhost to ::1 even when the local adapter uses IPv4.
      const unavailable = () => resolve();
      this.ipv6.once("error", unavailable);
      this.ipv6.listen(
        { port: this.config.port, host: "::1", ipv6Only: true },
        () => {
          this.ipv6.removeListener("error", unavailable);
          resolve();
        },
      );
    });
    this.heartbeat = setInterval(() => {
      for (const peer of this.peers) {
        if (!peer.alive) this.drop(peer, "stale");
        else {
          peer.alive = false;
          peer.socket.ping();
        }
      }
      this.expirePlans();
    }, 15_000).unref();
    return this;
  }

  async close() {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.heartbeat);
    clearTimeout(this.panelTimer);
    for (const peer of [...this.peers]) this.drop(peer);
    for (const socket of this.wss.clients) socket.terminate();
    this.wss.close();
    this.pluginHttp.close();
    await Promise.all(
      [this.server, this.ipv6]
        .filter((server) => server.listening)
        .map(
          (server) =>
            new Promise<void>((resolve) => server.close(() => resolve())),
        ),
    );
    this.store.close();
  }

  private send(socket: GatewaySocket, message: Record<string, unknown>) {
    if (socket.readyState !== WebSocket.OPEN) throw gatewayUnavailable();
    const data = JSON.stringify({ v: PROTOCOL, ...message });
    if (Buffer.byteLength(data) > MAX_PAYLOAD)
      throw new GatewayError(
        "PAYLOAD_TOO_LARGE",
        "Message exceeds the local transport limit.",
      );
    if (socket.bufferedAmount > MAX_PAYLOAD)
      throw new GatewayError(
        "BUSY",
        "The local connection has too much queued output.",
      );
    socket.send(data);
  }

  private respond(
    socket: GatewaySocket,
    id: string,
    error: unknown,
    data?: unknown,
  ) {
    if (socket.readyState !== WebSocket.OPEN) return;
    try {
      this.send(
        socket,
        error
          ? { type: "result", id, ok: false, error: errorBody(error) }
          : { type: "result", id, ok: true, data },
      );
    } catch (sendError) {
      try {
        this.send(socket, {
          type: "result",
          id,
          ok: false,
          error: errorBody(sendError),
        });
      } catch {
        socket.terminate();
      }
    }
  }

  private accept(socket: GatewaySocket, peerRole: Role) {
    const secret = this.config.secrets[peerRole];
    let nonces: [string, string] | undefined;
    let peer: Peer | undefined;
    const timeout = setTimeout(() => socket.terminate(), 5000);
    socket.on("error", () => socket.terminate());
    socket.on("close", () => {
      clearTimeout(timeout);
      if (peer) this.drop(peer);
    });
    socket.on("pong", () => {
      if (!peer) return;
      peer.alive = true;
      const doc = peer.ref && this.documents.get(peer.ref);
      if (doc) doc.lastSeen = now();
    });
    socket.on("message", (raw, binary) => {
      const message = binary ? undefined : parseJson(raw.toString());
      try {
        if (peer) {
          this.receive(peer, message);
          return;
        }
        if (!nonces) {
          if (
            typeof message === "object" &&
            message !== null &&
            "v" in message &&
            message.v !== PROTOCOL
          ) {
            throw new GatewayError(
              "PROTOCOL_VERSION_MISMATCH",
              "Rebuild the plugin and gateway to the same version.",
            );
          }
          const incoming = hello.parse(message);
          if (incoming.role !== peerRole)
            throw new GatewayError(
              "PERMISSION_DENIED",
              "Session role does not match its endpoint.",
            );
          nonces = [incoming.nonce, randomToken()];
          this.send(socket, {
            type: "challenge",
            nonce: nonces[1],
            proof: signedProof(secret, "gateway", peerRole, ...nonces),
          });
          return;
        }
        const incoming = authenticate.parse(message);
        if (
          !sameProof(
            incoming.proof,
            signedProof(secret, "peer", peerRole, ...nonces),
          )
        ) {
          throw new GatewayError(
            "PERMISSION_DENIED",
            "The local pairing credential was rejected.",
          );
        }
        clearTimeout(timeout);
        peer = {
          role: peerRole,
          id: uuid(),
          socket,
          alive: true,
          seen: new Set(),
          requests: new Map(),
        };
        this.peers.add(peer);
        this.send(socket, {
          type: "ready",
          session: peer.id,
          version: VERSION,
        });
        this.publish();
      } catch (error) {
        try {
          this.send(socket, { type: "fatal", error: errorBody(error) });
        } finally {
          socket.close(1008, "Invalid gateway message");
        }
      }
    });
  }

  private drop(peer: Peer, status: "disconnected" | "stale" = "disconnected") {
    if (!this.peers.delete(peer)) return;
    const ref = peer.ref;
    if (ref && this.live.get(ref) === peer) {
      this.live.delete(ref);
      const doc = this.documents.get(ref)!;
      doc.status = status;
      doc.lastSeen = now();
      this.store.document(doc);
      for (const [id, plan] of this.plans)
        if (plan.view.documentRef === ref) this.plans.delete(id);
      for (const pending of this.flight.values()) {
        if (pending.peer === peer)
          pending.finish(
            new GatewayError(
              "DOCUMENT_NOT_CONNECTED",
              "The Figma plugin disconnected.",
            ),
          );
      }
    }
    for (const controller of peer.requests.values()) controller.abort();
    peer.socket.terminate();
    this.publish();
  }

  private receive(peer: Peer, message: unknown) {
    if (
      typeof message !== "object" ||
      message === null ||
      !("type" in message)
    ) {
      throw new GatewayError(
        "INVALID_REQUEST",
        "Expected a versioned gateway message.",
      );
    }
    if (peer.role !== "plugin") {
      if (message.type === "cancel") {
        peer.requests.get(cancel.parse(message).id)?.abort();
        return;
      }
      const request = call.parse(message);
      this.request(peer, request.id, (signal) =>
        this.action(peer, request.action, request.input, signal, (event) => {
          if (peer.socket.readyState === WebSocket.OPEN)
            this.send(peer.socket, { ...event, id: request.id });
        }),
      );
      return;
    }
    if (message.type === "register") {
      if (peer.ref)
        throw new GatewayError(
          "CONFLICT",
          "This plugin is already registered.",
        );
      this.register(peer, register.parse(message));
      return;
    }
    if (!peer.ref)
      throw new GatewayError(
        "PERMISSION_DENIED",
        "Register a Figma document first.",
      );
    if (message.type === "metadata") {
      const update = metadata.parse(message).document;
      const doc = this.documents.get(peer.ref)!;
      if (
        update.fileKey !== doc.fileKey ||
        update.editor !== doc.editor ||
        update.testOnly !== doc.testOnly
      ) {
        throw new GatewayError(
          "CONFLICT",
          "Registered document identity changed. Reconnect the plugin.",
        );
      }
      Object.assign(doc, update, { lastSeen: now() });
      this.publish();
      return;
    }
    if (message.type === "result" || message.type === "progress") {
      const event =
        message.type === "result"
          ? result.parse(message)
          : progress.parse(message);
      const pending = this.flight.get(event.id);
      if (!pending || pending.peer !== peer) return;
      if (event.type === "progress") {
        try {
          pending.progress?.(event);
        } catch {
          /* Observer disconnected. */
        }
      } else if (event.ok) pending.finish(null, event.data);
      else
        pending.finish(
          new GatewayError(
            event.error.code,
            event.error.message,
            event.error.details,
          ),
        );
      return;
    }
    const request = control.parse(message);
    this.request(peer, request.id, (signal) =>
      this.panelAction(peer, request.action, request.input, signal),
    );
  }

  private request(
    peer: Peer,
    id: string,
    work: (signal: AbortSignal) => Promise<unknown>,
  ) {
    if (
      peer.seen.has(id) ||
      peer.requests.size >= 16 ||
      peer.seen.size >= 100_000
    ) {
      this.respond(
        peer.socket,
        id,
        new GatewayError(
          "BUSY",
          "Duplicate request or session request limit reached.",
        ),
      );
      return;
    }
    peer.seen.add(id);
    const controller = new AbortController();
    peer.requests.set(id, controller);
    void Promise.resolve()
      .then(() => work(controller.signal))
      .then(
        (data) => this.respond(peer.socket, id, null, data),
        (error: unknown) => this.respond(peer.socket, id, error),
      )
      .finally(() => {
        peer.requests.delete(id);
      });
  }

  private register(peer: Peer, request: z.infer<typeof register>) {
    const prior = request.resumeRef
      ? this.documents.get(request.resumeRef)
      : undefined;
    if (request.resumeRef && !prior)
      throw new GatewayError(
        "DOCUMENT_NOT_FOUND",
        "The requested document reference is unknown to this gateway.",
      );
    if (prior && prior.fileKey !== request.document.fileKey) {
      throw new GatewayError(
        "CONFLICT",
        "The Figma file key differs from the stored document.",
      );
    }
    const keyed = request.document.fileKey
      ? [...this.documents.values()].find(
          (entry) => entry.fileKey === request.document.fileKey,
        )
      : undefined;
    if (prior && keyed && keyed.ref !== prior.ref)
      throw new GatewayError(
        "DOCUMENT_REFERENCE_AMBIGUOUS",
        "This file key belongs to a different document reference.",
      );
    const known = prior ?? keyed;
    if (known && this.live.has(known.ref))
      throw new GatewayError(
        "CONFLICT",
        "The document reference is already connected. Disconnect the previous instance first.",
      );
    if (!known && this.documents.size >= 100)
      throw new GatewayError(
        "BUSY",
        "The workspace limit of 100 documents has been reached.",
      );
    const ref = known?.ref ?? "doc_" + uuid();
    const alias = request.alias ?? known?.alias;
    this.checkAlias(ref, alias);
    const entry: DocumentEntry = {
      ...request.document,
      ref,
      instance: request.instance,
      alias,
      status: "connected",
      connectedAt: now(),
      lastSeen: now(),
    };
    this.store.document(entry);
    this.documents.set(ref, entry);
    this.live.set(ref, peer);
    peer.ref = ref;
    this.send(peer.socket, { type: "registered", document: entry });
    this.publish();
  }

  private checkAlias(ref: string, alias?: string) {
    if (
      alias &&
      [...this.documents.values()].some(
        (doc) =>
          doc.ref !== ref && doc.alias?.toLowerCase() === alias.toLowerCase(),
      )
    ) {
      throw new GatewayError(
        "CONFLICT",
        "This document alias is already in use.",
      );
    }
  }

  private expirePlans() {
    let changed = false;
    for (const [id, plan] of this.plans)
      if (plan.expires <= Date.now()) {
        this.plans.delete(id);
        changed = true;
      }
    if (changed) this.publish();
  }

  private publish() {
    if (this.panelTimer || this.stopped) return;
    this.panelTimer = setTimeout(() => {
      this.panelTimer = undefined;
      const clients = [...this.peers].filter(
        (peer) => peer.role === "client",
      ).length;
      if (!this.live.size) return;
      const catalogs = this.store.panelCatalogs();
      for (const [ref, peer] of this.live) {
        try {
          this.send(peer.socket, {
            type: "panel",
            paused: this.paused,
            clients,
            documents: [...this.documents.values()],
            activity: [...this.logs.values()].slice(0, 60),
            plans: [...this.plans.values()]
              .filter((plan) => plan.view.documentRef === ref)
              .slice(0, 30)
              .map((plan) => plan.view),
            catalogs,
          });
        } catch {
          this.drop(peer);
        }
      }
    }, 120).unref();
  }

  private getLive(ref: string) {
    const doc = this.documents.get(ref);
    if (!doc)
      throw new GatewayError(
        "DOCUMENT_NOT_FOUND",
        "Discover a document reference using figma_workspace_list.",
      );
    const peer = this.live.get(ref);
    if (!peer)
      throw new GatewayError(
        "USER_ACTION_REQUIRED",
        "Open the named file in Figma Desktop, run the plugin, and reconnect using this document reference.",
        {
          documentRef: ref,
          name: doc.name,
          alias: doc.alias,
          url: doc.fileKey
            ? "https://www.figma.com/design/" + encodeURIComponent(doc.fileKey)
            : undefined,
        },
      );
    return { doc, peer };
  }

  private updateLog(entry: Activity) {
    if (this.stopped) return;
    this.store.log(entry);
    this.logs = new Map([
      [entry.id, entry],
      ...[...this.logs].filter(([id]) => id !== entry.id).slice(0, 99),
    ]);
    this.publish();
  }

  private async run(
    ref: string,
    command: Command,
    input: unknown,
    client: string,
    signal: AbortSignal,
    report?: InFlight["progress"],
  ) {
    const params = commands[command].parse(input);
    const required = requiredAccess(command, params);
    const writes = command !== "_delete_check" && required !== "read";
    const initial = this.getLive(ref);
    const queue = this.writing.get(ref) ?? {
      tail: Promise.resolve(),
      count: 0,
      fenced: false,
    };
    if (this.flight.size >= 64 || (writes && queue.count >= 12))
      throw new GatewayError("BUSY", "The operation queue is full.");
    let release: (() => void) | undefined;
    if (writes) {
      if (queue.fenced)
        throw new GatewayError(
          "OPERATION_STATE_UNKNOWN",
          "A previous write is awaiting reconciliation. Inspect the target before reconnecting or retrying.",
        );
      this.writing.set(ref, queue);
      const previous = queue.tail;
      queue.count++;
      queue.tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
    }
    try {
      if (signal.aborted) throw cancelled();
      const { doc, peer } = this.getLive(ref);
      if (initial.peer !== peer)
        throw new GatewayError(
          "DOCUMENT_NOT_CONNECTED",
          "The target plugin session changed. Reissue an explicit request.",
        );
      if (this.paused || !permitted(doc.mode, required))
        throw new GatewayError(
          "PERMISSION_DENIED",
          this.paused
            ? "AI operations are paused in the local panel."
            : "Change this document's access mode in the local panel.",
        );
      if (writes && queue.fenced)
        throw new GatewayError(
          "OPERATION_STATE_UNKNOWN",
          "A previous write on this document has not settled.",
        );
      const operationId = uuid();
      const startedAt = now();
      this.updateLog({
        id: operationId,
        documentRef: ref,
        command,
        client,
        startedAt,
        status: "running",
      });
      const started = performance.now();
      try {
        const value = await new Promise<unknown>((resolve, reject) => {
          let returned = false;
          const finish = (error: unknown, data?: unknown) => {
            this.flight.delete(operationId);
            clearTimeout(timer);
            signal.removeEventListener("abort", abort);
            if (returned) {
              queue.fenced = false;
              if (queue.count === 0) this.writing.delete(ref);
              this.recordResult(
                operationId,
                ref,
                command,
                client,
                startedAt,
                started,
                error,
                peer.socket.readyState !== WebSocket.OPEN,
              );
              return;
            }
            if (
              error instanceof GatewayError &&
              error.code === "DOCUMENT_NOT_CONNECTED" &&
              writes
            ) {
              reject(
                new GatewayError(
                  "OPERATION_STATE_UNKNOWN",
                  "The plugin disconnected after a write was dispatched. Inspect the target before retrying.",
                  { operationId, documentRef: ref },
                ),
              );
            } else if (error) reject(error);
            else resolve(data);
          };
          const interrupt = (
            reason: "OPERATION_TIMEOUT" | "OPERATION_CANCELLED",
          ) => {
            try {
              this.send(peer.socket, { type: "cancel", id: operationId });
            } catch {
              /* Transport is gone. */
            }
            if (writes) {
              queue.fenced = true;
              returned = true;
              signal.removeEventListener("abort", abort);
              reject(
                new GatewayError(
                  "OPERATION_STATE_UNKNOWN",
                  "A write was dispatched and may have completed. Inspect the operation and document before taking further action.",
                  { operationId, documentRef: ref, reason },
                ),
              );
            } else
              finish(
                new GatewayError(
                  reason,
                  reason === "OPERATION_TIMEOUT"
                    ? "The Figma operation timed out."
                    : "The Figma operation was cancelled.",
                ),
              );
          };
          const abort = () => interrupt("OPERATION_CANCELLED");
          const timer = setTimeout(
            () => interrupt("OPERATION_TIMEOUT"),
            this.config.timeout,
          );
          signal.addEventListener("abort", abort, { once: true });
          this.flight.set(operationId, { peer, finish, progress: report });
          try {
            const event = dispatch.parse({
              v: PROTOCOL,
              type: "dispatch",
              id: operationId,
              documentRef: ref,
              instance: doc.instance,
              client,
              command,
              input: params,
            });
            this.send(peer.socket, event);
          } catch (error) {
            finish(error);
          }
        });
        this.recordResult(
          operationId,
          ref,
          command,
          client,
          startedAt,
          started,
        );
        return {
          operationId,
          documentRef: ref,
          durationMs: Math.round(performance.now() - started),
          value,
        };
      } catch (error) {
        this.recordResult(
          operationId,
          ref,
          command,
          client,
          startedAt,
          started,
          error,
        );
        throw error;
      }
    } finally {
      if (release) {
        queue.count--;
        if (!queue.count && !queue.fenced) this.writing.delete(ref);
        release();
      }
    }
  }

  private recordResult(
    id: string,
    ref: string,
    command: Command,
    client: string,
    startedAt: string,
    started: number,
    error?: unknown,
    unknown = false,
  ) {
    const code = unknown
      ? "OPERATION_STATE_UNKNOWN"
      : error
        ? errorBody(error).code
        : undefined;
    this.updateLog({
      id,
      documentRef: ref,
      command,
      client,
      startedAt,
      durationMs: Math.round(performance.now() - started),
      code,
      status:
        code === "OPERATION_STATE_UNKNOWN"
          ? "unknown"
          : code === "OPERATION_CANCELLED"
            ? "cancelled"
            : error
              ? "failed"
              : "done",
    });
  }

  private async action(
    peer: Peer,
    action: string,
    input: unknown,
    signal: AbortSignal,
    report?: InFlight["progress"],
  ): Promise<unknown> {
    switch (action) {
      case "status":
        return {
          version: VERSION,
          protocol: PROTOCOL,
          port: this.config.port,
          paused: this.paused,
          clients: [...this.peers].filter((item) => item.role === "client")
            .length,
          connectedDocuments: this.live.size,
          knownDocuments: this.documents.size,
          ipv6Loopback: this.ipv6.listening,
          pluginUpgrades: this.pluginUpgrades,
        };
      case "documents":
        return [...this.documents.values()];
      case "catalogs":
        return this.store.catalogs();
      case "operation_status": {
        const operationId = args.operationArgs.parse(input).operationId;
        const entry =
          this.logs.get(operationId) ??
          this.store.activity().find((item) => item.id === operationId);
        if (!entry)
          throw new GatewayError(
            "DOCUMENT_NOT_FOUND",
            "This operation is outside the recent activity window.",
          );
        return entry;
      }
      case "execute": {
        const call = args.executeArgs.parse(input);
        if (call.command.startsWith("_") || call.command === "catalog_extract")
          throw new GatewayError(
            "PERMISSION_DENIED",
            "Use the public approval or catalog workflow.",
          );
        return this.run(
          call.documentRef,
          call.command,
          call.params,
          peer.id,
          signal,
          report,
        );
      }
      case "sync_catalog":
        return this.sync(args.syncArgs.parse(input), peer.id, signal, report);
      case "search_catalog": {
        const query = args.searchArgs.parse(input);
        const meta = this.store
          .catalogs()
          .find((item) => item.id === query.catalogId);
        return this.store.search(
          query.catalogId,
          query.query,
          query.kind,
          query.offset,
          query.limit,
          !!meta && this.live.has(meta.documentRef),
        );
      }
      case "export_catalog": {
        const query = args.snapshotArgs.parse(input);
        return this.store.snapshot(query.catalogId, query.version);
      }
      case "import_catalog":
        return this.store.save(args.importArgs.parse(input).snapshot);
      case "rename_catalog": {
        const query = args.renameArgs.parse(input);
        return this.store.rename(query.catalogId, query.name);
      }
      case "prepare_delete":
        return this.prepareDelete(peer, args.planArgs.parse(input), signal);
      case "execute_plan":
        return this.executePlan(
          peer,
          z.strictObject({ planId: id }).parse(input).planId,
          signal,
        );
      case "delete_catalog":
        if (peer.role !== "admin") break;
        return this.store.delete(args.catalogArgs.parse(input).catalogId);
      case "shutdown":
        if (peer.role !== "admin") break;
        setTimeout(() => {
          void this.close();
        }, 50);
        return { stopped: true };
    }
    throw new GatewayError(
      "PERMISSION_DENIED",
      "This session cannot execute that gateway action.",
    );
  }

  private async sync(
    input: z.output<typeof args.syncArgs>,
    client: string,
    signal: AbortSignal,
    report?: InFlight["progress"],
  ) {
    const doc = this.getLive(input.documentRef).doc;
    const data = await this.run(
      input.documentRef,
      "catalog_extract",
      { pageIds: input.pageIds, limit: input.limit },
      client,
      signal,
      report,
    );
    if (signal.aborted) throw cancelled();
    const extractedAt = now();
    const fresh = extraction.parse(data.value);
    let entries = fresh.entries.map((entry) => ({ ...entry, extractedAt }));
    let pages = fresh.pages;
    if (input.incremental) {
      if (!input.catalogId)
        throw new GatewayError(
          "INVALID_REQUEST",
          "Pass a catalog ID to refresh a subset of pages.",
        );
      const previous = this.store.snapshot(input.catalogId);
      if (previous.documentRef !== input.documentRef) {
        throw new GatewayError(
          "CONFLICT",
          "The catalog belongs to another document.",
        );
      }
      if (!previous.complete || !fresh.complete) {
        throw new GatewayError(
          "CONFLICT",
          "Incremental sync requires complete page data. Refresh the whole catalog with sufficient extraction limits.",
        );
      }
      const changed = new Set(fresh.pages);
      const present = new Set(
        fresh.entries.map(({ kind, id }) => kind + ":" + id),
      );
      const preserved = previous.entries.filter(
        (entry) =>
          entry.pageId &&
          !changed.has(entry.pageId) &&
          !present.has(entry.kind + ":" + entry.id),
      );
      entries = [
        ...entries,
        ...preserved.map((entry) => ({
          ...entry,
          extractedAt: entry.extractedAt ?? previous.extractedAt,
        })),
      ];
      pages = [...new Set([...previous.pages, ...fresh.pages])];
    }
    const catalogName =
      input.catalogId &&
      this.store.catalogs().find((catalog) => catalog.id === input.catalogId)
        ?.name;
    const snapshot = catalogSnapshot.parse({
      ...fresh,
      entries,
      pages,
      schema: 1,
      name: input.name ?? catalogName ?? doc.alias ?? doc.name,
      documentRef: input.documentRef,
      extractedAt,
    });
    const saved = this.store.save(snapshot, input.catalogId);
    this.publish();
    return saved;
  }

  private async prepareDelete(
    peer: Peer,
    input: z.infer<typeof args.planArgs>,
    signal: AbortSignal,
  ) {
    this.expirePlans();
    if (this.plans.size >= 30)
      throw new GatewayError("BUSY", "Too many active approvals.");
    const instance = this.getLive(input.documentRef).doc.instance;
    const checked = await this.run(
      input.documentRef,
      "_delete_check",
      { nodeId: input.nodeId },
      peer.id,
      signal,
    );
    const state = z
      .object({
        name,
        fingerprint: z.string().max(512_000),
        revision: z.number().int().nonnegative(),
        affected: z.number().int().positive(),
      })
      .parse(checked.value);
    if (this.getLive(input.documentRef).doc.instance !== instance)
      throw new GatewayError(
        "STALE_PLAN",
        "The document session changed while preparing the plan.",
      );
    const expires = Date.now() + 120_000;
    const view = planView.parse({
      id: uuid(),
      documentRef: input.documentRef,
      nodeId: input.nodeId,
      nodeName: state.name,
      affected: state.affected,
      requester: peer.id,
      expiresAt: new Date(expires).toISOString(),
      risk: "destructive",
      status: "pending",
    });
    this.plans.set(view.id, {
      view,
      instance,
      expires,
      fingerprint: state.fingerprint,
      revision: state.revision,
    });
    this.publish();
    return {
      ...view,
      nextAction: "Review the plan in the Figma plugin Approvals tab.",
    };
  }

  private async executePlan(peer: Peer, id: string, signal: AbortSignal) {
    const plan = this.plans.get(id);
    if (!plan || plan.expires <= Date.now())
      throw new GatewayError("PLAN_EXPIRED", "Prepare a new plan.");
    if (plan.view.requester !== peer.id)
      throw new GatewayError(
        "PERMISSION_DENIED",
        "Only the requesting MCP session can execute this plan.",
      );
    if (plan.view.status !== "approved")
      throw new GatewayError(
        "APPROVAL_REQUIRED",
        "The local Figma operator must approve a pending plan.",
      );
    if (this.getLive(plan.view.documentRef).doc.instance !== plan.instance)
      throw new GatewayError("STALE_PLAN", "The Figma session changed.");
    plan.view.status = "executed";
    this.publish();
    return this.run(
      plan.view.documentRef,
      "_delete_apply",
      {
        nodeId: plan.view.nodeId,
        revision: plan.revision,
        fingerprint: plan.fingerprint,
        expiresAt: plan.expires,
      },
      peer.id,
      signal,
    );
  }

  private async panelAction(
    peer: Peer,
    action: z.infer<typeof control>["action"],
    input: unknown,
    signal: AbortSignal,
  ) {
    const ref = documentRef.parse(peer.ref);
    switch (action) {
      case "pause": {
        this.paused = z
          .strictObject({ paused: z.boolean() })
          .parse(input).paused;
        if (this.paused)
          for (const [id, operation] of this.flight) {
            try {
              this.send(operation.peer.socket, { type: "cancel", id });
            } catch {
              /* Already disconnected. */
            }
          }
        this.publish();
        return { paused: this.paused };
      }
      case "alias": {
        const alias = z
          .strictObject({ alias: name.optional() })
          .parse(input).alias;
        this.checkAlias(ref, alias);
        const doc = this.documents.get(ref)!;
        doc.alias = alias;
        this.store.document(doc);
        this.publish();
        return { alias };
      }
      case "decide": {
        const decision = z
          .strictObject({ planId: id, approve: z.boolean() })
          .parse(input);
        const plan = this.plans.get(decision.planId);
        if (!plan || plan.expires <= Date.now())
          throw new GatewayError("PLAN_EXPIRED", "This request expired.");
        if (
          plan.view.documentRef !== ref ||
          plan.instance !== this.documents.get(ref)?.instance ||
          plan.view.status !== "pending"
        ) {
          throw new GatewayError(
            "PERMISSION_DENIED",
            "This approval no longer belongs to the current plugin session.",
          );
        }
        plan.view.status = decision.approve ? "approved" : "rejected";
        this.publish();
        return { status: plan.view.status };
      }
      case "client_setup":
        z.strictObject({}).parse(input);
        return {
          command: process.execPath,
          argument: fileURLToPath(new URL("./mcp.js", import.meta.url)),
        };
      case "pages": {
        const data = commands.page_list.parse(input);
        const response = await this.run(
          ref,
          "page_list",
          data,
          peer.id,
          signal,
        );
        return response.value;
      }
      case "sync": {
        const data = args.syncArgs.omit({ documentRef: true }).parse(input);
        return this.sync({ ...data, documentRef: ref }, peer.id, signal);
      }
      case "search_catalog":
      case "export_catalog":
      case "import_catalog":
      case "rename_catalog": {
        const response = await this.action(peer, action, input, signal);
        this.publish();
        return response;
      }
      case "delete_catalog": {
        const response = this.store.delete(
          args.catalogArgs.parse(input).catalogId,
        );
        this.publish();
        return response;
      }
      case "cancel": {
        const operationId = args.operationArgs.parse(input).operationId;
        const active = this.flight.get(operationId);
        if (active?.peer !== peer)
          throw new GatewayError(
            "PERMISSION_DENIED",
            "This operation is no longer active in this document.",
          );
        this.send(peer.socket, { type: "cancel", id: operationId });
        return { requested: true };
      }
    }
  }
}
