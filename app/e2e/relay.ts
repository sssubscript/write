import { dirname, join as joinPath } from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, type BrowserContext, type Page } from "@playwright/test";
import { type Unstable_DevWorker, unstable_dev } from "wrangler";
import { relayPort, relayURL } from "./servers";

const signaling = joinPath(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), "signaling");

/**
 * The real signaling worker (`signaling/src/index.ts`) running locally in workerd on
 * `relayPort`, the only relay the relay dev server's build knows. Specs start and stop it to
 * simulate a relay that restarts, comes up late, or is unreachable.
 */
export class Relay {
  readonly url = relayURL;
  private worker: Unstable_DevWorker | null = null;

  get running() {
    return this.worker !== null;
  }

  async start() {
    if (this.worker) return;
    this.worker = await unstable_dev(joinPath(signaling, "src/index.ts"), {
      config: joinPath(signaling, "wrangler.toml"),
      ip: "127.0.0.1",
      port: relayPort,
      inspect: false,
      logLevel: "warn",
      experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
    });
  }

  async stop() {
    const worker = this.worker;
    this.worker = null;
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
