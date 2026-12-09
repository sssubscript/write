import { generateKeyPairSync } from "node:crypto";
import { test as base, expect, type Page } from "@playwright/test";
import {
  addNote,
  exportArchive,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  type SignedEntry,
  typeParagraphs,
  verifyEntries,
} from "./helpers";
import { createSigningKey, jwks, StubProvider, signAssertion } from "./identity-provider";
import { SignalingBroker } from "./signaling";

const test = base.extend<{ provider: StubProvider }>({
  provider: [
    async ({ page }, use) => {
      const provider = new StubProvider();
      await provider.attach(page);
      await use(provider);
    },
    { auto: true },
  ],
});

const SCENE = ["INT. OFFICE - DAY", "Phones ring."];

const card = (page: Page) => page.locator(".local-card");
const verifiedBadge = (page: Page) => card(page).getByLabel("Verified", { exact: true });
const deviceBadge = (page: Page) => card(page).getByLabel("Local device", { exact: true });
const deviceName = (page: Page) => page.getByLabel("Local device username");
const signInButton = (page: Page) => page.getByRole("button", { name: "Sign In" });
const accountMessage = (page: Page) =>
  page.getByRole("status").filter({ hasText: "could not verify your account" });
const noteAuthors = (page: Page) => page.locator(".provenance-feed .note-card .note-head strong");
const auditStamp = (page: Page) => page.locator(".audit-stamp");

async function openSignedIn(page: Page) {
  await openFreshDraft(page);
  await expect(verifiedBadge(page)).toBeVisible();
}

/**
 * Types SCENE when every signature requests a token. Enter moves the caret only once the new
 * paragraph is signed, so this waits for the caret before typing the next one.
 */
async function typeSceneWithRefreshes(page: Page) {
  await page.locator(".paragraph-editor").first().click();
  for (const [index, text] of SCENE.entries()) {
    if (index > 0) await page.keyboard.press("Enter");
    await page.waitForFunction((expected) => {
      const anchor = window.getSelection()?.anchorNode;
      const editors = [...document.querySelectorAll(".paragraph-editor")];
      return editors.findIndex((editor) => editor.contains(anchor ?? null)) === expected;
    }, index);
    await page.keyboard.type(text);
  }
  await expect
    .poll(async () => (await renderedParagraphs(page)).map(({ text }) => text))
    .toEqual(SCENE);
}

async function reloadDraft(page: Page) {
  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
}

/** Every signed entry of the open script; exporting signs pending edits first. */
async function signedEntries(page: Page) {
  const { archive } = await exportArchive(page);
  return [...archive.operations, ...archive.annotations, ...archive.checkpoints];
}

const assurances = (entries: SignedEntry[]) => [
  ...new Set(entries.map(({ author }) => (author.identity as { assurance: string }).assurance)),
];

/** Expects the audit stamp to count every signed entry as verified, and returns the entries. */
async function expectAllVerified(page: Page) {
  const entries = await signedEntries(page);
  expect(entries.length).toBeGreaterThan(0);
  await expect(auditStamp(page)).toContainText(
    `${entries.length}/${entries.length} signatures verified`,
  );
  await expect(auditStamp(page).locator(".verified")).toBeVisible();
  return entries;
}

/** Forgets the provider and its keys, as if the script were opened on a new device. */
const forgetProvider = (page: Page) =>
  page.evaluate(() => {
    localStorage.removeItem("subscript.editor.trusted-providers.v1");
    localStorage.removeItem("subscript.editor.provider-keys.v1");
  });

test.describe("signed in", () => {
  test("the card shows the account, and its signatures verify before and after a reload", async ({
    page,
  }) => {
    await openSignedIn(page);
    const profile = card(page).getByRole("link", { name: "Mara Okafor" });
    await expect(profile).toHaveAttribute("href", "https://idp.test/people/mara");
    await expect(card(page)).toContainText("@mara");
    await expect(signInButton(page)).toHaveCount(0);

    await typeParagraphs(page, SCENE);
    await addNote(page, "Who is calling?");
    await expect(noteAuthors(page)).toHaveText(["Mara Okafor"]);
    const entries = await expectAllVerified(page);
    expect(assurances(entries)).toEqual(["authoritative"]);

    await reloadDraft(page);
    await expect(verifiedBadge(page)).toBeVisible();
    await expect(noteAuthors(page)).toHaveText(["Mara Okafor"]);
    expect(await expectAllVerified(page)).toHaveLength(entries.length);
  });

  test("an expiring token is refreshed in an open session", async ({ page, provider }) => {
    // Write refreshes a token with less than 60 seconds left, so each signature needs a new one.
    provider.tokenLifetimeSeconds = 30;
    await openSignedIn(page);
    await typeParagraphs(page, SCENE);
    await signedEntries(page);
    const issued = provider.issuedTokens;

    await addNote(page, "Signed after a refresh");

    expect(provider.issuedTokens).toBeGreaterThan(issued);
    await expect(noteAuthors(page)).toHaveText(["Mara Okafor"]);
    expect(assurances(await expectAllVerified(page))).toEqual(["authoritative"]);
  });

  test("a script started as the local device verifies in full after signing in", async ({
    page,
    provider,
  }) => {
    provider.authenticated = false;
    await openFreshDraft(page);
    await expect(deviceBadge(page)).toBeVisible();
    const device = await deviceName(page).inputValue();
    await typeParagraphs(page, SCENE);
    await addNote(page, "Before signing in");
    expect(assurances(await expectAllVerified(page))).toEqual(["self-issued"]);

    provider.authenticated = true;
    await reloadDraft(page);
    await expect(verifiedBadge(page)).toBeVisible();
    await addNote(page, "After signing in", 1);

    // Notes list newest first.
    await expect(noteAuthors(page)).toHaveText(["Mara Okafor", device]);
    const entries = await expectAllVerified(page);
    expect(assurances(entries).sort()).toEqual(["authoritative", "self-issued"]);
  });

  test("a javascript: profile URL is not a working link", async ({ page, provider }) => {
    provider.account.profile = "javascript:document.title='profile-url-ran'";
    await openSignedIn(page);
    await expect(card(page)).toContainText("@mara");
    await expect(page.locator('a[href*="profile-url-ran"]')).toHaveCount(0);
  });

  test("an account without a profile URL has no editable name", async ({ page, provider }) => {
    delete provider.account.profile;
    await openSignedIn(page);
    await expect(deviceName(page)).toHaveCount(0);
    await expect(card(page).getByText("Mara Okafor", { exact: true })).toBeVisible();
  });
});

test.describe("signed out", () => {
  test.beforeEach(({ provider }) => {
    provider.authenticated = false;
  });

  test("Sign In opens the provider's endpoint and keeps text typed just before", async ({
    page,
  }) => {
    await openFreshDraft(page);
    await expect(deviceBadge(page)).toBeVisible();
    await typeParagraphs(page, SCENE);
    await signInButton(page).click();

    await expect(page).toHaveTitle("Provider sign-in");
    expect(new URL(page.url()).pathname).toBe("/users/sign_in");

    await page.goto("/");
    await expect
      .poll(async () => (await renderedParagraphs(page)).map(({ text }) => text))
      .toEqual(SCENE);
  });

  test("Sign In returns to the invite link without sending its room key (#216)", async ({
    page,
    provider,
    baseURL,
  }) => {
    await new SignalingBroker().attach(page.context());
    const roomKey = "e2eRoomKeyNeverLeavesTheBrowser0";
    const invite = `/?x=1#room=${roomKey}`;
    await page.goto(invite);
    await signInButton(page).click();
    await expect(page).toHaveTitle("Provider sign-in");

    const returnTo = new URL(page.url()).searchParams.get("return_to") ?? "";
    const returnUrl = new URL(returnTo, baseURL);
    expect(returnUrl.pathname + returnUrl.search).toBe("/?x=1");
    expect(provider.requests.filter((request) => request.includes(roomKey))).toEqual([]);

    // The provider signs the writer in and sends them back.
    provider.authenticated = true;
    await page.goto(returnUrl.href);
    await expect(verifiedBadge(page)).toBeVisible();
    await expect(page).toHaveURL(invite);
  });
});

test.describe("provider failures", () => {
  const failures: [string, (provider: StubProvider) => void][] = [
    [
      "the token endpoint returns 500",
      (provider) => {
        provider.tokenStatus = 500;
      },
    ],
    [
      "the provider is unreachable",
      (provider) => {
        provider.network = "unreachable";
      },
    ],
  ];
  for (const [name, fail] of failures) {
    test(`the draft opens with the device identity when ${name}`, async ({ page, provider }) => {
      fail(provider);
      await openFreshDraft(page);
      await expect(deviceBadge(page)).toBeVisible();
      await expect(deviceName(page)).not.toHaveValue("");
      await expect(accountMessage(page)).toBeVisible();
      await typeParagraphs(page, SCENE);
      expect(assurances(await expectAllVerified(page))).toEqual(["self-issued"]);
      expect(provider.requests.length).toBeGreaterThan(0);
    });
  }

  test("the card says the account was lost when a refresh fails (#213)", async ({
    page,
    provider,
  }) => {
    provider.tokenLifetimeSeconds = 30;
    await openSignedIn(page);
    await typeSceneWithRefreshes(page);
    await addNote(page, "Signed with the account");
    await expect(accountMessage(page)).toHaveCount(0);

    provider.network = "unreachable";
    await addNote(page, "Signed as the device", 1);
    await expect(deviceBadge(page)).toBeVisible();
    await expect(accountMessage(page)).toBeVisible();

    provider.network = "up";
    await reloadDraft(page);
    await expect(verifiedBadge(page)).toBeVisible();
    await expect(accountMessage(page)).toHaveCount(0);
  });

  test("the draft opens while the provider hangs (#209)", async ({ page, provider }) => {
    provider.network = "hanging";
    await openFreshDraft(page);
    await expect(deviceBadge(page)).toBeVisible();
    await typeParagraphs(page, SCENE);
    expect(assurances(await expectAllVerified(page))).toEqual(["self-issued"]);
  });

  test("the account is added when a slow provider answers (#209)", async ({ page, provider }) => {
    provider.network = "hanging";
    await openFreshDraft(page);
    await expect(deviceBadge(page)).toBeVisible();
    const device = await deviceName(page).inputValue();
    await typeParagraphs(page, SCENE);
    await addNote(page, "Before the answer");

    await provider.recover();
    await expect(verifiedBadge(page)).toBeVisible();
    await addNote(page, "After the answer", 1);

    await expect(noteAuthors(page)).toHaveText(["Mara Okafor", device]);
    await expectAllVerified(page);
  });

  test("writing goes on while a token refresh hangs (#209)", async ({ page, provider }) => {
    // Short enough that Write asks for a new token for every signature.
    provider.tokenLifetimeSeconds = 30;
    await openSignedIn(page);
    await typeParagraphs(page, SCENE.slice(0, 1));
    await signedEntries(page);

    provider.network = "hanging";
    await addNote(page, "Signed during the refresh");
    await expect(noteAuthors(page)).toHaveText(["Mara Okafor"]);
    await expectAllVerified(page);
  });

  test("an unreachable provider is not reported as failed signatures (#214)", async ({
    page,
    provider,
  }) => {
    await openSignedIn(page);
    await typeParagraphs(page, SCENE);
    await expectAllVerified(page);

    provider.network = "unreachable";
    await reloadDraft(page);
    await expectAllVerified(page);
  });

  test("signatures that can't be checked are marked so, and verify once the provider returns", async ({
    page,
    provider,
  }) => {
    await openSignedIn(page);
    await typeParagraphs(page, SCENE);
    const { length } = await expectAllVerified(page);

    provider.network = "unreachable";
    await forgetProvider(page);
    await reloadDraft(page);
    await expect(auditStamp(page)).toContainText(`0/${length} signatures verified`);
    await expect(auditStamp(page)).toContainText(`${length} couldn't be checked`);
    await expect(auditStamp(page).locator(".unchecked")).toBeVisible();
    await expect(auditStamp(page).locator(".invalid")).toHaveCount(0);

    provider.network = "up";
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expectAllVerified(page);
  });
});

test.describe("provider configuration and keys", () => {
  test("signatures verify with a custom audience (#210)", async ({ page, provider }) => {
    provider.audience = "my-studio";
    await openSignedIn(page);
    await typeParagraphs(page, SCENE);
    await addNote(page, "Who is calling?");
    expect(assurances(await expectAllVerified(page))).toEqual(["authoritative"]);

    // Signed out, the config still says which audience to expect.
    provider.authenticated = false;
    await reloadDraft(page);
    await expect(signInButton(page)).toBeVisible();
    expect(assurances(await expectAllVerified(page))).toEqual(["authoritative"]);
  });

  test("an issuer with a trailing slash signs in and verifies (#212)", async ({
    page,
    provider,
  }) => {
    provider.issuer = "https://idp.test/";
    await openSignedIn(page);
    await typeParagraphs(page, SCENE);
    expect(assurances(await expectAllVerified(page))).toEqual(["authoritative"]);
  });

  test("key rotation in an open session keeps the account (#213)", async ({ page, provider }) => {
    // Short enough that Write asks for a new token for every signature.
    provider.tokenLifetimeSeconds = 30;
    await openSignedIn(page);
    await typeSceneWithRefreshes(page);
    await addNote(page, "Signed with k1");

    provider.signingKey = createSigningKey("k2");
    provider.publishedKeys = [...provider.publishedKeys, provider.signingKey];
    await addNote(page, "Signed with k2", 1);

    await expect(noteAuthors(page)).toHaveText(["Mara Okafor", "Mara Okafor"]);
    await expect(verifiedBadge(page)).toBeVisible();
    expect(assurances(await expectAllVerified(page))).toEqual(["authoritative"]);
  });

  test("a retired signing key is not reported as failed signatures (#214)", async ({
    page,
    provider,
  }) => {
    await openSignedIn(page);
    await typeParagraphs(page, SCENE);
    await expectAllVerified(page);

    provider.signingKey = createSigningKey("k2");
    provider.publishedKeys = [provider.signingKey];
    await reloadDraft(page);
    await expect(verifiedBadge(page)).toBeVisible();
    await expectAllVerified(page);
  });

  test("an entry naming the real issuer with someone else's keys fails (#211)", async ({
    page,
    provider,
  }) => {
    await openSignedIn(page);
    await typeParagraphs(page, SCENE);
    await addNote(page, "The real note");
    const { archive } = await exportArchive(page);
    const [note] = archive.annotations;

    // The forger has their own device key and their own RSA key, published at their own URL.
    const rogueKey = createSigningKey("k1");
    const rogueJwksUri = "https://forger.test/jwks";
    await page.route(rogueJwksUri, (route) =>
      route.fulfill({
        headers: { "Access-Control-Allow-Origin": "*" },
        json: jwks([rogueKey]),
      }),
    );
    const device = generateKeyPairSync("ed25519");
    const publicKey = device.publicKey.export({ format: "jwk" });
    const author = {
      ...note.author,
      publicKey,
      identity: {
        ...(note.author.identity as object),
        assertion: signAssertion(rogueKey, provider.claimsFor(publicKey)),
        jwksUri: rogueJwksUri,
      },
    };
    const forged = await page.evaluate(
      async ({ author, payload, privateJwk }) => {
        const modulePath = "/src/lib/identity.ts";
        const { sign } = await import(/* @vite-ignore */ modulePath);
        const algorithm = { name: "Ed25519" };
        const privateKey = await crypto.subtle.importKey("jwk", privateJwk, algorithm, false, [
          "sign",
        ]);
        return sign({ ...author, privateKey }, payload, {}) as Promise<SignedEntry>;
      },
      {
        author,
        payload: { ...note.payload, body: "A note Mara never wrote" },
        privateJwk: device.privateKey.export({ format: "jwk" }),
      },
    );
    expect(forged.author.identity).toEqual(author.identity);

    const rogueRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url() === rogueJwksUri) rogueRequests.push(request.url());
    });
    expect(await verifyEntries(page, [note, forged], "/write/identity/config")).toEqual([
      true,
      false,
    ]);
    expect(rogueRequests).toEqual([]);
  });
});
