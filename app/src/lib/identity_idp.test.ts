import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WriteConfig } from "./config";
import {
  type DeviceIdentity,
  loadIdentity,
  openIdentity,
  renameIdentity,
  type Signed,
  sign,
  verify,
} from "./identity";
import { unpackJwt } from "./identity_jwt";

const databaseName = "subscript-editor-identity";
const storageKey = "subscript.editor.identity.v1";
const configPath = "/write/identity/config";
const tokenPath = "/write/identity/token";
const idpConfig: Pick<WriteConfig, "idpConfigUrl"> = { idpConfigUrl: configPath };

type Claims = Record<string, unknown>;
type TokenRequest = { device_jwk: JsonWebKey; nonce: string };
type RsaSigner = { privateKey: CryptoKey; publicJwk: JsonWebKey & { kid: string } };

const encode = (value: string | ArrayBuffer) => {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

const createRsaSigner = async (kid: string): Promise<RsaSigner> => {
  const pair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return { privateKey: pair.privateKey, publicJwk: { ...publicJwk, kid } };
};

const signJwt = async (claims: Claims, signer: RsaSigner, header: Claims = {}) => {
  const signingInput = `${encode(JSON.stringify({ alg: "RS256", typ: "JWT", kid: signer.publicJwk.kid, ...header }))}.${encode(JSON.stringify(claims))}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    signer.privateKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${encode(signature)}`;
};

const deleteDatabase = () =>
  new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });

let jwksCounter = 0;
let issuer: RsaSigner;
let impostor: RsaSigner;

type IdpOptions = {
  configStatus?: number;
  tokenStatus?: number;
  jwksStatus?: number;
  jwksBody?: unknown;
  authenticated?: boolean;
  jwksPath?: string;
  token?: (request: TokenRequest, baseClaims: Claims) => Promise<string | undefined>;
};

/** Stubs `fetch` with an in-memory identity provider and records every request it serves. */
const stubIdp = (options: IdpOptions = {}) => {
  const jwksPath = options.jwksPath ?? `/.well-known/jwks-${++jwksCounter}.json`;
  const requests: { url: string; init?: RequestInit }[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), location.origin);
    requests.push({ url: url.pathname, init });
    if (url.pathname === configPath) {
      return new Response(
        JSON.stringify({
          issuer: `${location.origin}/`,
          audience: "subscript-editor",
          token_endpoint: tokenPath,
          jwks_uri: jwksPath,
          csrf_token: "csrf-123",
          authenticated: options.authenticated ?? true,
        }),
        { status: options.configStatus ?? 200 },
      );
    }
    if (url.pathname === tokenPath) {
      const request = JSON.parse(String(init?.body)) as TokenRequest;
      const now = Math.floor(Date.now() / 1000);
      const baseClaims: Claims = {
        iss: location.origin,
        aud: ["subscript-editor", "other-client"],
        sub: "user-42",
        name: "Mara Okafor",
        preferred_username: "mara",
        picture: "https://avatars.example/mara.png",
        profile: "https://subscript.example/mara",
        iat: now,
        nbf: now,
        exp: now + 3600,
        nonce: request.nonce,
        cnf: { jwk: request.device_jwk },
      };
      const token = options.token
        ? await options.token(request, baseClaims)
        : await signJwt(baseClaims, issuer);
      return new Response(JSON.stringify({ token }), { status: options.tokenStatus ?? 200 });
    }
    if (url.pathname === jwksPath || url.pathname === "/.well-known/subscript-editor-jwks.json") {
      return new Response(JSON.stringify(options.jwksBody ?? { keys: [issuer.publicJwk] }), {
        status: options.jwksStatus ?? 200,
      });
    }
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchStub);
  return { requests, jwksPath, fetchStub };
};

const expectProviderError = (identity: DeviceIdentity) => {
  expect(identity.idp.status).toBe("error");
  expect(identity.idp.message).toContain("could not verify");
  expect(identity.identity?.assurance).toBe("self-issued");
};

const tokenWith =
  (changes: Claims, signer?: () => RsaSigner, header?: Claims) =>
  async (_request: TokenRequest, baseClaims: Claims) =>
    signJwt({ ...baseClaims, ...changes }, signer ? signer() : issuer, header);

beforeEach(async () => {
  issuer ??= await createRsaSigner("issuer-key");
  impostor ??= await createRsaSigner("issuer-key");
  localStorage.clear();
  await deleteDatabase();
});

/** Stubs `fetch` with a provider that answers nothing until `recover`, honouring abort signals. */
const stubHangingIdp = (options: IdpOptions = {}) => {
  const { fetchStub: answer } = stubIdp(options);
  const { promise: recovered, resolve: recover } = Promise.withResolvers<void>();
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const aborted = new Promise<never>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    });
    await Promise.race([recovered, aborted]);
    return answer(input, init);
  });
  vi.stubGlobal("fetch", fetchStub);
  return { fetchStub, recover };
};

/** Makes every request time out when the returned function is called. */
const controlTimeouts = () => {
  const controller = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
  return () => controller.abort(new DOMException("Timed out", "TimeoutError"));
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("device key storage", () => {
  it("persists the device key in IndexedDB rather than localStorage", async () => {
    const first = await loadIdentity({});
    localStorage.clear();

    const second = await loadIdentity({});
    expect(second.id).toBe(first.id);
    expect(second.name).toBe(first.name);
    expect(await verify(await sign(second, { line: "INT. ROOM" }, {}))).toBe(true);
  });

  it("migrates a legacy localStorage key pair into IndexedDB and strips the private key", async () => {
    const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    const legacy = {
      id: "legacy-device-id",
      name: "legacy-writer",
      publicKey: await crypto.subtle.exportKey("jwk", pair.publicKey),
      privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey),
    };
    localStorage.setItem(storageKey, JSON.stringify(legacy));

    const migrated = await loadIdentity({});
    expect(migrated.id).toBe("legacy-device-id");
    expect(migrated.name).toBe("legacy-writer");
    expect(migrated.publicKey).toEqual(legacy.publicKey);
    const remaining = JSON.parse(localStorage.getItem(storageKey) || "{}");
    expect(remaining).toEqual({ id: legacy.id, name: legacy.name, publicKey: legacy.publicKey });

    const entry = await sign(migrated, { text: "FADE OUT." }, {});
    expect(await verify(entry)).toBe(true);

    localStorage.clear();
    expect((await loadIdentity({})).id).toBe("legacy-device-id");
  });

  it("creates a fresh device when the legacy entry has no private key", async () => {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ id: "public-only", name: "public-only", publicKey: { kty: "OKP" } }),
    );

    const identity = await loadIdentity({});
    expect(identity.id).not.toBe("public-only");
    expect(identity.id).toHaveLength(22);
  });

  it("keeps the device in memory when IndexedDB is unavailable", async () => {
    vi.stubGlobal("indexedDB", undefined);

    const first = await loadIdentity({});
    const renamed = await renameIdentity(first, "  Night Draft  ", {});
    const again = await loadIdentity({});

    expect(renamed.name).toBe("Night Draft");
    expect(again.id).toBe(first.id);
    expect(again.name).toBe("Night Draft");
  });
});

describe("renameIdentity", () => {
  it("persists a trimmed name and re-signs the self-issued assertion", async () => {
    const identity = await loadIdentity({});
    const renamed = await renameIdentity(identity, "  Scene Partner  ", {});

    expect(renamed.id).toBe(identity.id);
    expect(renamed.name).toBe("Scene Partner");
    expect(renamed.identity?.fullName).toBe("Scene Partner");
    expect(renamed.identity?.assertion).not.toBe(identity.identity?.assertion);
    expect((await loadIdentity({})).name).toBe("Scene Partner");
    expect(await verify(await sign(renamed, { text: "BEAT." }, {}))).toBe(true);
  });

  it("keeps the current name when the new one is blank", async () => {
    const identity = await loadIdentity({});
    const renamed = await renameIdentity(identity, "   ", {});
    expect(renamed.name).toBe(identity.name);
  });
});

describe("authoritative identity", () => {
  it("binds an IdP assertion to the device key and verifies records signed with it", async () => {
    const { requests, jwksPath } = stubIdp();

    const identity = await loadIdentity(idpConfig);
    expect(identity.idp).toEqual({ status: "authoritative", csrfToken: "csrf-123" });
    expect(identity.name).toBe("Mara Okafor");
    expect(identity.identity).toMatchObject({
      subject: "user-42",
      fullName: "Mara Okafor",
      username: "mara",
      avatarUrl: "https://avatars.example/mara.png",
      profileUrl: "https://subscript.example/mara",
      issuer: location.origin,
      jwksUri: `${location.origin}${jwksPath}`,
      assurance: "authoritative",
    });

    const tokenRequest = requests.find((request) => request.url === tokenPath);
    expect(tokenRequest?.init?.method).toBe("POST");
    expect((tokenRequest?.init?.headers as Record<string, string>)["X-CSRF-Token"]).toBe(
      "csrf-123",
    );
    const body = JSON.parse(String(tokenRequest?.init?.body)) as TokenRequest;
    expect(body.device_jwk).toEqual(identity.publicKey);
    expect(body.nonce).toMatch(/^[\w-]{43}$/);

    const entry = await sign(
      identity,
      { text: "INT. STUDIO", createdAt: new Date().toISOString() },
      idpConfig,
    );
    expect(await verify(entry)).toBe(true);
    expect(requests.filter((request) => request.url === jwksPath)).toHaveLength(1);
  });

  it("omits optional profile fields the IdP did not supply", async () => {
    stubIdp({
      token: tokenWith({ preferred_username: 7, picture: undefined, profile: null }),
    });

    const identity = await loadIdentity(idpConfig);
    expect(identity.idp.status).toBe("authoritative");
    expect(identity.identity?.username).toBeUndefined();
    expect(identity.identity?.avatarUrl).toBeUndefined();
    expect(identity.identity?.profileUrl).toBeUndefined();
  });

  it("accepts a single-string audience", async () => {
    stubIdp({ token: tokenWith({ aud: "subscript-editor" }) });
    expect((await loadIdentity(idpConfig)).idp.status).toBe("authoritative");
  });

  it.each<[string, IdpOptions]>([
    ["configuration is unavailable", { configStatus: 503 }],
    ["token endpoint rejects the device", { tokenStatus: 401 }],
    ["token response has no assertion", { token: async () => undefined }],
    ["assertion is malformed", { token: async () => "only.two" }],
    [
      "assertion uses an unsupported algorithm",
      { token: tokenWith({}, undefined, { alg: "HS256" }) },
    ],
    ["assertion has no key id", { token: tokenWith({}, undefined, { kid: 5 }) }],
    ["signature is invalid", { token: tokenWith({}, () => impostor) }],
    ["issuer is wrong", { token: tokenWith({ iss: "https://evil.example" }) }],
    ["audience is wrong", { token: tokenWith({ aud: "someone-else" }) }],
    ["nonce does not match", { token: tokenWith({ nonce: "replayed-nonce" }) }],
    ["assertion has expired", { token: tokenWith({ exp: Math.floor(Date.now() / 1000) - 3600 }) }],
    [
      "assertion is issued in the future",
      { token: tokenWith({ iat: Math.floor(Date.now() / 1000) + 3600 }) },
    ],
    ["expiry is missing", { token: tokenWith({ exp: "tomorrow" }) }],
    [
      "assertion is not active yet",
      { token: tokenWith({ nbf: Math.floor(Date.now() / 1000) + 3600 }) },
    ],
    ["signing key id is unknown", { token: tokenWith({}, undefined, { kid: "rotated-away" }) }],
    ["JWKS endpoint fails", { jwksStatus: 500 }],
    ["JWKS body has no keys", { jwksBody: { keys: "none" } }],
    [
      "assertion is bound to another device key",
      { token: tokenWith({ cnf: { jwk: { kty: "OKP", crv: "Ed25519", x: "someone-else" } } }) },
    ],
    ["assertion has no device binding", { token: tokenWith({ cnf: undefined }) }],
    ["assertion has no subject", { token: tokenWith({ sub: 42 }) }],
    ["assertion has no name", { token: tokenWith({ name: undefined }) }],
  ])("falls back to a self-issued identity when the %s", async (_reason, options) => {
    stubIdp(options);
    expectProviderError(await loadIdentity(idpConfig));
  });

  it("retries a failed JWKS fetch instead of caching the failure", async () => {
    const { jwksPath } = stubIdp({ jwksStatus: 500 });
    expectProviderError(await loadIdentity(idpConfig));

    const { requests } = stubIdp({ jwksPath });
    expect((await loadIdentity(idpConfig)).idp.status).toBe("authoritative");
    expect(requests.map((request) => request.url)).toContain(jwksPath);
  });
});

describe("refresh before signing", () => {
  it("reuses an identity that is still valid", async () => {
    const { fetchStub } = stubIdp();
    const identity = await loadIdentity(idpConfig);
    const calls = fetchStub.mock.calls.length;

    await sign(identity, { text: "CUT TO:" }, idpConfig);
    expect(fetchStub.mock.calls.length).toBe(calls);
  });

  it("reloads an identity whose assertion is about to expire", async () => {
    const { fetchStub } = stubIdp();
    const identity = await loadIdentity(idpConfig);
    const staleAssertion = identity.identity?.assertion;
    identity.identity = { ...identity.identity!, expiresAt: Date.now() + 1000 };

    const entry = await sign(identity, { text: "SMASH CUT:" }, idpConfig);
    expect(fetchStub.mock.calls.some(([input]) => String(input).endsWith(tokenPath))).toBe(true);
    expect(identity.identity?.expiresAt).toBeGreaterThan(Date.now() + 60_000);
    expect(entry.author.identity?.assertion).not.toBe(staleAssertion);
    expect(await verify(entry)).toBe(true);
  });
});

describe("a provider that is slow to answer", () => {
  const expiring = (identity: DeviceIdentity, ms: number) => {
    identity.identity = { ...identity.identity!, expiresAt: Date.now() + ms };
    return identity;
  };

  it("opens with the provider's answer when it comes in time", async () => {
    stubIdp();
    const { identity, late } = await openIdentity(idpConfig);
    expect(identity.idp.status).toBe("authoritative");
    expect(late).toBeUndefined();
  });

  it("opens with the device identity and hands over the account once it answers", async () => {
    const { recover } = stubHangingIdp();
    const { identity, late } = await openIdentity(idpConfig);
    expect(identity.idp.status).toBe("pending");
    expect(identity.identity?.assurance).toBe("self-issued");
    expect(await verify(await sign(identity, { text: "BEAT." }, idpConfig))).toBe(true);

    recover();
    const account = await late!;
    expect(account.id).toBe(identity.id);
    expect(account.name).toBe("Mara Okafor");
    expect(account.idp.status).toBe("authoritative");
  });

  it("keeps the identity in use when switching scripts", async () => {
    stubIdp();
    const account = await loadIdentity(idpConfig);
    const { recover } = stubHangingIdp();
    const { identity, late } = await openIdentity(idpConfig, account);
    expect(identity).toBe(account);
    recover();
    await late;
  });

  it("gives up on a request that times out", async () => {
    const timeOut = controlTimeouts();
    stubHangingIdp();
    const { late } = await openIdentity(idpConfig);
    timeOut();
    expectProviderError(await late!);
  });

  it("renames the device meanwhile, and the late answer keeps the new name", async () => {
    const { recover } = stubHangingIdp({ authenticated: false });
    const { identity, late } = await openIdentity(idpConfig);
    const renamed = await renameIdentity(identity, "Night Draft", idpConfig);
    expect(renamed.name).toBe("Night Draft");

    recover();
    const answer = await late!;
    expect(answer.name).toBe("Night Draft");
    expect(answer.idp.status).toBe("signed-out");
  });

  it("signs with the old assertion until it expires, then as the device", async () => {
    stubIdp();
    const identity = await loadIdentity(idpConfig);
    const { fetchStub, recover } = stubHangingIdp();

    expiring(identity, 30_000);
    const before = await sign(identity, { text: "CUT TO:" }, idpConfig);
    expect(before.author.identity?.assurance).toBe("authoritative");

    expiring(identity, -1);
    const started = performance.now();
    const after = await sign(identity, { text: "SMASH CUT:" }, idpConfig);
    expect(after.author.identity?.assurance).toBe("self-issued");
    expect(await verify(after)).toBe(true);
    // The refresh is already under way, so this neither waits again nor asks again.
    expect(performance.now() - started).toBeLessThan(900);
    expect(fetchStub).toHaveBeenCalledTimes(1);

    recover();
    await vi.waitFor(() =>
      expect(identity.identity?.expiresAt).toBeGreaterThan(Date.now() + 60_000),
    );
    const refreshed = await sign(identity, { text: "FADE OUT." }, idpConfig);
    expect(refreshed.author.name).toBe("Mara Okafor");
  });
});

describe("verify", () => {
  const authoritativeEntry = async () => {
    stubIdp();
    const identity = await loadIdentity(idpConfig);
    const entry = await sign(
      identity,
      { text: "EXT. PIER", createdAt: new Date().toISOString() },
      idpConfig,
    );
    return { identity, entry };
  };

  it("rejects an author whose identity assertion was removed", async () => {
    const identity = await loadIdentity({});
    const entry = await sign(identity, { text: "V.O." }, {});
    expect(await verify({ ...entry, author: { ...entry.author, identity: undefined } })).toBe(
      false,
    );
  });

  it("rejects an authoritative record whose author was relabelled or downgraded", async () => {
    const { entry } = await authoritativeEntry();
    expect(await verify(entry)).toBe(true);
    expect(await verify({ ...entry, author: { ...entry.author, name: "Mallory" } })).toBe(false);
    expect(await verify({ ...entry, author: { ...entry.author, id: "fake" } })).toBe(false);
    expect(await verify({ ...entry, author: { ...entry.author, identity: undefined } })).toBe(
      false,
    );
  });

  it("rejects a record whose timestamp cannot be parsed", async () => {
    const identity = await loadIdentity({});
    const entry = await sign(identity, { text: "O.S.", createdAt: "not a date" }, {});
    expect(await verify(entry)).toBe(false);
  });

  it("rejects a self-issued assertion made for another device key", async () => {
    const mine = await loadIdentity({});
    await deleteDatabase();
    const theirs = await loadIdentity({});
    const entry = await sign(mine, { text: "BEAT." }, {});
    expect(await verify({ ...entry, author: { ...entry.author, identity: theirs.identity } })).toBe(
      false,
    );
  });

  it("rejects a self-issued assertion that expired before the record was signed", async () => {
    const identity = await loadIdentity({});
    const createdAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    expect(await verify(await sign(identity, { text: "LATER", createdAt }, {}))).toBe(false);
  });

  it("rejects an authoritative record signed after the assertion expired", async () => {
    const { identity } = await authoritativeEntry();
    const createdAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    expect(await verify(await sign(identity, { text: "LATER", createdAt }, idpConfig))).toBe(false);
  });

  it("rejects an authoritative assertion presented for a different subject", async () => {
    const { entry } = await authoritativeEntry();
    const forged: Signed<typeof entry.payload> = {
      ...entry,
      author: { ...entry.author, identity: { ...entry.author.identity!, subject: "user-99" } },
    };
    expect(await verify(forged)).toBe(false);
  });

  it("rejects an authoritative assertion when its signing keys cannot be loaded", async () => {
    const { entry } = await authoritativeEntry();
    stubIdp({ jwksStatus: 500 });
    const forged: Signed<typeof entry.payload> = {
      ...entry,
      author: {
        ...entry.author,
        identity: {
          ...entry.author.identity!,
          jwksUri: `${location.origin}/.well-known/missing-${jwksCounter}.json`,
        },
      },
    };
    expect(await verify(forged)).toBe(false);
  });

  it("falls back to the issuer's well-known JWKS when the assertion names none", async () => {
    const { entry } = await authoritativeEntry();
    const { requests } = stubIdp();
    const withoutJwksUri: Signed<typeof entry.payload> = {
      ...entry,
      author: { ...entry.author, identity: { ...entry.author.identity!, jwksUri: undefined } },
    };
    expect(await verify(withoutJwksUri)).toBe(true);
    expect(requests.map((request) => request.url)).toContain(
      "/.well-known/subscript-editor-jwks.json",
    );
  });

  it("rejects a record whose assertion is malformed", async () => {
    const { entry } = await authoritativeEntry();
    const broken: Signed<typeof entry.payload> = {
      ...entry,
      author: { ...entry.author, identity: { ...entry.author.identity!, assertion: "not-a-jwt" } },
    };
    expect(await verify(broken)).toBe(false);
  });
});

describe("checkSignature without the provider's current keys", () => {
  /** An entry signed with an account, in a page that is then reloaded. */
  const entryBeforeReload = async () => {
    const { jwksPath } = stubIdp();
    const identity = await loadIdentity(idpConfig);
    const entry = await sign(
      identity,
      { text: "EXT. PIER", createdAt: new Date().toISOString() },
      idpConfig,
    );
    return { entry, jwksPath };
  };

  /** Checks entries as a newly loaded page does, with no key set in memory. */
  const checkAfterReload = async (entry: Signed<unknown>) => {
    vi.resetModules();
    const { checkSignature } = await import("./identity_verify");
    return checkSignature(entry);
  };

  const withIdentity = <T>(entry: Signed<T>, changes: Claims): Signed<T> => ({
    ...entry,
    author: { ...entry.author, identity: { ...entry.author.identity!, ...changes } },
  });

  const unavailable: [string, () => Promise<IdpOptions>][] = [
    ["the key set fails to load", async () => ({ jwksStatus: 500 })],
    ["the key set is malformed", async () => ({ jwksBody: { keys: "none" } })],
    [
      "the key is no longer published",
      async () => ({ jwksBody: { keys: [(await createRsaSigner("newer-key")).publicJwk] } }),
    ],
  ];

  it.each(unavailable)("verifies with the remembered key when %s", async (_reason, options) => {
    const { entry, jwksPath } = await entryBeforeReload();
    stubIdp({ ...(await options()), jwksPath });
    expect(await checkAfterReload(entry)).toBe("verified");
  });

  it.each(unavailable)("is unchecked on a new device when %s", async (_reason, options) => {
    const { entry, jwksPath } = await entryBeforeReload();
    localStorage.clear();
    stubIdp({ ...(await options()), jwksPath });
    expect(await checkAfterReload(entry)).toBe("unchecked");

    stubIdp({ jwksPath });
    expect(await checkAfterReload(entry)).toBe("verified");
  });

  it("still fails tampered entries on a new device", async () => {
    const { entry, jwksPath } = await entryBeforeReload();
    localStorage.clear();
    stubIdp({ jwksStatus: 500, jwksPath });
    const tampered = { ...entry, payload: { ...entry.payload, text: "INT. PIER" } };
    expect(await checkAfterReload(tampered)).toBe("failed");
    expect(await checkAfterReload(withIdentity(entry, { subject: "user-99" }))).toBe("failed");
    expect(await checkAfterReload(withIdentity(entry, { issuer: "https://evil.example" }))).toBe(
      "failed",
    );
  });

  it("fails an assertion that the remembered key didn't sign", async () => {
    const { entry, jwksPath } = await entryBeforeReload();
    const { claims } = unpackJwt(entry.author.identity!.assertion);
    const forged = withIdentity(entry, { assertion: await signJwt(claims, impostor) });
    stubIdp({ jwksStatus: 500, jwksPath });
    expect(await checkAfterReload(forged)).toBe("failed");
    stubIdp({ jwksPath });
    expect(await checkAfterReload(forged)).toBe("failed");
  });

  it("doesn't use a remembered key for another key set", async () => {
    const { entry } = await entryBeforeReload();
    stubIdp({ jwksStatus: 500 });
    const elsewhere = withIdentity(entry, { jwksUri: "https://other.example/jwks.json" });
    expect(await checkAfterReload(elsewhere)).toBe("unchecked");
  });

  it("doesn't accept a new sign-in made with a remembered key that is no longer published", async () => {
    const { jwksPath } = await entryBeforeReload();
    stubIdp({ jwksPath, jwksBody: { keys: [] } });
    vi.resetModules();
    const reloaded = await import("./identity");
    expectProviderError(await reloaded.loadIdentity(idpConfig));
  });
});
