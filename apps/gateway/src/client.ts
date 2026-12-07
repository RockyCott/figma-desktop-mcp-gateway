import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocket } from "ws";
import type { z } from "zod";
import {
  HOST,
  MAX_PAYLOAD,
  PROTOCOL,
  GatewayError,
  challenge,
  fatal,
  parseJson,
  progress,
  ready,
  result,
} from "../../../packages/protocol/src/wire.js";
import { sameProof, signedProof } from "./auth.js";
import { configuration, randomToken, type Config } from "./config.js";

type Pending = {
  finish(error: unknown, data?: unknown): void;
  report?: (event: z.infer<typeof progress>) => void;
  mutation: boolean;
};

export class Client {
  private socket?: WebSocket;
  private connecting?: Promise<void>;
  private readonly waiting = new Map<string, Pending>();
  private config?: Config;

  constructor(
    private readonly role: "client" | "admin" = "client",
    private readonly autoStart = true,
  ) {}

  private async connect() {
    const config = (this.config ??= await configuration());
    try {
      await this.open(config);
    } catch (error) {
      if (
        !(error instanceof GatewayError) ||
        error.code !== "GATEWAY_UNAVAILABLE" ||
        !this.autoStart
      )
        throw error;
      const gateway = fileURLToPath(new URL("./gateway.js", import.meta.url));
      const child = spawn(process.execPath, [gateway], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.once("error", () => undefined);
      child.unref();
      for (const timeout of [80, 140, 240, 400, 700, 1000]) {
        await delay(timeout + Math.floor(Math.random() * 40));
        try {
          await this.open(config);
          return;
        } catch (error) {
          if (
            !(error instanceof GatewayError) ||
            error.code !== "GATEWAY_UNAVAILABLE"
          )
            throw error;
        }
      }
      throw new GatewayError(
        "GATEWAY_UNAVAILABLE",
        "The gateway did not start. Run npm run doctor and check the loopback port.",
      );
    }
  }

  private open(config: Config) {
    return new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(
        "ws://" + HOST + ":" + config.port + "/" + this.role,
        { maxPayload: MAX_PAYLOAD, handshakeTimeout: 1700 },
      );
      const nonce = randomToken();
      let verified = false;
      let connected = false;
      const timer = setTimeout(
        () =>
          fail(
            new GatewayError(
              "CONFLICT",
              "A listener on the gateway port did not prove its identity.",
            ),
          ),
        2600,
      );
      const fail = (error: GatewayError) => {
        clearTimeout(timer);
        reject(error);
        socket.terminate();
      };
      socket.on("open", () =>
        this.send(socket, { type: "hello", role: this.role, nonce }),
      );
      socket.on("error", (error: NodeJS.ErrnoException) => {
        if (!connected)
          fail(
            error.code === "ECONNREFUSED"
              ? new GatewayError(
                  "GATEWAY_UNAVAILABLE",
                  "No gateway is listening on the local endpoint.",
                )
              : new GatewayError(
                  "CONFLICT",
                  "The loopback endpoint did not accept the gateway protocol.",
                ),
          );
      });
      socket.on("close", () => {
        clearTimeout(timer);
        if (!connected)
          reject(
            new GatewayError(
              "CONFLICT",
              "The local listener closed before authentication completed.",
            ),
          );
        if (this.socket !== socket) return;
        this.socket = undefined;
        for (const [requestId, request] of this.waiting) {
          request.finish(
            request.mutation
              ? new GatewayError(
                  "OPERATION_STATE_UNKNOWN",
                  "The adapter disconnected after dispatch. Check the document and recent activity before retrying.",
                  { requestId },
                )
              : new GatewayError(
                  "GATEWAY_UNAVAILABLE",
                  "The local gateway connection closed.",
                ),
          );
        }
      });
      socket.on("message", (raw) => {
        const message = parseJson(raw.toString());
        const refusal = fatal.safeParse(message);
        if (refusal.success) {
          fail(
            new GatewayError(
              refusal.data.error.code,
              refusal.data.error.message,
            ),
          );
          return;
        }
        if (!connected) {
          const incoming = challenge.safeParse(message);
          if (incoming.success && !verified) {
            const server = incoming.data;
            const secret = config.secrets[this.role];
            if (
              !sameProof(
                server.proof,
                signedProof(secret, "gateway", this.role, nonce, server.nonce),
              )
            ) {
              fail(
                new GatewayError(
                  "CONFLICT",
                  "The local listener is not paired with this gateway data directory.",
                ),
              );
              return;
            }
            verified = true;
            this.send(socket, {
              type: "authenticate",
              proof: signedProof(
                secret,
                "peer",
                this.role,
                nonce,
                server.nonce,
              ),
            });
            return;
          }
          if (verified && ready.safeParse(message).success) {
            connected = true;
            clearTimeout(timer);
            this.socket = socket;
            resolve();
            return;
          }
          fail(
            new GatewayError(
              "CONFLICT",
              "Unexpected gateway authentication response.",
            ),
          );
          return;
        }
        const status = progress.safeParse(message);
        if (status.success) {
          this.waiting.get(status.data.id)?.report?.(status.data);
          return;
        }
        const response = result.safeParse(message);
        if (!response.success) return;
        const value = response.data;
        this.waiting
          .get(value.id)
          ?.finish(
            value.ok
              ? null
              : new GatewayError(
                  value.error.code,
                  value.error.message,
                  value.error.details,
                ),
            value.ok ? value.data : undefined,
          );
      });
    });
  }

  private send(socket: WebSocket, payload: Record<string, unknown>) {
    const data = JSON.stringify({ v: PROTOCOL, ...payload });
    if (Buffer.byteLength(data) > MAX_PAYLOAD)
      throw new GatewayError(
        "PAYLOAD_TOO_LARGE",
        "The request exceeds the local transport limit.",
      );
    socket.send(data);
  }

  async call(
    action: string,
    input: Record<string, unknown> = {},
    options: {
      mutation?: boolean;
      signal?: AbortSignal;
      report?: Pending["report"];
    } = {},
  ) {
    const { mutation = false, signal, report } = options;
    if (signal?.aborted)
      throw new GatewayError(
        "OPERATION_CANCELLED",
        "Cancelled before dispatch.",
      );
    if (!this.socket) {
      this.connecting ??= this.connect().finally(() => {
        this.connecting = undefined;
      });
      await this.connecting;
    }
    if (signal?.aborted)
      throw new GatewayError(
        "OPERATION_CANCELLED",
        "Cancelled before dispatch.",
      );
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN)
      throw new GatewayError(
        "GATEWAY_UNAVAILABLE",
        "The local gateway connection closed.",
      );
    if (this.waiting.size >= 16)
      throw new GatewayError("BUSY", "Too many pending calls.");
    const id = randomUUID();
    return new Promise<unknown>((resolve, reject) => {
      const finish = (error: unknown, data?: unknown) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        this.waiting.delete(id);
        if (error) reject(error);
        else resolve(data);
      };
      const abort = () => {
        if (socket.readyState === WebSocket.OPEN)
          this.send(socket, { type: "cancel", id });
      };
      const timer = setTimeout(
        () => {
          abort();
          finish(
            new GatewayError(
              mutation ? "OPERATION_STATE_UNKNOWN" : "OPERATION_TIMEOUT",
              mutation
                ? "The adapter timed out after sending a write. Inspect recent activity and the document."
                : "The adapter timed out waiting for the gateway.",
              { requestId: id },
            ),
          );
        },
        (this.config?.timeout ?? 45_000) * 2 + 3000,
      );
      signal?.addEventListener("abort", abort, { once: true });
      this.waiting.set(id, { finish, mutation, report });
      try {
        this.send(socket, { type: "call", id, action, input });
      } catch (error) {
        finish(error);
      }
    });
  }

  close() {
    this.socket?.terminate();
  }
}
