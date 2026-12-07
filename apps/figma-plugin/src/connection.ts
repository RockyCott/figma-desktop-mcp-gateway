import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import type { z } from "zod";
import {
  DEFAULT_PORT,
  MAX_PAYLOAD,
  PROTOCOL,
  cancel,
  challenge,
  control,
  dispatch,
  docMeta,
  fatal,
  metadata,
  panelState,
  parseJson,
  progress,
  proofMessage,
  ready,
  registered,
  result,
  token,
} from "../../../packages/protocol/src/wire.js";

import { FetchSocket, webSocket, type PanelSocket } from "./fetch-socket.js";

export const endpoint = "ws://localhost:" + DEFAULT_PORT + "/plugin";
const httpEndpoint = "http://localhost:" + DEFAULT_PORT + "/plugin-channel";
export type Meta = z.infer<typeof docMeta>;
export type Panel = z.infer<typeof panelState>;
export type Status =
  "Disconnected" | "Connecting" | "Reconnecting" | "Connected";
type JoinOptions = {
  secret: string;
  resumeRef?: string;
  alias?: string;
  reconnect: boolean;
};
const instance = () => bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
const post = (pluginMessage: unknown) =>
  parent.postMessage({ pluginMessage }, "*");

export class Connection {
  private socket?: PanelSocket;
  private useHttp = false;
  private timer?: number;
  private bootstrap?: number;
  private timeout?: number;
  private failures = 0;
  private progressId?: string;
  private registered = false;
  private ref?: string;
  private meta?: Meta;
  private options?: JoinOptions;
  private readonly identity = instance();
  private readonly active = new Map<
    string,
    {
      resolve: (value: unknown) => void;
      reject: (error: Error) => void;
      timeout: number;
    }
  >();

  constructor(
    private readonly status: (value: Status, detail: string) => void,
    private readonly document: (ref: string | undefined, meta?: Meta) => void,
    private readonly panel: (state: Panel) => void,
    private readonly preferences: (value: unknown) => void,
    private readonly progress: (value: string) => void,
    private readonly savedCode: (value?: string) => void,
    private readonly storageError: () => void,
  ) {
    window.addEventListener("message", this.receive);
    window.addEventListener("securitypolicyviolation", this.blocked);
    const init = () => post({ type: "init", channel: this.identity });
    init();
    this.bootstrap = window.setTimeout(() => {
      if (!this.meta) init();
    }, 500);
  }

  sendLocal(message: unknown) {
    post({ channel: this.identity, body: message });
  }

  begin(options: JoinOptions) {
    this.disconnect();
    if (!token.safeParse(options.secret).success) {
      this.status(
        "Disconnected",
        "Pega el código completo que muestra la terminal.",
      );
      return;
    }
    this.options = options;
    this.useHttp = false;
    this.open(false);
  }

  setReconnect(reconnect: boolean) {
    if (this.options) this.options.reconnect = reconnect;
  }

  private send(message: Record<string, unknown>) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN)
      throw new Error("The local gateway is disconnected.");
    const data = JSON.stringify({ v: PROTOCOL, ...message });
    if (data.length > MAX_PAYLOAD || this.socket.bufferedAmount > MAX_PAYLOAD)
      throw new Error("The local message or queue is too large.");
    this.socket.send(data);
  }

  private open(retry: boolean) {
    if (!this.options || !this.meta) {
      this.status("Disconnected", "Figma todavía está abriendo el archivo.");
      return;
    }
    const options = this.options;
    const meta = this.meta;
    const socket = this.useHttp
      ? new FetchSocket(httpEndpoint)
      : webSocket(endpoint);
    this.socket = socket;
    this.status(
      retry ? "Reconnecting" : "Connecting",
      "Authenticating the local gateway…",
    );
    const nonce = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
    let verified = false;
    let joining = false;
    let joined = false;
    let refused = false;
    const refuse = (detail: string) => {
      refused = true;
      this.status("Disconnected", detail);
      socket.close();
    };
    this.timeout = window.setTimeout(() => socket.close(), 6500);
    socket.onopen = () => this.send({ type: "hello", role: "plugin", nonce });
    socket.onerror = () => {
      if (socket === this.socket)
        this.status(
          "Disconnected",
          "No encontramos la conexión local. Ejecuta npm run start e inténtalo de nuevo.",
        );
    };
    socket.onclose = () => {
      if (socket !== this.socket) return;
      window.clearTimeout(this.timeout);
      this.socket = undefined;
      this.registered = false;
      this.failActive();
      this.sendLocal({ type: "detach" });
      if (!refused && !verified && !this.useHttp) {
        this.useHttp = true;
        this.open(true);
        return;
      }
      if (!refused && options.reconnect) {
        const delay =
          Math.min(30_000, 800 * 2 ** Math.min(this.failures++, 6)) *
          (0.8 + Math.random() * 0.4);
        this.status(
          "Reconnecting",
          "Se cortó la conexión. Estamos reintentando.",
        );
        this.timer = window.setTimeout(() => this.open(true), delay);
      } else if (!refused)
        this.status("Disconnected", "Se cerró la conexión local.");
    };
    socket.onmessage = ({ data }) => {
      if (
        socket !== this.socket ||
        typeof data !== "string" ||
        data.length > MAX_PAYLOAD
      )
        return;
      const message = parseJson(data);
      const error = fatal.safeParse(message);
      if (error.success) {
        refuse(error.data.error.message);
        return;
      }
      if (!verified) {
        const incoming = challenge.safeParse(message);
        if (!incoming.success) {
          refuse("No se pudo verificar la conexión local.");
          return;
        }
        const server = incoming.data;
        const sign = (side: "gateway" | "peer") =>
          bytesToHex(
            hmac(
              sha256,
              hexToBytes(options.secret),
              utf8ToBytes(proofMessage(side, "plugin", nonce, server.nonce)),
            ),
          );
        if (server.proof !== sign("gateway")) {
          refuse("El código no coincide. Vuelve a copiarlo con npm run setup.");
          return;
        }
        verified = true;
        this.send({ type: "authenticate", proof: sign("peer") });
        return;
      }
      if (!joining && ready.safeParse(message).success) {
        joining = true;
        this.send({
          type: "register",
          instance: this.identity,
          document: this.meta ?? meta,
          alias: options.alias,
          resumeRef: this.ref ?? options.resumeRef,
        });
        return;
      }
      if (!joined) {
        const incoming = registered.safeParse(message);
        if (!incoming.success) return;
        window.clearTimeout(this.timeout);
        this.ref = incoming.data.document.ref;
        this.sendLocal({
          type: "attach",
          ref: this.ref,
          instance: this.identity,
        });
        joined = true;
        this.registered = true;
        this.failures = 0;
        this.document(this.ref, this.meta);
        this.status(
          "Connected",
          this.useHttp
            ? "Conexión local autenticada por HTTP"
            : "Conexión local autenticada por WebSocket",
        );
        return;
      }
      const operation = dispatch.safeParse(message);
      if (operation.success) {
        if (
          operation.data.documentRef === this.ref &&
          operation.data.instance === this.identity
        )
          this.sendLocal(operation.data);
        return;
      }
      const command = cancel.safeParse(message);
      if (command.success) {
        this.sendLocal(command.data);
        return;
      }
      const state = panelState.safeParse(message);
      if (state.success) {
        this.panel(state.data);
        return;
      }
      const response = result.safeParse(message);
      if (response.success) {
        const request = this.active.get(response.data.id);
        if (!request) return;
        this.active.delete(response.data.id);
        window.clearTimeout(request.timeout);
        if (response.data.ok) request.resolve(response.data.data);
        else request.reject(new Error(response.data.error.message));
      }
    };
  }

  call(
    action: z.infer<typeof control>["action"],
    input: Record<string, unknown>,
  ) {
    return new Promise<unknown>((resolve, reject) => {
      const id = instance();
      const timeout = window.setTimeout(() => {
        this.active.delete(id);
        reject(
          new Error(
            "No local response. Check the Activity tab before retrying.",
          ),
        );
      }, 120_000);
      this.active.set(id, { resolve, reject, timeout });
      try {
        this.send({ type: "control", action, id, input });
      } catch (error) {
        window.clearTimeout(timeout);
        this.active.delete(id);
        reject(error);
      }
    });
  }

  private failActive() {
    for (const item of this.active.values()) {
      window.clearTimeout(item.timeout);
      item.reject(new Error("The local gateway connection closed."));
    }
    this.active.clear();
  }

  private blocked = (event: SecurityPolicyViolationEvent) => {
    if (!event.effectiveDirective.startsWith("connect-src")) return;
    if (event.blockedURI.startsWith("ws:") && !this.useHttp)
      this.socket?.close();
  };

  private receive = (event: MessageEvent) => {
    const message = event.data?.pluginMessage;
    if (!message || message.channel !== this.identity) return;
    const body: unknown = message.body;
    const update = metadata.safeParse(body);
    if (update.success) {
      this.meta = update.data.document;
      this.document(this.ref, this.meta);
      if (this.registered && this.socket?.readyState === WebSocket.OPEN)
        this.send(update.data);
      return;
    }
    if (!body || typeof body !== "object" || !("type" in body)) return;
    if (body.type === "saved-code") {
      this.savedCode(
        token.safeParse("code" in body ? body.code : undefined).data,
      );
      return;
    }
    if (body.type === "saved-code-error") {
      this.storageError();
      return;
    }
    if (body.type === "preferences" && "value" in body) {
      this.preferences(body.value);
      return;
    }
    const activity = progress.safeParse(body);
    if (activity.success) {
      this.progressId = activity.data.id;
      this.progress(activity.data.message);
    }
    const response = result.safeParse(body);
    if (response.success && response.data.id === this.progressId) {
      this.progressId = undefined;
      this.progress("");
    }
    if (
      (!activity.success && !response.success) ||
      this.socket?.readyState !== WebSocket.OPEN ||
      !this.registered
    )
      return;
    try {
      this.send(response.success ? response.data : activity.data!);
    } catch {
      if (response.success)
        this.send({
          type: "result",
          id: response.data.id,
          ok: false,
          error: {
            code: "PAYLOAD_TOO_LARGE",
            message: "The sandbox output exceeded the local transport limit.",
          },
        });
    }
  };

  disconnect() {
    window.clearTimeout(this.timer);
    window.clearTimeout(this.timeout);
    const socket = this.socket;
    this.socket = undefined;
    this.options = undefined;
    this.progressId = undefined;
    this.progress("");
    this.ref = undefined;
    this.registered = false;
    socket?.close();
    this.failActive();
    this.sendLocal({ type: "detach" });
    this.document(undefined, this.meta);
    this.status("Disconnected", "Este archivo está desconectado.");
  }
  close() {
    window.clearTimeout(this.bootstrap);
    this.disconnect();
    window.removeEventListener("message", this.receive);
    window.removeEventListener("securitypolicyviolation", this.blocked);
  }
}
