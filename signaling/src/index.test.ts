import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { SignalBroker } from "./index";

class FakeSocket {
  sent: unknown[] = [];
  closed: { code?: number; reason?: string } | null = null;
  attachment: unknown = null;

  send(message: string) {
    this.sent.push(JSON.parse(message));
  }

  close(code?: number, reason?: string) {
    this.closed = { code, reason };
  }

  serializeAttachment(value: unknown) {
    this.attachment = structuredClone(value);
  }

  deserializeAttachment() {
    return this.attachment;
  }
}

function asSocket(socket: FakeSocket): WebSocket {
  return socket as unknown as WebSocket;
}

function fakeState(sockets: FakeSocket[] = []) {
  const accepted: FakeSocket[] = [];
  const state = {
    getWebSockets: () => sockets.map(asSocket),
    acceptWebSocket: (ws: FakeSocket) => accepted.push(ws),
  };
  return { state: state as unknown as DurableObjectState, accepted };
}

function makeBroker(sockets: FakeSocket[] = []) {
  return new SignalBroker(fakeState(sockets).state);
}

function send(broker: SignalBroker, socket: FakeSocket, message: unknown) {
  broker.webSocketMessage(asSocket(socket), JSON.stringify(message));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("worker fetch", () => {
  it("answers plain HTTP requests with a health message", async () => {
    const namespace = { idFromName: vi.fn(), get: vi.fn() };
    const response = await worker.fetch(new Request("https://signal.example/"), {
      SIGNAL_BROKER: namespace as unknown as DurableObjectNamespace,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await response.text()).toBe("Subscript Write signaling worker is running");
    expect(namespace.get).not.toHaveBeenCalled();
  });

  it("forwards websocket upgrades to the global broker", async () => {
    const upgraded = new Response("upgraded");
    const stub = { fetch: vi.fn().mockResolvedValue(upgraded) };
    const namespace = {
      idFromName: vi.fn().mockReturnValue("global-id"),
      get: vi.fn().mockReturnValue(stub),
    };
    const request = new Request("https://signal.example/", {
      headers: { Upgrade: "websocket" },
    });

    const response = await worker.fetch(request, {
      SIGNAL_BROKER: namespace as unknown as DurableObjectNamespace,
    });

    expect(response).toBe(upgraded);
    expect(namespace.idFromName).toHaveBeenCalledWith("global");
    expect(namespace.get).toHaveBeenCalledWith("global-id");
    expect(stub.fetch).toHaveBeenCalledWith("https://signal.internal/websocket", request);
  });
});

describe("SignalBroker.fetch", () => {
  it("rejects requests that are not websocket upgrades", async () => {
    const response = await makeBroker().fetch(new Request("https://signal.internal/websocket"));

    expect(response.status).toBe(426);
    expect(await response.text()).toBe("Expected websocket upgrade");
  });

  it("accepts the server socket and returns the client socket", async () => {
    const client = new FakeSocket();
    const server = new FakeSocket();
    vi.stubGlobal(
      "WebSocketPair",
      class {
        0 = client;
        1 = server;
      },
    );
    // Node's Response refuses status 101, so record the init the broker passes.
    const FakeResponse = vi.fn(function (
      this: Record<string, unknown>,
      body: unknown,
      init: { status: number; webSocket: unknown },
    ) {
      this.body = body;
      this.status = init.status;
      this.webSocket = init.webSocket;
    });
    const { state, accepted } = fakeState();
    const broker = new SignalBroker(state);
    const request = new Request("https://signal.internal/websocket", {
      headers: { Upgrade: "websocket" },
    });
    vi.stubGlobal("Response", FakeResponse);

    const response = (await broker.fetch(request)) as unknown as Record<string, unknown>;

    expect(accepted).toEqual([server]);
    expect(server.attachment).toEqual({ topics: [] });
    expect(response.status).toBe(101);
    expect(response.webSocket).toBe(client);

    // The accepted socket starts with a session, so it can subscribe and receive.
    vi.unstubAllGlobals();
    send(broker, server, { type: "subscribe", topics: ["room"] });
    send(broker, server, { type: "publish", topic: "room", data: 1 });
    expect(server.sent).toEqual([{ type: "publish", topic: "room", data: 1, clients: 1 }]);
  });
});

describe("message parsing", () => {
  it("accepts ArrayBuffer payloads", () => {
    const broker = makeBroker();
    const ws = new FakeSocket();
    const bytes = new TextEncoder().encode(JSON.stringify({ type: "ping" }));

    broker.webSocketMessage(asSocket(ws), bytes.buffer.slice(0) as ArrayBuffer);

    expect(ws.sent).toEqual([{ type: "pong" }]);
    expect(ws.closed).toBeNull();
  });

  it("decodes only the viewed bytes of a typed array", () => {
    const broker = makeBroker();
    const ws = new FakeSocket();
    const json = new TextEncoder().encode(JSON.stringify({ type: "ping" }));
    const backing = new Uint8Array(json.length + 8);
    backing.fill(0x7b);
    backing.set(json, 4);

    broker.webSocketMessage(asSocket(ws), new Uint8Array(backing.buffer, 4, json.length));

    expect(ws.sent).toEqual([{ type: "pong" }]);
  });

  it.each([
    ["invalid JSON", "{not json"],
    ["a missing type", JSON.stringify({ topic: "room" })],
    ["a non-string type", JSON.stringify({ type: 5 })],
    ["null", "null"],
  ])("closes the socket and drops its subscriptions for %s", (_label, payload) => {
    const broker = makeBroker();
    const bad = new FakeSocket();
    const other = new FakeSocket();
    send(broker, bad, { type: "subscribe", topics: ["room"] });
    send(broker, other, { type: "subscribe", topics: ["room"] });

    broker.webSocketMessage(asSocket(bad), payload);

    expect(bad.closed).toEqual({ code: 1003, reason: "Invalid signaling payload" });
    send(broker, other, { type: "publish", topic: "room" });
    expect(bad.sent).toEqual([]);
    expect(other.sent).toEqual([{ type: "publish", topic: "room", clients: 1 }]);
  });

  it("ignores unknown message types", () => {
    const broker = makeBroker();
    const ws = new FakeSocket();

    send(broker, ws, { type: "mystery" });

    expect(ws.sent).toEqual([]);
    expect(ws.closed).toBeNull();
  });
});

describe("subscriptions", () => {
  it("subscribes to topics and persists them in the attachment", () => {
    const broker = makeBroker();
    const ws = new FakeSocket();

    send(broker, ws, { type: "subscribe", topics: ["a", "b"] });
    send(broker, ws, { type: "subscribe", topics: ["b", "c"] });

    expect(ws.attachment).toEqual({ topics: ["a", "b", "c"] });
  });

  it("ignores subscribe and unsubscribe without a string topic list", () => {
    const broker = makeBroker();
    const ws = new FakeSocket();
    send(broker, ws, { type: "subscribe", topics: ["a"] });

    send(broker, ws, { type: "subscribe", topics: "b" });
    send(broker, ws, { type: "subscribe", topics: ["c", 1] });
    send(broker, ws, { type: "unsubscribe" });
    send(broker, ws, { type: "unsubscribe", topics: [null] });

    expect(ws.attachment).toEqual({ topics: ["a"] });
    expect(ws.closed).toBeNull();
  });

  it("unsubscribes from topics and stops delivery", () => {
    const broker = makeBroker();
    const ws = new FakeSocket();
    const other = new FakeSocket();
    send(broker, ws, { type: "subscribe", topics: ["a", "b"] });
    send(broker, other, { type: "subscribe", topics: ["a"] });

    send(broker, ws, { type: "unsubscribe", topics: ["a", "never-subscribed"] });
    send(broker, other, { type: "publish", topic: "a" });
    send(broker, other, { type: "publish", topic: "b" });

    expect(ws.attachment).toEqual({ topics: ["b"] });
    expect(ws.sent).toEqual([{ type: "publish", topic: "b", clients: 1 }]);
    expect(other.sent).toEqual([{ type: "publish", topic: "a", clients: 1 }]);
  });

  it("removes an empty topic so later publishes reach nobody", () => {
    const broker = makeBroker();
    const ws = new FakeSocket();
    send(broker, ws, { type: "subscribe", topics: ["a"] });
    send(broker, ws, { type: "unsubscribe", topics: ["a"] });

    send(broker, ws, { type: "publish", topic: "a" });

    expect(ws.attachment).toEqual({ topics: [] });
    expect(ws.sent).toEqual([]);
  });
});

describe("publish", () => {
  it("fans out to every subscriber of the topic with the client count", () => {
    const broker = makeBroker();
    const alice = new FakeSocket();
    const bob = new FakeSocket();
    const carol = new FakeSocket();
    send(broker, alice, { type: "subscribe", topics: ["room"] });
    send(broker, bob, { type: "subscribe", topics: ["room"] });
    send(broker, carol, { type: "subscribe", topics: ["elsewhere"] });

    send(broker, alice, { type: "publish", topic: "room", data: { hello: "world" } });

    const expected = { type: "publish", topic: "room", data: { hello: "world" }, clients: 2 };
    expect(alice.sent).toEqual([expected]);
    expect(bob.sent).toEqual([expected]);
    expect(carol.sent).toEqual([]);
  });

  it("delivers to subscribers even when the publisher is not subscribed", () => {
    const broker = makeBroker();
    const listener = new FakeSocket();
    const publisher = new FakeSocket();
    send(broker, listener, { type: "subscribe", topics: ["room"] });

    send(broker, publisher, { type: "publish", topic: "room", clients: 99 });

    expect(listener.sent).toEqual([{ type: "publish", topic: "room", clients: 1 }]);
    expect(publisher.sent).toEqual([]);
  });

  it("ignores publishes without a topic or without subscribers", () => {
    const broker = makeBroker();
    const ws = new FakeSocket();
    send(broker, ws, { type: "subscribe", topics: ["room"] });

    send(broker, ws, { type: "publish" });
    send(broker, ws, { type: "publish", topic: 7 });
    send(broker, ws, { type: "publish", topic: "empty" });

    expect(ws.sent).toEqual([]);
  });
});

describe("ping", () => {
  it("replies with pong to the sender only", () => {
    const broker = makeBroker();
    const ws = new FakeSocket();
    const other = new FakeSocket();
    send(broker, other, { type: "subscribe", topics: ["room"] });

    send(broker, ws, { type: "ping" });

    expect(ws.sent).toEqual([{ type: "pong" }]);
    expect(other.sent).toEqual([]);
  });
});

describe("disconnect", () => {
  it.each(["webSocketClose", "webSocketError"] as const)(
    "%s drops the socket's subscriptions",
    (handler) => {
      const broker = makeBroker();
      const gone = new FakeSocket();
      const stays = new FakeSocket();
      send(broker, gone, { type: "subscribe", topics: ["room", "solo"] });
      send(broker, stays, { type: "subscribe", topics: ["room"] });

      broker[handler](asSocket(gone));
      send(broker, stays, { type: "publish", topic: "room" });
      send(broker, stays, { type: "publish", topic: "solo" });

      expect(gone.sent).toEqual([]);
      expect(stays.sent).toEqual([{ type: "publish", topic: "room", clients: 1 }]);
    },
  );

  it("ignores sockets it has no session for", () => {
    const broker = makeBroker();
    const stranger = new FakeSocket();

    expect(() => broker.webSocketClose(asSocket(stranger))).not.toThrow();
    expect(() => broker.webSocketError(asSocket(stranger))).not.toThrow();
  });
});

describe("hibernation restore", () => {
  it("rebuilds sessions and topics from serialized attachments", () => {
    const alice = new FakeSocket();
    alice.attachment = { topics: ["room", "side"] };
    const bob = new FakeSocket();
    bob.attachment = { topics: ["room"] };
    const fresh = new FakeSocket();
    fresh.attachment = null;

    const broker = makeBroker([alice, bob, fresh]);
    send(broker, fresh, { type: "publish", topic: "room", data: "hi" });
    send(broker, fresh, { type: "publish", topic: "side" });

    expect(alice.sent).toEqual([
      { type: "publish", topic: "room", data: "hi", clients: 2 },
      { type: "publish", topic: "side", clients: 1 },
    ]);
    expect(bob.sent).toEqual([{ type: "publish", topic: "room", data: "hi", clients: 2 }]);
    expect(fresh.sent).toEqual([]);
  });

  it("keeps restored topics when the socket later changes its subscriptions", () => {
    const ws = new FakeSocket();
    ws.attachment = { topics: ["room"] };
    const broker = makeBroker([ws]);

    send(broker, ws, { type: "subscribe", topics: ["side"] });
    expect(ws.attachment).toEqual({ topics: ["room", "side"] });

    broker.webSocketClose(asSocket(ws));
    const listener = new FakeSocket();
    send(broker, listener, { type: "publish", topic: "room" });
    expect(ws.sent).toEqual([]);
  });
});
