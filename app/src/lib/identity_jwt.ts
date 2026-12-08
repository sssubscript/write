import { asArrayBuffer, base64ToBytes, parseJsonBase64 } from "./identity_encoding";

export type IdpConfiguration = {
  issuer: string;
  audience: string;
  token_endpoint: string;
  jwks_uri: string;
  sign_in_endpoint?: string;
  csrf_token?: string;
  authenticated?: boolean;
};

type JwtParts = {
  header: Record<string, unknown>;
  claims: Record<string, unknown>;
  signingInput: string;
  signature: Uint8Array;
};

type SigningJwk = JsonWebKey & { kid?: string };

const jwksCache = new Map<string, Promise<SigningJwk[]>>();
const jwksReloads = new Map<string, Promise<SigningJwk[]>>();
/** When the key set was last fetched again for a key it lacked, by key set URL and `kid`. */
const missingKeyReloads = new Map<string, number>();
const missingKeyRetryMs = 60_000;

export const trustedIdpUrl = (value: string, origin = location.origin) => {
  const url = new URL(value, origin);
  const sameOrigin = url.origin === origin && ["http:", "https:"].includes(url.protocol);
  const localDevelopmentProvider =
    import.meta.env.DEV &&
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !sameOrigin && !localDevelopmentProvider)
    throw new Error("Identity provider endpoints must use HTTPS.");
  return url.toString();
};

export const unpackJwt = (token: string): JwtParts => {
  const [header, claims, signature, ...rest] = token.split(".");
  if (!header || !claims || !signature || rest.length)
    throw new Error("Malformed identity assertion.");
  return {
    header: parseJsonBase64(header),
    claims: parseJsonBase64(claims),
    signingInput: `${header}.${claims}`,
    signature: base64ToBytes(signature),
  };
};

export const verifyJwt = async (
  token: string,
  configuration: Pick<IdpConfiguration, "issuer" | "audience" | "jwks_uri">,
  nonce?: string,
  at?: number,
) => {
  const parts = unpackJwt(token);
  if (parts.header.alg !== "RS256" || typeof parts.header.kid !== "string")
    throw new Error("Unsupported identity assertion.");
  // Only a token Write has just requested comes with a nonce to check.
  const jwk = await signingKey(configuration.jwks_uri, parts.header.kid, nonce !== undefined);
  if (!jwk) throw new Error("Identity signing key was not found.");
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    asArrayBuffer(parts.signature),
    new TextEncoder().encode(parts.signingInput),
  );
  if (!valid) throw new Error("Identity assertion signature is invalid.");
  validateClaims(parts.claims, configuration, nonce, at);
  return parts.claims;
};

export const validateClaims = (
  claims: Record<string, unknown>,
  configuration: Pick<IdpConfiguration, "issuer" | "audience">,
  nonce?: string,
  at = Date.now(),
) => {
  const instant = Math.floor(at / 1000);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== configuration.issuer || !audience.includes(configuration.audience))
    throw new Error("Identity assertion audience is invalid.");
  if (
    typeof claims.exp !== "number" ||
    typeof claims.iat !== "number" ||
    claims.exp < instant - 60 ||
    claims.iat > instant + 60
  )
    throw new Error("Identity assertion is outside its validity window.");
  if (typeof claims.nbf === "number" && claims.nbf > instant + 60)
    throw new Error("Identity assertion is not active yet.");
  if (nonce && claims.nonce !== nonce) throw new Error("Identity assertion nonce does not match.");
};

const fetchJwks = async (trustedUri: string) => {
  const response = await fetch(trustedUri, { cache: "no-store" });
  if (!response.ok) throw new Error("Identity signing keys are unavailable.");
  const body = (await response.json()) as { keys?: JsonWebKey[] };
  if (!Array.isArray(body.keys)) throw new Error("Identity signing keys are invalid.");
  return body.keys as SigningJwk[];
};

const loadJwks = (trustedUri: string): Promise<SigningJwk[]> => {
  const cached = jwksCache.get(trustedUri);
  if (cached) return cached;
  const loading = fetchJwks(trustedUri).catch((error) => {
    jwksCache.delete(trustedUri);
    throw error;
  });
  jwksCache.set(trustedUri, loading);
  return loading;
};

/** Fetches the keys again. Callers share one request, and the cached keys stay if it fails. */
const reloadJwks = (trustedUri: string): Promise<SigningJwk[]> => {
  const pending = jwksReloads.get(trustedUri);
  if (pending) return pending;
  const reloading = fetchJwks(trustedUri)
    .then((keys) => {
      jwksCache.set(trustedUri, Promise.resolve(keys));
      return keys;
    })
    .finally(() => jwksReloads.delete(trustedUri));
  jwksReloads.set(trustedUri, reloading);
  return reloading;
};

const findKey = (keys: SigningJwk[], kid: string) =>
  keys.find((key) => key.kid === kid && key.kty === "RSA");

/**
 * The provider's key named `kid`. A key missing from the cached set may have been published since,
 * so the set is fetched again: always for a newly issued token, and at most once a minute per key
 * for entries, because every audit checks entries whose key was retired.
 */
const signingKey = async (uri: string, kid: string, newlyIssued: boolean) => {
  const trustedUri = trustedIdpUrl(uri);
  const wasCached = jwksCache.has(trustedUri);
  const held = findKey(await loadJwks(trustedUri), kid);
  if (held || !wasCached) return held;
  // An entry checked during a reload waits for it, whatever the limit below says.
  const pending = jwksReloads.get(trustedUri);
  if (pending && !newlyIssued) return findKey(await pending, kid);
  const missingKey = JSON.stringify([trustedUri, kid]);
  const lastReload = missingKeyReloads.get(missingKey) ?? Number.NEGATIVE_INFINITY;
  if (!newlyIssued && Date.now() - lastReload < missingKeyRetryMs) return undefined;
  missingKeyReloads.set(missingKey, Date.now());
  return findKey(await reloadJwks(trustedUri), kid);
};
