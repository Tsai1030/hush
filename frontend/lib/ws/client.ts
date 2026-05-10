import type { WsInbound, WsOutbound } from "./protocol";
import { validateInbound } from "./validate";

type Listener = (msg: WsInbound) => void;

function wsBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_WS_URL) return process.env.NEXT_PUBLIC_WS_URL;
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss" : "ws";
    return `${proto}://${window.location.hostname}:8000/ws`;
  }
  return "ws://localhost:8000/ws";
}

const PING_INTERVAL_MS = 25_000;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 15_000;

export class ChatWebSocket {
  private socket: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private outboundQueue: WsOutbound[] = [];
  private reconnectAttempts = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionallyClosed = false;

  constructor(private getToken: () => string | null) {}

  connect(): void {
    this.intentionallyClosed = false;
    this.dial();
  }

  close(): void {
    this.intentionallyClosed = true;
    this.clearTimers();
    this.socket?.close();
    this.socket = null;
  }

  send(msg: WsOutbound): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(msg));
    } else {
      this.outboundQueue.push(msg);
    }
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  isOpen(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  private dial(): void {
    const token = this.getToken();
    if (!token) {
      this.scheduleReconnect();
      return;
    }

    const url = `${wsBaseUrl()}?token=${encodeURIComponent(token)}`;
    const socket = new WebSocket(url);
    this.socket = socket;

    socket.onopen = () => {
      this.reconnectAttempts = 0;
      this.flushQueue();
      this.startPing();
    };

    socket.onmessage = (event) => {
      try {
        const data = validateInbound(JSON.parse(event.data));
        for (const listener of this.listeners) listener(data);
      } catch (err) {
        console.warn("Discarding invalid WS frame", err);
      }
    };

    socket.onclose = () => {
      this.clearTimers();
      this.socket = null;
      if (!this.intentionallyClosed) this.scheduleReconnect();
    };

    socket.onerror = () => {
      // onclose will fire next; we only need to react there
    };
  }

  private flushQueue(): void {
    while (this.outboundQueue.length > 0 && this.socket?.readyState === WebSocket.OPEN) {
      const msg = this.outboundQueue.shift()!;
      this.socket.send(JSON.stringify(msg));
    }
  }

  private startPing(): void {
    this.pingTimer = setInterval(() => {
      this.send({ type: "ping" });
    }, PING_INTERVAL_MS);
  }

  private scheduleReconnect(): void {
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** this.reconnectAttempts, RECONNECT_MAX_MS);
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => this.dial(), delay);
  }

  private clearTimers(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
