import { expect, type Page, type WebSocketRoute } from "@playwright/test";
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
  const link = await sharePilot(alice);
  // With no relay, Bob's copy of the shared script stays unfilled.
  const bobPage = await bob.context.newPage();
  await bobPage.goto(link);
  await bobPage.waitForTimeout(1000);
  expect(await texts(bobPage)).toEqual([]);

  // Admit their reconnects apart: connections that open at the same moment never sync (#282).
  await relay.start({ spacingMs: 500 });
  await expect.poll(() => texts(bobPage), { timeout: 10_000 }).toEqual(PILOT);
  await expect(connection(alice.page)).toHaveText("2 in room");
  await expect(connection(bobPage)).toHaveText("2 in room");
});

/**
 * Routes each writer's signaling through a gate that holds their first frames until every writer
 * has subscribed and announced, then delivers all subscriptions before any announcement, as when
 * their connections open at the same moment. Each then gets the other's announcement and both
 * start a WebRTC connection.
 */
async function announceTogether(relay: Relay, writers: Writer[]) {
  const held: { server: WebSocketRoute; frames: (string | Buffer)[] }[] = [];
  let released = false;
  const release = () => {
    released = true;
    for (const { server, frames } of held) server.send(frames[0]);
    for (const { server, frames } of held) for (const frame of frames.slice(1)) server.send(frame);
  };
  for (const writer of writers) {
    await writer.context.routeWebSocket(
      (url) => url.href.startsWith(relay.url),
      (ws) => {
        const server = ws.connectToServer();
        const entry = { server, frames: [] as (string | Buffer)[] };
        ws.onMessage((frame) => {
          if (released || held.length > writers.length) {
            server.send(frame);
            return;
          }
          if (!held.includes(entry)) held.push(entry);
          entry.frames.push(frame);
          if (held.length === writers.length && held.every(({ frames }) => frames.length >= 2)) {
            release();
          }
        });
      },
    );
  }
}

test("peers whose relay connections open at the same moment still sync (#282)", async ({
  relay,
  alice,
  bob,
}) => {
  // With both peers starting a connection, they fail to sync in about 1 run in 4 today.
  test.fixme(true, "Both peers start a WebRTC connection and may never sync until #282 is fixed");
  await announceTogether(relay, [alice, bob]);
  const link = await sharePilot(alice);
  const bobPage = await bob.context.newPage();
  await bobPage.goto(link);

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
