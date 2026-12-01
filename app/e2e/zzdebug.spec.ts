import { test } from "@playwright/test";
import { openFreshDraft, renderedParagraphs, typeParagraphs } from "./helpers";
import { SignalingBroker } from "./signaling";

test.use({ launchOptions: { args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] } });
test("dbg", async ({ browser, baseURL }) => {
  const broker = new SignalingBroker();
  const a = await browser.newContext({ baseURL });
  await broker.attach(a);
  const b = await browser.newContext({ baseURL });
  await broker.attach(b);
  const pa = await a.newPage();
  await openFreshDraft(pa);
  await pa.getByLabel("Screenplay title").fill("Shared Pilot");
  await pa.getByLabel("Screenplay title").press("Enter");
  await typeParagraphs(pa, ["INT. X", "Mara."]);
  await pa.getByRole("button", { name: "Share draft" }).click();
  const link = await pa.getByRole("dialog").getByRole("textbox").inputValue();
  await pa.getByRole("button", { name: "Done" }).click();
  const pb = await b.newPage();
  await pb.goto(link);
  for (let i = 0; i < 6; i++) {
    await pb.waitForTimeout(1500);
    console.log(
      i,
      await pa.locator(".connection").textContent(),
      "|",
      await pb.locator(".connection").textContent(),
      "|",
      await pb.getByLabel("Screenplay title").inputValue(),
      JSON.stringify(await renderedParagraphs(pb)),
      "A:",
      JSON.stringify(await renderedParagraphs(pa)),
    );
  }
});
