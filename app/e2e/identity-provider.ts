import { createSign, generateKeyPairSync, type JsonWebKey, type KeyObject } from "node:crypto";
import type { Page, Route } from "@playwright/test";

/** An RSA key the provider signs assertions with, and the `kid` it is published under. */
export type SigningKey = { kid: string; privateKey: KeyObject; publicJwk: JsonWebKey };

export function createSigningKey(kid: string): SigningKey {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return { kid, privateKey, publicJwk: publicKey.export({ format: "jwk" }) };
}

/** The body of a JWKS endpoint that publishes `keys`. */
export const jwks = (keys: SigningKey[]) => ({
  keys: keys.map(({ kid, publicJwk }) => ({ ...publicJwk, kid, alg: "RS256", use: "sig" })),
});

/** Signs an RS256 JWT, as an identity provider's token endpoint does. */
export function signAssertion(key: SigningKey, claims: Record<string, unknown>) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = `${encode({ alg: "RS256", typ: "JWT", kid: key.kid })}.${encode(claims)}`;
  return `${input}.${createSign("RSA-SHA256").update(input).sign(key.privateKey, "base64url")}`;
}

/**
 * A stand-in for the identity provider the Subscript build uses by default
 * (`/write/identity/config`). `attach` answers its config, token, JWKS and sign-in endpoints for a
 * page, so no request reaches a real provider. Change the fields at any time, such as to sign the
 * writer in or rotate keys; the next request sees them.
 */
export class StubProvider {
  authenticated = true;
  /** How the provider answers: normally, with a connection error, or never. */
  network: "up" | "unreachable" | "hanging" = "up";
  tokenStatus = 200;
  /** How long the token endpoint takes to answer, in milliseconds. */
  tokenDelayMs = 0;
  /** The issuer, used both in the config and as the `iss` claim. */
  issuer = "https://idp.test";
  audience = "subscript-editor";
  tokenLifetimeSeconds = 3600;
  account: { sub: string; name: string; preferred_username?: string; profile?: string } = {
    sub: "account-1",
    name: "Mara Okafor",
    preferred_username: "mara",
    profile: "https://idp.test/people/mara",
  };
  signingKey = createSigningKey("k1");
  publishedKeys = [this.signingKey];
  /** Assertions handed out so far. */
  issuedTokens = 0;
  /** The URL and body of every request, joined, including sign-in page loads. */
  readonly requests: string[] = [];
  private held: Route[] = [];

  async attach(page: Page) {
    await page.route("**/write/identity/*", (route) => this.answer(route));
    await page.route("**/users/sign_in*", (route) => {
      this.record(route);
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Provider sign-in</title><h1>Sign in</h1>",
      });
    });
  }

  /** The claims of an assertion that binds the account to a device's public key. */
  claimsFor(deviceJwk: unknown, nonce?: string) {
    const now = Math.floor(Date.now() / 1000);
    return {
      ...this.account,
      iss: this.issuer,
      aud: this.audience,
      iat: now,
      nbf: now,
      exp: now + this.tokenLifetimeSeconds,
      nonce,
      cnf: { jwk: deviceJwk },
    };
  }

  private record(route: Route) {
    const request = route.request();
    this.requests.push(`${request.url()} ${request.postData() ?? ""}`);
  }

  private async answer(route: Route) {
    this.record(route);
    if (this.network === "unreachable") return route.abort("connectionrefused");
    if (this.network === "hanging") {
      this.held.push(route);
      return;
    }
    return this.respond(route);
  }

  /** Answers the requests left hanging, and any later ones, normally. */
  async recover() {
    this.network = "up";
    await Promise.all(this.held.splice(0).map((route) => this.respond(route)));
  }

  private respond(route: Route) {
    switch (new URL(route.request().url()).pathname) {
      case "/write/identity/config":
        return route.fulfill({
          json: {
            issuer: this.issuer,
            audience: this.audience,
            token_endpoint: "/write/identity/token",
            jwks_uri: "/write/identity/jwks",
            sign_in_endpoint: "/users/sign_in",
            csrf_token: "csrf-e2e-token",
            authenticated: this.authenticated,
          },
        });
      case "/write/identity/token":
        return this.answerToken(route);
      case "/write/identity/jwks":
        return route.fulfill({ json: jwks(this.publishedKeys) });
      default:
        return route.fulfill({ status: 404 });
    }
  }

  private async answerToken(route: Route) {
    if (this.tokenDelayMs) await new Promise((resolve) => setTimeout(resolve, this.tokenDelayMs));
    if (this.tokenStatus !== 200) return route.fulfill({ status: this.tokenStatus });
    const { device_jwk, nonce } = route.request().postDataJSON();
    this.issuedTokens += 1;
    return route.fulfill({
      json: { token: signAssertion(this.signingKey, this.claimsFor(device_jwk, nonce)) },
    });
  }
}
