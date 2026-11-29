type SignalMessage = {
  type: string;
  topic?: string;
  topics?: unknown;
  data?: unknown;
  clients?: number;
};

type SessionState = {
  topics: Set<string>;
};

type SerializedSessionState = {
  topics: string[];
};

type Env = {
  SIGNAL_BROKER: DurableObjectNamespace;
};

function isTopicList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function tryParseMessage(rawMessage: string | ArrayBuffer | ArrayBufferView): SignalMessage | null {
  const text =
    typeof rawMessage === "string"
      ? rawMessage
      : rawMessage instanceof ArrayBuffer
        ? new TextDecoder().decode(rawMessage)
        : new TextDecoder().decode(
            new Uint8Array(rawMessage.buffer, rawMessage.byteOffset, rawMessage.byteLength),
          );

  try {
    const parsed = JSON.parse(text) as SignalMessage;
    if (!parsed || typeof parsed.type !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function toAttachment(state: SessionState): SerializedSessionState {
  return { topics: Array.from(state.topics) };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.headers.get("Upgrade") === "websocket") {
      const brokerId = env.SIGNAL_BROKER.idFromName("global");
      const broker = env.SIGNAL_BROKER.get(brokerId);
      return broker.fetch("https://signal.internal/websocket", request);
    }

    return new Response("Subscript Write signaling worker is running", {
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  },
};

export class SignalBroker implements DurableObject {
  private sessions = new Map<WebSocket, SessionState>();
  private topics = new Map<string, Set<WebSocket>>();
  private state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.state = state;

    for (const ws of state.getWebSockets()) {
      const serialized = ws.deserializeAttachment() as SerializedSessionState | null;
      const state: SessionState = { topics: new Set(serialized?.topics ?? []) };
      this.sessions.set(ws, state);
      for (const topic of state.topics) {
        this.subscribeSocket(ws, topic);
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected websocket upgrade", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server);
    this.sessions.set(server, { topics: new Set() });
    server.serializeAttachment({ topics: [] } satisfies SerializedSessionState);
    return new Response(null, { status: 101, webSocket: client });
  }

  private readonly messageHandlers: Record<
    string,
    (ws: WebSocket, message: SignalMessage) => void
  > = {
    subscribe: (ws, message) => this.updateTopics(ws, message.topics, "subscribe"),
    unsubscribe: (ws, message) => this.updateTopics(ws, message.topics, "unsubscribe"),
    publish: (_ws, message) => this.publish(message),
    ping: (ws) => ws.send(JSON.stringify({ type: "pong" })),
  };

  webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer | ArrayBufferView) {
    const message = tryParseMessage(rawMessage);
    if (!message) {
      ws.close(1003, "Invalid signaling payload");
      this.disconnect(ws);
      return;
    }

    if (Object.hasOwn(this.messageHandlers, message.type)) {
      this.messageHandlers[message.type](ws, message);
    }
  }

  webSocketClose(ws: WebSocket) {
    this.disconnect(ws);
  }

  webSocketError(ws: WebSocket) {
    this.disconnect(ws);
  }

  private updateTopics(ws: WebSocket, topics: unknown, action: "subscribe" | "unsubscribe") {
    if (!isTopicList(topics)) {
      return;
    }

    const session = this.ensureSession(ws);
    for (const topic of topics) {
      if (action === "subscribe") {
        session.topics.add(topic);
        this.subscribeSocket(ws, topic);
      } else {
        session.topics.delete(topic);
        this.unsubscribeSocket(ws, topic);
      }
    }
    ws.serializeAttachment(toAttachment(session));
  }

  private publish(message: SignalMessage) {
    if (typeof message.topic !== "string") {
      return;
    }

    const receivers = this.topics.get(message.topic);
    if (!receivers || receivers.size === 0) {
      return;
    }

    const outbound = JSON.stringify({
      ...message,
      clients: receivers.size,
    });
    for (const receiver of receivers) {
      receiver.send(outbound);
    }
  }

  private ensureSession(ws: WebSocket): SessionState {
    const existing = this.sessions.get(ws);
    if (existing) {
      return existing;
    }

    const state = { topics: new Set<string>() };
    this.sessions.set(ws, state);
    return state;
  }

  private subscribeSocket(ws: WebSocket, topic: string) {
    let sockets = this.topics.get(topic);
    if (!sockets) {
      sockets = new Set();
      this.topics.set(topic, sockets);
    }
    sockets.add(ws);
  }

  private unsubscribeSocket(ws: WebSocket, topic: string) {
    const sockets = this.topics.get(topic);
    if (!sockets) {
      return;
    }

    sockets.delete(ws);
    if (sockets.size === 0) {
      this.topics.delete(topic);
    }
  }

  private disconnect(ws: WebSocket) {
    const session = this.sessions.get(ws);
    if (!session) {
      return;
    }

    for (const topic of session.topics) {
      this.unsubscribeSocket(ws, topic);
    }
    this.sessions.delete(ws);
  }
}
