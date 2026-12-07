import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { setTimeout, clearTimeout } from "node:timers";
import { WebSocket, type RawData } from "ws";
import { z } from "zod";
import {
  HOST,
  MAX_PAYLOAD,
  parseJson,
  token,
} from "../../../packages/protocol/src/wire.js";
import { randomToken } from "./config.js";

export interface GatewaySocket {
  readyState: number;
  bufferedAmount: number;
  send(frame: string): void;
  close(code?: number, reason?: string): void;
  terminate(): void;
  ping(): void;
  on(
    event: "message",
    listener: (data: RawData, binary: boolean) => void,
  ): void;
  on(event: "close" | "error" | "pong", listener: () => void): void;
}

export function pluginOrigin(value: string | undefined): value is string {
  return (
    value === "null" ||
    value === "https://www.figma.com" ||
    value === "https://figma.com"
  );
}

const request = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("open") }),
  z.strictObject({ action: z.literal("receive"), channel: token }),
  z.strictObject({
    action: z.literal("send"),
    channel: token,
    frame: z.string().max(MAX_PAYLOAD),
  }),
  z.strictObject({ action: z.literal("close"), channel: token }),
]);

class HttpChannel extends EventEmitter implements GatewaySocket {
  readyState = WebSocket.OPEN as number;
  bufferedAmount = 0;
  private readonly queue: string[] = [];
  private poll?: { response: ServerResponse; timer: NodeJS.Timeout };
  private closing?: NodeJS.Timeout;

  constructor(readonly origin: string) {
    super();
  }

  send(frame: string) {
    const size = Buffer.byteLength(frame);
    if (
      this.readyState !== WebSocket.OPEN ||
      this.bufferedAmount + size > MAX_PAYLOAD
    ) {
      this.terminate();
      return;
    }
    this.bufferedAmount += size;
    this.queue.push(frame);
    this.flush();
  }

  receive(response: ServerResponse) {
    if (this.poll) {
      response.writeHead(409).end();
      return;
    }
    this.poll = { response, timer: setTimeout(() => this.flush(true), 18_000) };
    response.on("close", () => {
      if (this.poll?.response !== response) return;
      clearTimeout(this.poll.timer);
      this.poll = undefined;
    });
    this.flush();
  }

  ping() {
    this.flush(true);
  }

  private flush(waited = false) {
    if (!this.poll || (!this.queue.length && !waited)) return;
    const { response, timer } = this.poll;
    this.poll = undefined;
    clearTimeout(timer);
    const frame = this.queue.shift();
    if (frame) this.bufferedAmount -= Buffer.byteLength(frame);
    response.writeHead(frame ? 200 : 204).end(frame);
    if (this.closing && this.queue.length === 0) this.terminate();
  }

  close() {
    if (this.queue.length === 0) this.terminate();
    else this.closing ??= setTimeout(() => this.terminate(), 1_800);
  }

  terminate() {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    clearTimeout(this.closing);
    this.queue.length = 0;
    this.bufferedAmount = 0;
    this.flush(true);
    this.emit("close");
  }
}

export class PluginHttp {
  private readonly channels = new Map<string, HttpChannel>();
  constructor(
    private readonly port: number,
    private readonly accept: (channel: GatewaySocket) => void,
  ) {}

  async handle(req: IncomingMessage, res: ServerResponse) {
    const origin = req.headers.origin;
    if (req.url !== "/plugin-channel") {
      res.writeHead(404).end();
      return;
    }
    if (
      !pluginOrigin(origin) ||
      ![HOST + ":" + this.port, "localhost:" + this.port].includes(
        req.headers.host ?? "",
      )
    ) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (
      req.method === "OPTIONS" &&
      req.headers["access-control-request-method"] === "POST"
    ) {
      res.setHeader("Access-Control-Allow-Methods", "POST");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      if (req.headers["access-control-request-private-network"] === "true")
        res.setHeader("Access-Control-Allow-Private-Network", "true");
      res.writeHead(204).end();
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    if (!req.headers["content-type"]?.startsWith("text/plain")) {
      res.writeHead(415).end();
      return;
    }
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > MAX_PAYLOAD * 2 + 1024) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    const decoded = request.safeParse(
      parseJson(Buffer.concat(chunks).toString("utf8")),
    );
    if (!decoded.success) {
      res.writeHead(400).end();
      return;
    }
    const action = decoded.data;
    if (action.action === "open") {
      if (this.channels.size >= 16) {
        res.writeHead(429).end();
        return;
      }
      const id = randomToken();
      const socket = new HttpChannel(origin);
      this.channels.set(id, socket);
      socket.once("close", () => this.channels.delete(id));
      this.accept(socket);
      res.writeHead(201).end(JSON.stringify({ channel: id }));
      return;
    }
    const channel = this.channels.get(action.channel);
    if (!channel || channel.origin !== origin) {
      res.writeHead(404).end();
      return;
    }
    channel.emit("pong");
    if (action.action === "receive") {
      channel.receive(res);
      return;
    }
    if (action.action === "send") {
      if (Buffer.byteLength(action.frame) > MAX_PAYLOAD) {
        res.writeHead(413).end();
        return;
      }
      channel.emit("message", Buffer.from(action.frame), false);
    } else channel.terminate();
    res.writeHead(204).end();
  }

  close() {
    for (const channel of this.channels.values()) channel.terminate();
  }
}
