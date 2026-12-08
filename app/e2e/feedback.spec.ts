import { expect, type Page, type Request, type Route, test } from "@playwright/test";
import { openFreshDraft, paragraphs, typeParagraphs } from "./helpers";
import { defaultBaseURL, subscriptBaseURL, subscriptHomepage } from "./servers";

const CSRF_TOKEN = "csrf-e2e-token";

const feedbackButton = (page: Page) => page.locator(".feedback-button");
const feedbackError = (page: Page) => page.locator(".feedback-error");
const titleInput = (page: Page) => page.getByLabel("Screenplay title");
const detailsDialog = (page: Page) => page.getByRole("dialog", { name: "Screenplay details" });
const historyTab = (page: Page) => page.getByRole("tab", { name: /History/ });
const savedCard = (page: Page, version: string) =>
  page
    .locator(".provenance-feed .history-card:not(.history-card--working)")
    .filter({ has: page.locator("strong").getByText(version, { exact: true }) });
const previewBar = (page: Page) => page.locator(".history-preview-bar");

type Upload = {
  csrfToken: string | null;
  fields: Record<string, string[]>;
  file: { name: string; type: string; text: string };
};

type FeedbackReply = { status?: number; contentType?: string; body: string };

const json = (body: unknown, status = 200): FeedbackReply => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

/** Parses the multipart Get Feedback request the way the server would. */
async function readUpload(request: Request): Promise<Upload> {
  const form = await new Response(new Uint8Array(request.postDataBuffer() ?? []), {
    headers: { "Content-Type": request.headers()["content-type"] },
  }).formData();
  const fields: Record<string, string[]> = {};
  let file: Upload["file"] | undefined;
  for (const [name, value] of form.entries()) {
    if (typeof value === "string") fields[name] = [...(fields[name] || []), value];
    else file = { name: value.name, type: value.type, text: await value.text() };
  }
  if (!file) throw new Error("The upload has no file part");
  return { csrfToken: request.headers()["x-csrf-token"] ?? null, fields, file };
}

/**
 * Stubs a signed-out identity provider that hands out a CSRF token, and the Subscript homepage the
 * redirect lands on.
 */
async function stubSubscript(page: Page) {
  await page.route("**/write/identity/config", (route) =>
    route.fulfill(
      json({
        issuer: "/write/identity",
        audience: "subscript-write",
        token_endpoint: "/write/identity/token",
        jwks_uri: "/write/identity/jwks",
        sign_in_endpoint: "/users/sign_in",
        csrf_token: CSRF_TOKEN,
        authenticated: false,
      }),
    ),
  );
  await page.route(`${subscriptHomepage}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Subscript feedback</title><h1>Feedback</h1>",
    }),
  );
}

/**
 * Routes `POST /write/feedback`. Each request is recorded; it is answered with `reply` unless
 * `hold` is set, in which case it waits until `release` is called.
 */
function stubFeedback(page: Page, reply: FeedbackReply, options: { hold?: boolean } = {}) {
  const requests: Request[] = [];
  const held: Route[] = [];
  let answer = reply;
  const fulfill = (route: Route) =>
    route.fulfill({
      status: answer.status ?? 200,
      contentType: answer.contentType,
      body: answer.body,
    });
  const ready = page.route("**/write/feedback", async (route) => {
    requests.push(route.request());
    if (options.hold) held.push(route);
    else await fulfill(route);
  });
  return {
    ready,
    requests,
    /** Answers every held request, optionally with a different reply. */
    release: async (next?: FeedbackReply) => {
      if (next) answer = next;
      options.hold = false;
      await Promise.all(held.splice(0).map(fulfill));
    },
  };
}

/** Opens a fresh draft once the identity provider's CSRF token has loaded. */
async function openSubscriptDraft(page: Page) {
  await openFreshDraft(page);
  // The Sign In button appears once the signed-out identity, with its CSRF token, is loaded.
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
}

async function setTitle(page: Page, title: string) {
  await titleInput(page).fill(title);
  await titleInput(page).press("Enter");
}

async function setDetails(page: Page, logline: string, genres: string[]) {
  await page.getByRole("button", { name: "Edit screenplay details" }).click();
  await expect(detailsDialog(page)).toBeVisible();
  for (const genre of genres)
    await detailsDialog(page).getByRole("button", { name: genre, exact: true }).click();
  await detailsDialog(page).getByLabel("Logline").fill(logline);
  await detailsDialog(page).getByRole("button", { name: "Save details" }).click();
  await expect(detailsDialog(page)).toBeHidden();
}

async function expectIdle(page: Page) {
  await expect(feedbackButton(page)).toHaveText("Get Feedback");
  await expect(feedbackButton(page)).toBeEnabled();
}

const missingPageMessage = "Subscript did not return a feedback page. Try again.";

async function expectFailure(page: Page, message = missingPageMessage) {
  await expect(feedbackError(page)).toContainText(message);
  await expectIdle(page);
}

const feedbackSignIn = (page: Page) => feedbackError(page).getByRole("link", { name: "Sign in" });

test.describe("Get Feedback", () => {
  test.beforeEach(async ({ page }) => {
    await stubSubscript(page);
  });

  test("uploads the title, logline, genres, CSRF token, and the text just typed as FDX", async ({
    page,
  }) => {
    const feedback = stubFeedback(page, json({ redirect_url: "/scripts/42/feedback" }));
    await feedback.ready;
    await openSubscriptDraft(page);
    await setTitle(page, "The Long Night");
    await setDetails(page, "A night shift goes wrong.", ["Comedy", "Horror"]);

    await typeParagraphs(page, ["INT. KITCHEN - NIGHT"]);
    await feedbackButton(page).click();

    await expect(page).toHaveURL(`${subscriptHomepage}/scripts/42/feedback`);
    expect(feedback.requests).toHaveLength(1);
    const upload = await readUpload(feedback.requests[0]);
    expect(upload.csrfToken).toBe(CSRF_TOKEN);
    expect(upload.fields).toEqual({
      title: ["The Long Night"],
      logline: ["A night shift goes wrong."],
      "categories[]": ["Comedy", "Horror"],
    });
    expect(upload.file.name).toBe("The-Long-Night.fdx");
    expect(upload.file.type).toBe("application/vnd.finaldraft");
    expect(upload.file.text).toContain("<FinalDraft");
    expect(upload.file.text).toContain("INT. KITCHEN - NIGHT");
  });

  test("sanitizes the uploaded filename", async ({ page }) => {
    const feedback = stubFeedback(page, json({ redirect_url: "/scripts/42/feedback" }));
    await feedback.ready;
    await openSubscriptDraft(page);
    await setTitle(page, 'Ünïcødé: <Script> & "Quotes" 🎬');

    await feedbackButton(page).click();

    await expect(page).toHaveURL(`${subscriptHomepage}/scripts/42/feedback`);
    const upload = await readUpload(feedback.requests[0]);
    expect(upload.fields.title).toEqual(['Ünïcødé: <Script> & "Quotes" 🎬']);
    expect(upload.file.name).toBe("Ünïcødé-Script-Quotes.fdx");
  });

  test("going back after the redirect shows an enabled Get Feedback button", async ({ page }) => {
    const feedback = stubFeedback(page, json({ redirect_url: "/scripts/42/feedback" }));
    await feedback.ready;
    await openSubscriptDraft(page);

    await feedbackButton(page).click();
    await expect(page).toHaveURL(`${subscriptHomepage}/scripts/42/feedback`);
    await expect(page.getByRole("heading", { name: "Feedback" })).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(`${subscriptBaseURL}/`);
    await expect(paragraphs(page).first()).toBeVisible();
    await expectIdle(page);
    await expect(feedbackError(page)).toBeHidden();
  });

  for (const [name, reply, message, signIn] of [
    [
      "a 401 JSON error",
      json({ error: "Please sign in to Subscript first." }, 401),
      "Please sign in to Subscript first.",
      true,
    ],
    [
      "a 403 without a message",
      { status: 403, contentType: "text/html", body: "Forbidden" },
      "Subscript refused the upload.",
      true,
    ],
    [
      "a 500 HTML page",
      { status: 500, contentType: "text/html", body: "<h1>Internal Server Error</h1>" },
      "Subscript could not take the upload right now.",
      false,
    ],
    ["a 200 without redirect_url", json({}), missingPageMessage, false],
  ] as const) {
    test(`${name} explains the failure and re-enables the button`, async ({ page }) => {
      const feedback = stubFeedback(page, reply);
      await feedback.ready;
      await openSubscriptDraft(page);

      await feedbackButton(page).click();

      await expectFailure(page, message);
      await expect(feedbackSignIn(page)).toHaveCount(signIn ? 1 : 0);
      await expect(page).toHaveURL(`${subscriptBaseURL}/`);
      expect(feedback.requests).toHaveLength(1);
    });
  }

  test("a signed-out 401 offers the sign-in page instead of a retry", async ({ page }) => {
    const feedback = stubFeedback(page, json({ error: "Please sign in to Subscript first." }, 401));
    await feedback.ready;
    await openSubscriptDraft(page);

    await feedbackButton(page).click();

    await expect(feedbackError(page)).not.toContainText("Try again");
    await expect(feedbackSignIn(page)).toHaveAttribute("href", /\/users\/sign_in/);
    expect((await readUpload(feedback.requests[0])).csrfToken).toBe(CSRF_TOKEN);
  });

  for (const from of ["the identity card", "a rejected upload"] as const) {
    test(`signing in from ${from} returns to the shared room without sending its key (#216)`, async ({
      page,
    }) => {
      // Keep the room off the public signaling relays.
      await page.routeWebSocket(/.*/, (socket) => {
        if (new URL(socket.url()).host !== new URL(subscriptBaseURL).host) return;
        socket.connectToServer();
      });
      await page.route("**/users/sign_in*", (route) =>
        route.fulfill({ contentType: "text/html", body: "<!doctype html><h1>Provider</h1>" }),
      );
      await stubFeedback(page, json({ error: "Please sign in first." }, 401)).ready;
      const sent: string[] = [];
      page.on("request", (request) =>
        sent.push(
          `${request.url()} ${JSON.stringify(request.headers())} ${request.postData() ?? ""}`,
        ),
      );
      await page.goto("/drafts?x=1");
      const signIn = page.getByRole("button", { name: "Sign In" });
      await expect(signIn).toBeVisible();
      await typeParagraphs(page, ["INT. KITCHEN - NIGHT"]);
      await page.getByRole("button", { name: "Share draft" }).click();
      await page.getByRole("button", { name: "Done" }).click();
      const invite = page.url();
      const roomKey = new URLSearchParams(new URL(invite).hash.slice(1)).get("room");
      expect(roomKey).toBeTruthy();

      if (from === "a rejected upload") {
        await feedbackButton(page).click();
        await feedbackSignIn(page).click();
      } else await signIn.click();

      await expect(page.getByRole("heading", { name: "Provider" })).toBeVisible();
      const returnTo = new URL(page.url()).searchParams.get("return_to");
      expect(returnTo).toBe("/drafts?x=1");
      await page.goto(returnTo!);

      await expect(page).toHaveURL(invite);
      await expect(paragraphs(page).first()).toContainText("INT. KITCHEN - NIGHT");
      await expect(page.locator(".connection")).toContainText("in room");
      expect(sent.filter((request) => request.includes(roomKey!))).toEqual([]);
    });
  }

  test("editing the script clears the failure message", async ({ page }) => {
    const feedback = stubFeedback(page, json({ error: "Too large" }, 413));
    await feedback.ready;
    await openSubscriptDraft(page);

    await feedbackButton(page).click();
    await expectFailure(page, "Too large");

    await typeParagraphs(page, ["A new line"]);
    await expect(feedbackError(page)).toBeHidden();
    await expectIdle(page);
  });

  test("shows Uploading… and stays disabled while the request is pending", async ({ page }) => {
    const feedback = stubFeedback(page, json({}), { hold: true });
    await feedback.ready;
    await openSubscriptDraft(page);

    await feedbackButton(page).click();
    await expect(feedbackButton(page)).toHaveText("Uploading…");
    await expect(feedbackButton(page)).toBeDisabled();
    await expect.poll(() => feedback.requests.length).toBe(1);

    await feedback.release();
    await expectFailure(page);
  });

  test("a double-click sends exactly one request", async ({ page }) => {
    const feedback = stubFeedback(page, json({}), { hold: true });
    await feedback.ready;
    await openSubscriptDraft(page);

    await feedbackButton(page).dblclick();
    await expect(feedbackButton(page)).toHaveText("Uploading…");
    await expect.poll(() => feedback.requests.length).toBe(1);
    // Give a second request time to arrive before releasing the first.
    await page.waitForTimeout(500);
    expect(feedback.requests).toHaveLength(1);

    await feedback.release();
    await expectFailure(page);
    expect(feedback.requests).toHaveLength(1);
  });

  test("while previewing an older version, uploads the current text", async ({ page }) => {
    const feedback = stubFeedback(page, json({ redirect_url: "/scripts/42/feedback" }));
    await feedback.ready;
    await openSubscriptDraft(page);
    await historyTab(page).click();

    await typeParagraphs(page, ["First draft line"]);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(savedCard(page, "v0")).toBeVisible();
    await page.keyboard.type(" revised");
    await page.keyboard.press("ControlOrMeta+s");
    await expect(savedCard(page, "v1")).toBeVisible();

    await savedCard(page, "v0").click();
    await expect(previewBar(page)).toContainText("Viewing v0");
    await feedbackButton(page).click();

    await expect(page).toHaveURL(`${subscriptHomepage}/scripts/42/feedback`);
    const upload = await readUpload(feedback.requests[0]);
    expect(upload.file.text).toContain("First draft line revised");
  });

  test("the button is fully inside a 390px phone viewport", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFreshDraft(page);

    await expect(feedbackButton(page)).toBeVisible();
    await expect(feedbackButton(page)).toBeInViewport({ ratio: 1 });
    const box = await feedbackButton(page).boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  });

  test("shows the server's error message", async ({ page }) => {
    const feedback = stubFeedback(page, json({ error: "Please sign in to Subscript first." }, 401));
    await feedback.ready;
    await openSubscriptDraft(page);

    await feedbackButton(page).click();

    await expect(feedbackError(page)).toContainText("Please sign in to Subscript first.");
    await expectIdle(page);
  });

  // #188: only http(s) redirect targets are followed.
  test("rejects a javascript: redirect", async ({ page }) => {
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    const feedback = stubFeedback(
      page,
      json({ redirect_url: "javascript:alert(document.domain)" }),
    );
    await feedback.ready;
    await openSubscriptDraft(page);

    await feedbackButton(page).click();

    await expect(feedbackError(page)).toBeVisible();
    await expectIdle(page);
    expect(dialogs).toEqual([]);
    await expect(page).toHaveURL(`${subscriptBaseURL}/`);
  });

  // #189
  test("a hanging upload times out and re-enables the button", async ({ page }) => {
    await page.clock.install();
    const feedback = stubFeedback(page, json({}), { hold: true });
    await feedback.ready;
    await openSubscriptDraft(page);

    await feedbackButton(page).click();
    await expect(feedbackButton(page)).toHaveText("Uploading…");
    await page.clock.runFor(5 * 60_000);

    await expect(feedbackError(page)).toBeVisible();
    await expectIdle(page);
  });

  // #189
  test("switching scripts mid-upload leaves the new script alone", async ({ page }) => {
    const feedback = stubFeedback(page, json({ redirect_url: "/scripts/1" }), { hold: true });
    await feedback.ready;
    await openSubscriptDraft(page);
    await setTitle(page, "First script");

    await feedbackButton(page).click();
    await expect(feedbackButton(page)).toHaveText("Uploading…");

    await page.locator(".topbar").getByRole("button", { name: "New script" }).click();
    const newScript = page.getByRole("dialog", { name: "Start a new screenplay" });
    await newScript.getByLabel("Title", { exact: true }).fill("Second script");
    await newScript.getByRole("button", { name: "Create blank script" }).click();
    await expect(titleInput(page)).toHaveValue("Second script");
    await expectIdle(page);

    await feedback.release();
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(`${subscriptBaseURL}/`);
    await expect(titleInput(page)).toHaveValue("Second script");
  });
});

test.describe("Get Feedback in a default build", () => {
  test.use({ baseURL: defaultBaseURL });

  test("is hidden when Subscript is not enabled", async ({ page }) => {
    await openFreshDraft(page);
    await expect(page.locator(".topbar")).toBeVisible();
    await expect(feedbackButton(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Get Feedback" })).toHaveCount(0);
  });
});
