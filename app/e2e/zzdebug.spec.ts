import { test, expect } from "@playwright/test";
import { SignalingBroker } from "./signaling";
test.use({ launchOptions: { args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] } });
test("dbg", async ({ browser, baseURL }) => {
  const broker = new SignalingBroker();
  const a = await browser.newContext({ baseURL }); await broker.attach(a);
  const b = await browser.newContext({ baseURL }); await broker.attach(b);
  const pa = await a.newPage(); const pb = await b.newPage();
  pa.on("console", m => console.log("A:", m.text().slice(0,200)));
  pb.on("console", m => console.log("B:", m.text().slice(0,200)));
  await pa.goto("/"); await pa.waitForTimeout(1500);
  await pa.getByRole("button", { name: "Share draft" }).click();
  const link = await pa.getByRole("dialog").getByRole("textbox").inputValue();
  await pb.goto(link); await pb.waitForTimeout(8000);
  const s=new Set(broker.frames.map(f=>{try{const m=JSON.parse(f);return m.data?.type+":"+((m.data?.signal?.candidate?.candidate||"").slice(0,70)||m.data?.signal?.type||(m.data?.signal?.candidate?m.data.signal.candidate.candidate.slice(0,60):""))}catch{return "x"}}));console.log([...s].slice(0,30));
  console.log("A conn", await pa.locator(".connection").textContent(), "B conn", await pb.locator(".connection").textContent());
});
