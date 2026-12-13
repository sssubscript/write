import { expect, type Page } from "@playwright/test";
import { openFreshDraft, paragraphs, renderedParagraphs, typeParagraphs } from "./helpers";
import { type Relay, test, type Writer } from "./relay";
import { closeShareDialog, connection, join, share } from "./writers";

const PILOT = ["INT. LIGHTHOUSE - NIGHT", "Mara climbs the stairs."];
const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);

/** Alice types the pilot into a fresh draft, shares it, and returns the invite link. */
async function sharePilot(alice: Writer) {
  await openFreshDraft(alice.page);
  await typeParagraphs(alice.page, PILOT);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);
  return link;
}

/** Types `suffix` at the end of the paragraph at `index`. */
async function append(page: Page, index: number, suffix: string) {
  await paragraphs(page).nth(index).locator(".paragraph-editor").click();
  await page.keyboard.press("End");
  await page.keyboard.type(suffix);
}

test("writers sync through the real signaling worker", async ({ relay, alice, bob }) => {
  await relay.start();
  const link = await sharePilot(alice);
  const bobPage = await join(bob, link);

  await expect(connection(alice.page)).toHaveText("2 in room");
  await expect(connection(bobPage)).toHaveText("2 in room");
  await expect.poll(() => texts(bobPage)).toEqual(PILOT);
});

test("peers keep syncing while the relay restarts, and a newcomer joins after", async ({
  relay,
  alice,
  bob,
  carol,
}) => {
  await relay.start();
  const link = await sharePilot(alice);
  const bobPage = await join(bob, link);
  await expect(connection(bobPage)).toHaveText("2 in room");
  await expect.poll(() => texts(bobPage)).toEqual(PILOT);

  await relay.stop();
  await expect(connection(alice.page)).toHaveText("2 in room");
  await expect(connection(bobPage)).toHaveText("2 in room");
  // Edits still flow peer to peer over WebRTC with the relay down.
  const edited = [`${PILOT[0]} AGAIN`, `${PILOT[1]} Bob was here.`];
  await append(bobPage, 1, " Bob was here.");
  await expect.poll(() => texts(alice.page)).toEqual([PILOT[0], edited[1]]);
  await append(alice.page, 0, " AGAIN");
  await expect.poll(() => texts(bobPage)).toEqual(edited);

  await relay.start();
  const carolPage = await join(carol, link);
  await expect.poll(() => texts(carolPage)).toEqual(edited);
  for (const page of [alice.page, bobPage, carolPage]) {
    await expect(connection(page)).toHaveText("3 in room");
  }
});

test("a writer who opens the link before the relay is up syncs once it starts", async ({
  relay,
  alice,
  bob,
}) => {
  // DIAG: temporary diagnostics for CI-only failure
  const t0 = Date.now();
  const log = (...a: unknown[]) => console.log(`[diag ${Date.now() - t0}]`, ...a);
  for (const [n, c] of [["A", alice.context], ["B", bob.context]] as const) {
    await c.addInitScript(() => localStorage.setItem("log", "true"));
    const hook = (pg: Page) => {
      pg.on("console", (m) => { const t = m.text(); if (/webrtc|y-webrtc|signal|peer|Error/i.test(t)) log(n, "console", t.slice(0, 200)); });
      pg.on("websocket", (w) => {
        if (!w.url().includes(String(relay.url.split(":").pop()))) return;
        log(n, "ws open");
        w.on("framereceived", (f) => log(n, "recv", String(f.payload).slice(0, 60), String(f.payload).length));
        w.on("framesent", (f) => log(n, "sent", String(f.payload).slice(0, 60), String(f.payload).length));
        w.on("close", () => log(n, "ws close"));
      });
    };
    c.pages().forEach(hook);
    c.on("page", hook);
  }
  const link = await sharePilot(alice);
  // With no relay, Bob's copy of the shared script stays unfilled.
  const bobPage = await bob.context.newPage();
  await bobPage.goto(link);
  await bobPage.waitForTimeout(Number(process.env.LATE_WAIT || 1000));
  expect(await texts(bobPage)).toEqual([]);

  log("starting");
  await relay.start();
  log("started");
  const diag = setInterval(async () => log("status", await connection(alice.page).textContent().catch(() => "?"), await connection(bobPage).textContent().catch(() => "?")), 1000);
  try {
  await expect.poll(() => texts(bobPage), { timeout: 10_000 }).toEqual(PILOT);
  await expect(connection(alice.page)).toHaveText("2 in room");
  await expect(connection(bobPage)).toHaveText("2 in room");
  } finally { clearInterval(diag); }
});

/**
 * Routes each writer's signaling through a gate that holds every `publish` frame until all of
 * them have subscribed, so both subscribe before either announce reaches the relay. Each then
 * receives the other's announce and starts a WebRTC connection to it: the glare in #282.
 */
async function announceTogether(relay: Relay, ...writers: Writer[]) {
  const subscribed = new Set<Writer>();
  const held: (() => void)[] = [];
  for (const writer of writers) {
    await writer.context.routeWebSocket(relay.url, (socket) => {
      const server = socket.connectToServer();
      socket.onMessage((message) => {
        const frame = JSON.parse(String(message)) as { type?: string };
        if (frame.type === "subscribe") subscribed.add(writer);
        if (frame.type !== "publish" || subscribed.size === writers.length) {
          server.send(message);
        } else {
          held.push(() => server.send(message));
        }
        if (subscribed.size === writers.length) for (const send of held.splice(0)) send();
      });
    });
  }
}

test("peers whose relay connections open together still sync (#282)", async ({
  relay,
  alice,
  bob,
}) => {
  await announceTogether(relay, alice, bob);
  const link = await sharePilot(alice);
  const bobPage = await bob.context.newPage();
  await bobPage.goto(link);
  await expect(connection(bobPage)).toHaveText("Can't reach relay");

  await relay.start();
  await expect.poll(() => texts(bobPage), { timeout: 10_000 }).toEqual(PILOT);
  await expect(connection(alice.page)).toHaveText("2 in room");
  await expect(connection(bobPage)).toHaveText("2 in room");
});

test("the top bar shows when no relay is reachable, and recovers when it starts (#275)", async ({
  relay,
  alice,
}) => {
  await sharePilot(alice);
  await expect(connection(alice.page)).toHaveText("Can't reach relay");
  await expect(connection(alice.page)).toHaveClass(/is-unreachable/);

  await relay.start();
  await expect(connection(alice.page)).toHaveText("1 in room", { timeout: 10_000 });
  await expect(connection(alice.page)).toHaveClass(/is-connected/);
});

/** Opens a raw signaling socket to the relay and resolves once it is open. */
async function signalingSocket(url: string) {
  const socket = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener("error", () => reject(new Error(`can't open ${url}`)), { once: true });
  });
  return socket;
}

function nextMessage(socket: WebSocket) {
  return new Promise<Record<string, unknown>>((resolve) => {
    socket.addEventListener("message", (event) => resolve(JSON.parse(String(event.data))), {
      once: true,
    });
  });
}

test("the relay rejects a subscription over the attachment limit and keeps relaying (#274)", async ({
  relay,
}) => {
  await relay.start();

  // Workers cap a WebSocket attachment, where the worker persists topics, at 16 KiB.
  const oversized = await signalingSocket(relay.url);
  const closed = new Promise<number>((resolve) =>
    oversized.addEventListener("close", (event) => resolve(event.code), { once: true }),
  );
  const topics = Array.from({ length: 200 }, (_, index) => `${index}-${"x".repeat(100)}`);
  oversized.send(JSON.stringify({ type: "subscribe", topics }));
  expect(await closed).toBe(1008);

  // Other clients still subscribe and publish normally.
  const subscriber = await signalingSocket(relay.url);
  const publisher = await signalingSocket(relay.url);
  subscriber.send(JSON.stringify({ type: "subscribe", topics: ["room"] }));
  subscriber.send(JSON.stringify({ type: "ping" }));
  expect(await nextMessage(subscriber)).toEqual({ type: "pong" });
  const received = nextMessage(subscriber);
  publisher.send(JSON.stringify({ type: "publish", topic: "room", data: "hello" }));
  expect(await received).toMatchObject({ type: "publish", topic: "room", data: "hello" });
  for (const socket of [subscriber, publisher]) socket.close();
});
