import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WriteConfig } from "./config";
import {
  digest,
  insecureContextMessage,
  loadIdentity,
  samePublicJwk,
  sign,
  trustedIdpUrl,
  verify,
} from "./identity";
import { bytesToBase64, canonical } from "./identity_encoding";

const idpConfig: Pick<WriteConfig, "idpConfigUrl"> = { idpConfigUrl: "/write/identity/config" };

describe("signed authorship", () => {
  beforeEach(() => {
    localStorage.clear();
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          issuer: location.origin,
          audience: "subscript-editor",
          token_endpoint: "/write/identity/token",
          jwks_uri: "/.well-known/subscript-editor-jwks.json",
          csrf_token: "editor-csrf-token",
          authenticated: false,
        }),
      );
  });

  it("creates a persistent device identity and verifies its signed records", async () => {
    const identity = await loadIdentity(idpConfig);
    const entry = await sign(identity, { kind: "edit", text: "FADE IN:" }, idpConfig);

    expect((await loadIdentity(idpConfig)).id).toBe(identity.id);
    expect(identity.identity?.assurance).toBe("self-issued");
    expect(identity.idp.status).toBe("signed-out");
    expect(identity.idp.csrfToken).toBe("editor-csrf-token");
    expect(entry.author.identity?.assertion).toContain(".");
    expect(localStorage.getItem("subscript.editor.identity.v1") || "").not.toContain("privateKey");
    expect(await verify(entry)).toBe(true);
    expect(await verify({ ...entry, payload: { ...entry.payload, text: "CUT TO:" } })).toBe(false);
  });

  it("fails verification when a signed entry's author is relabelled or its identity removed", async () => {
    const identity = await loadIdentity(idpConfig);
    const entry = await sign(identity, { kind: "note", text: "Tighten this." }, idpConfig);

    expect(await verify(entry)).toBe(true);
    expect(await verify({ ...entry, author: { ...entry.author, name: "Mallory" } })).toBe(false);
    expect(await verify({ ...entry, author: { ...entry.author, id: "fake" } })).toBe(false);
    expect(await verify({ ...entry, author: { ...entry.author, identity: undefined } })).toBe(
      false,
    );
  });

  it("still verifies payload-only legacy signatures but holds their author to the assertion", async () => {
    const identity = await loadIdentity(idpConfig);
    const payload = { kind: "edit", text: "INT. KITCHEN - NIGHT" };
    const signature = await crypto.subtle.sign(
      { name: "Ed25519" },
      identity.privateKey,
      new TextEncoder().encode(canonical(payload)),
    );
    const legacy = {
      payload,
      author: {
        id: identity.id,
        name: identity.name,
        publicKey: identity.publicKey,
        identity: identity.identity,
      },
      signature: bytesToBase64(signature),
      algorithm: "Ed25519" as const,
    };

    expect(await verify(legacy)).toBe(true);
    expect(await verify({ ...legacy, author: { ...legacy.author, name: "Mallory" } })).toBe(false);
    expect(await verify({ ...legacy, author: { ...legacy.author, id: "fake" } })).toBe(false);
    expect(await verify({ ...legacy, author: { ...legacy.author, identity: undefined } })).toBe(
      false,
    );
  });

  it("uses the configured well-known sign-in endpoint for a signed-out provider", async () => {
    const fetchImplementation = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          issuer: location.origin,
          audience: "subscript-editor",
          token_endpoint: "/write/identity/token",
          jwks_uri: "/.well-known/subscript-editor-jwks.json",
          sign_in_endpoint: "/.well-known/subscript-editor-sign-in",
          authenticated: false,
        }),
      );

    try {
      const identity = await loadIdentity(idpConfig);
      expect(identity.idp.signInUrl).toBe(
        `${location.origin}/.well-known/subscript-editor-sign-in?return_to=%2Fwrite`,
      );
    } finally {
      globalThis.fetch = fetchImplementation;
    }
  });

  it("explains the secure-context requirement when Web Crypto is unavailable", async () => {
    // Browsers leave crypto.subtle undefined on plain-http origins other than localhost.
    const subtle = vi.spyOn(globalThis.crypto, "subtle", "get").mockReturnValue(undefined as never);
    try {
      await expect(loadIdentity(idpConfig)).rejects.toThrow(insecureContextMessage);
    } finally {
      subtle.mockRestore();
    }
  });

  it("hashes canonical object content independent of key order", async () => {
    expect(await digest({ scene: 2, author: "Mara" })).toBe(
      await digest({ author: "Mara", scene: 2 }),
    );
  });

  it("labels a failed provider handoff instead of silently presenting it as signed out", async () => {
    const fetchImplementation = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error("provider offline");
    };

    try {
      const identity = await loadIdentity(idpConfig);
      expect(identity.identity?.assurance).toBe("self-issued");
      expect(identity.idp.status).toBe("error");
      expect(identity.idp.message).toContain("could not verify");
    } finally {
      globalThis.fetch = fetchImplementation;
    }
  });

  it("skips the identity provider entirely when Subscript integration is disabled", async () => {
    let fetchCalled = false;
    const fetchImplementation = globalThis.fetch;
    globalThis.fetch = async () => {
      fetchCalled = true;
      throw new Error("should not be called");
    };

    try {
      const identity = await loadIdentity({});
      expect(fetchCalled).toBe(false);
      expect(identity.identity?.assurance).toBe("self-issued");
      expect(identity.idp.status).toBe("signed-out");
      expect(identity.idp.signInUrl).toBeUndefined();
    } finally {
      globalThis.fetch = fetchImplementation;
    }
  });

  it("allows loopback HTTP providers only in development", () => {
    expect(trustedIdpUrl("http://localhost:4000/idp", "https://editor.example")).toBe(
      "http://localhost:4000/idp",
    );
    expect(() => trustedIdpUrl("http://identity.example/idp", "https://editor.example")).toThrow(
      "must use HTTPS",
    );
  });

  it("binds an IDP assertion to public key material rather than export metadata", () => {
    const boundKey = { crv: "Ed25519", kty: "OKP", x: "device-public-key" };
    const browserExport = {
      ...boundKey,
      alg: "Ed25519",
      ext: true,
      key_ops: ["verify"],
    } as JsonWebKey;

    expect(samePublicJwk(boundKey, browserExport)).toBe(true);
    expect(samePublicJwk(boundKey, { ...boundKey, x: "another-device" })).toBe(false);
  });
});
