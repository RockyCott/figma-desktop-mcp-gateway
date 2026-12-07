import { MAX_PAYLOAD, token } from "../../../packages/protocol/src/wire.js";
import { z } from "zod";

export interface PanelSocket {
  readyState: number;
  bufferedAmount: number;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  send(frame: string): void;
  close(): void;
}

export class FetchSocket implements PanelSocket {
  readyState: number = WebSocket.CONNECTING;
  bufferedAmount = 0;
  onopen: PanelSocket["onopen"] = null;
  onclose: PanelSocket["onclose"] = null;
  onerror: PanelSocket["onerror"] = null;
  onmessage: PanelSocket["onmessage"] = null;
  private channel?: string;
  private readonly abort = new AbortController();
  private writes = Promise.resolve();

  constructor(private readonly url: string) {
    void this.start().catch(() => this.fail());
  }

  private request(body: Record<string, unknown>, closing = false) {
    return fetch(this.url, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify(body),
      credentials: "omit",
      cache: "no-store",
      mode: "cors",
      signal: closing ? undefined : this.abort.signal,
      keepalive: closing,
    });
  }

  async start() {
    const open = await this.request({ action: "open" });
    if (!open.ok) throw new Error("Local HTTP session failed.");
    this.channel = z
      .strictObject({ channel: token })
      .parse(await open.json()).channel;
    if (this.abort.signal.aborted) {
      await this.request({ action: "close", channel: this.channel }, true);
      return;
    }
    this.readyState = WebSocket.OPEN;
    this.onopen?.();
    while (this.readyState === WebSocket.OPEN) {
      const frame = await this.request({
        action: "receive",
        channel: this.channel,
      });
      if (!frame.ok) throw new Error("The local HTTP session closed.");
      if (frame.status === 204) continue;
      const data = await frame.text();
      if (data.length > MAX_PAYLOAD)
        throw new Error("Local HTTP frame exceeded the limit.");
      this.onmessage?.({ data });
    }
  }

  send(frame: string) {
    if (this.readyState !== WebSocket.OPEN)
      throw new Error("Local HTTP session is not open.");
    this.bufferedAmount += frame.length;
    this.writes = this.writes
      .then(async () => {
        const response = await this.request({
          action: "send",
          channel: this.channel,
          frame,
        });
        if (!response.ok) throw new Error("Local HTTP frame was rejected.");
      })
      .catch(() => this.fail())
      .finally(() => {
        this.bufferedAmount -= frame.length;
      });
  }

  private fail() {
    if (this.readyState === WebSocket.CLOSED) return;
    this.onerror?.();
    this.close();
  }

  close() {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    this.abort.abort();
    if (this.channel)
      void this.request({ action: "close", channel: this.channel }, true).catch(
        () => undefined,
      );
    this.onclose?.();
  }
}

export function webSocket(url: string): PanelSocket {
  const ws = new WebSocket(url);
  const socket: PanelSocket = {
    get readyState() {
      return ws.readyState;
    },
    get bufferedAmount() {
      return ws.bufferedAmount;
    },
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
    send: (frame) => ws.send(frame),
    close: () => ws.close(),
  };
  ws.onopen = () => socket.onopen?.();
  ws.onclose = () => socket.onclose?.();
  ws.onerror = () => socket.onerror?.();
  ws.onmessage = (event) => socket.onmessage?.(event);
  return socket;
}
