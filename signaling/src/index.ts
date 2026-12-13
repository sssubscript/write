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

// Workers rejects a WebSocket attachment over 16,384 bytes. V8 stores a string
// with up to two bytes per character, so these caps keep the serialized topic
// list well under that limit (48 * 128 * 2 = 12,288 bytes plus framing).
// Write subscribes with one ~50-character topic per open shared script.
export const MAX_TOPICS_PER_SOCKET = 48;
export const MAX_TOPIC_LENGTH = 128;
// y-webrtc signaling messages carry encrypted SDP offers and ICE candidates,
// which stay well under this size.
export const MAX_MESSAGE_BYTES = 64 * 1024;

const POLICY_VIOLATION = 1008;
const MESSAGE_TOO_BIG = 1009;

type Env = {
  SIGNAL_BROKER: DurableObjectNamespace;
};

function isTopicList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function messageByteLength(rawMessage: string | ArrayBuffer | ArrayBufferView): number {
  if (typeof rawMessage !== "string") {
    return rawMessage.byteLength;
  }
  // Skip encoding when even three bytes per UTF-16 unit stays under the cap.
  if (rawMessage.length * 3 <= MAX_MESSAGE_BYTES) {
    return rawMessage.length;
  }
  return new TextEncoder().encode(rawMessage).byteLength;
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
    if (messageByteLength(rawMessage) > MAX_MESSAGE_BYTES) {
      this.reject(ws, MESSAGE_TOO_BIG, "Signaling message too large");
      return;
    }

    const message = tryParseMessage(rawMessage);
    if (!message) {
      this.reject(ws, 1003, "Invalid signaling payload");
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

    if (topics.some((topic) => topic.length > MAX_TOPIC_LENGTH)) {
      this.reject(ws, POLICY_VIOLATION, "Signaling topic too long");
      return;
    }

    // Build the next topic set and persist it before touching in-memory
    // state, so a rejected update never leaves the two out of sync.
    const session = this.ensureSession(ws);
    const next = new Set(session.topics);
    for (const topic of topics) {
      if (action === "subscribe") {
        next.add(topic);
      } else {
        next.delete(topic);
      }
    }
    if (next.size > MAX_TOPICS_PER_SOCKET) {
      this.reject(ws, POLICY_VIOLATION, "Too many signaling topics");
      return;
    }
    try {
      ws.serializeAttachment(toAttachment({ topics: next }));
    } catch {
      this.reject(ws, POLICY_VIOLATION, "Signaling topics too large");
      return;
    }

    for (const topic of session.topics) {
      if (!next.has(topic)) {
        this.unsubscribeSocket(ws, topic);
      }
    }
    for (const topic of next) {
      this.subscribeSocket(ws, topic);
    }
    session.topics = next;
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

  private reject(ws: WebSocket, code: number, reason: string) {
    ws.close(code, reason);
    this.disconnect(ws);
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
