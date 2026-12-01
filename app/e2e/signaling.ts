import type { BrowserContext, WebSocketRoute } from "@playwright/test";

type SignalMessage = { type?: string; topics?: unknown; topic?: unknown };

/**
 * An in-process stand-in for the `y-webrtc` signaling service (`signaling/src/index.ts`).
 * `attach` routes a browser context's signaling WebSockets here instead of the public relays,
 * so sharing tests need no network, and every frame either side sends is recorded.
 */
export class SignalingBroker {
  /** Every text frame received from or sent to a browser, in order. */
  readonly frames: string[] = [];
  /** Subscribers by relay URL, then topic: each configured relay is a separate server. */
  private readonly relays = new Map<string, Map<string, Set<WebSocketRoute>>>();

  async attach(context: BrowserContext) {
    // Leave the dev server's own sockets (Vite HMR) alone.
    await context.routeWebSocket(/^wss?:\/\/(?!127\.0\.0\.1|localhost)/, (ws) => this.accept(ws));
  }

  private accept(ws: WebSocketRoute) {
    const relay = ws.url();
    if (!this.relays.has(relay)) this.relays.set(relay, new Map());
    const topics = this.relays.get(relay) as Map<string, Set<WebSocketRoute>>;
    const subscribed = new Set<string>();
    ws.onMessage((raw) => {
      const text = typeof raw === "string" ? raw : raw.toString("utf8");
      this.frames.push(text);
      let message: SignalMessage;
      try {
        message = JSON.parse(text);
      } catch {
        return;
      }
      this.handle(ws, topics, subscribed, message);
    });
    ws.onClose(() => {
      for (const topic of subscribed) topics.get(topic)?.delete(ws);
    });
  }

  private handle(
    ws: WebSocketRoute,
    registry: Map<string, Set<WebSocketRoute>>,
    subscribed: Set<string>,
    message: SignalMessage,
  ) {
    const topics = Array.isArray(message.topics) ? message.topics.map(String) : [];
    switch (message.type) {
      case "subscribe":
        for (const topic of topics) {
          subscribed.add(topic);
          if (!registry.has(topic)) registry.set(topic, new Set());
          registry.get(topic)?.add(ws);
        }
        break;
      case "unsubscribe":
        for (const topic of topics) {
          subscribed.delete(topic);
          registry.get(topic)?.delete(ws);
        }
        break;
      case "publish": {
        const receivers = registry.get(String(message.topic)) ?? new Set();
        const outbound = JSON.stringify({ ...message, clients: receivers.size });
        for (const receiver of receivers) this.send(receiver, outbound);
        break;
      }
      case "ping":
        this.send(ws, JSON.stringify({ type: "pong" }));
        break;
    }
  }

  private send(ws: WebSocketRoute, text: string) {
    this.frames.push(text);
    ws.send(text);
  }
}
