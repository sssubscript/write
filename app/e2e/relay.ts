import { createConnection, createServer, type Server, type Socket } from "node:net";
import { dirname, join as joinPath } from "node:path";
import { fileURLToPath } from "node:url";
import { type BrowserContext, test as base, type Page } from "@playwright/test";
import { type Unstable_DevWorker, unstable_dev } from "wrangler";
import { relayPort, relayURL } from "./servers";

const signaling = joinPath(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), "signaling");

/**
 * The real signaling worker (`signaling/src/index.ts`) running locally in workerd, reachable on
 * `relayPort`, the only relay the relay dev server's build knows. Specs start and stop it to
 * simulate a relay that restarts, comes up late, or is unreachable.
 *
 * The worker itself listens on a free port behind a plain TCP forwarder on `relayPort`. Wrangler
 * accepts connections before the worker is ready and a WebSocket handshake caught in that window
 * can hang forever, so the forwarder only listens once the worker answers, the way a deployed
 * relay is either reachable or refuses connections.
 */
export class Relay {
  readonly url = relayURL;
  private worker: Unstable_DevWorker | null = null;
  private forwarder: Server | null = null;
  private readonly sockets = new Set<Socket>();

  async start() {
    if (this.worker) return;
    const worker = await unstable_dev(joinPath(signaling, "src/index.ts"), {
      config: joinPath(signaling, "wrangler.toml"),
      ip: "127.0.0.1",
      port: 0,
      inspect: false,
      logLevel: "warn",
      experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
    });
    this.worker = worker;
    await (await worker.fetch("/")).text();
    const forwarder = createServer((client) => {
      const upstream = createConnection({ host: "127.0.0.1", port: worker.port });
      for (const socket of [client, upstream]) {
        this.sockets.add(socket);
        socket.on("close", () => this.sockets.delete(socket));
        socket.on("error", () => {
          client.destroy();
          upstream.destroy();
        });
      }
      client.pipe(upstream).pipe(client);
    });
    this.forwarder = forwarder;
    await new Promise<void>((resolve, reject) => {
      forwarder.once("error", reject);
      forwarder.listen(relayPort, "127.0.0.1", resolve);
    });
  }

  /** Drops every connection and stops listening, as a relay going down would. */
  async stop() {
    const { worker, forwarder } = this;
    this.worker = null;
    this.forwarder = null;
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    if (forwarder) await new Promise<void>((resolve) => forwarder.close(() => resolve()));
    await worker?.stop();
  }
}

export type Writer = { context: BrowserContext; page: Page };

/**
 * Writers in separate browser contexts whose signaling goes to the real worker, not the
 * in-process `SignalingBroker`. The relay starts stopped and is always stopped after the test.
 */
export const test = base.extend<{ relay: Relay; alice: Writer; bob: Writer; carol: Writer }>({
  relay: async ({}, use) => {
    const relay = new Relay();
    try {
      await use(relay);
    } finally {
      await relay.stop();
    }
  },
  alice: async ({ browser, baseURL }, use) => {
    const context = await browser.newContext({ baseURL });
    await use({ context, page: await context.newPage() });
    await context.close();
  },
  bob: async ({ browser, baseURL }, use) => {
    const context = await browser.newContext({ baseURL });
    await use({ context, page: await context.newPage() });
    await context.close();
  },
  carol: async ({ browser, baseURL }, use) => {
    const context = await browser.newContext({ baseURL });
    await use({ context, page: await context.newPage() });
    await context.close();
  },
});

// Without this, Chromium hides host candidates behind mDNS names that two contexts on one
// machine can't resolve: signaling succeeds but no WebRTC data ever arrives.
test.use({ launchOptions: { args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] } });
