import { type BrowserContext, test as base, expect, type Page } from "@playwright/test";
import { paragraphs } from "./helpers";
import { SignalingBroker } from "./signaling";

export type Writer = { context: BrowserContext; page: Page };

/**
 * Two writers in separate browser contexts (separate storage, like two devices), with their
 * signaling routed to one in-process broker so peers find each other without public relays.
 */
export const test = base.extend<{
  broker: SignalingBroker;
  alice: Writer;
  bob: Writer;
  newWriter: () => Promise<Writer>;
}>({
  // Without this, Chromium hides host candidates behind mDNS names that two contexts on one
  // machine can't resolve: signaling succeeds ("2 in room") but no WebRTC data ever arrives.
  // It overrides the fixture rather than calling `test.use()` here: a module-level `test.use()`
  // only applies to the first spec file a worker loads that imports this module, so later
  // files in that worker fail with "inconsistent test.use() options".
  launchOptions: [
    async ({ launchOptions }, use) => {
      const args = [...(launchOptions.args ?? []), "--disable-features=WebRtcHideLocalIpsWithMdns"];
      await use({ ...launchOptions, args });
    },
    { scope: "worker" },
  ],
  broker: async ({}, use) => {
    await use(new SignalingBroker());
  },
  alice: async ({ browser, baseURL, viewport, broker }, use) => {
    const context = await browser.newContext({ baseURL, viewport });
    await broker.attach(context);
    await use({ context, page: await context.newPage() });
    await context.close();
  },
  bob: async ({ browser, baseURL, viewport, broker }, use) => {
    const context = await browser.newContext({ baseURL, viewport });
    await broker.attach(context);
    await use({ context, page: await context.newPage() });
    await context.close();
  },
  /** Creates more writers on the same broker, for rooms with more than two people. */
  newWriter: async ({ browser, baseURL, viewport, broker }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async () => {
      const context = await browser.newContext({ baseURL, viewport });
      contexts.push(context);
      await broker.attach(context);
      return { context, page: await context.newPage() };
    });
    for (const context of contexts) await context.close();
  },
});

export const connection = (page: Page) => page.locator(".connection");

/** Clicks Share draft and returns the invite link shown in the dialog, leaving it open. */
export async function share(page: Page) {
  await page.getByRole("button", { name: "Share draft" }).click();
  const dialog = page.getByRole("dialog", { name: "Share this local draft" });
  const link = await dialog.getByRole("textbox").inputValue();
  expect(link).toContain("#room=");
  return link;
}

export async function closeShareDialog(page: Page) {
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** Opens the invite link in a new tab of the writer's browser, as following the link would. */
export async function join(writer: Writer, link: string) {
  const page = await writer.context.newPage();
  await page.goto(link);
  await expect(paragraphs(page).first()).toBeVisible();
  return page;
}
