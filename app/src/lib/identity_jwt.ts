import { asArrayBuffer, base64ToBytes, parseJsonBase64 } from "./identity_encoding";
import { rememberedKeys, rememberKey, type SigningJwk } from "./provider_keys";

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

/** The key an assertion names can't be had, so its signature is neither valid nor invalid. */
export class SigningKeyUnavailableError extends Error {}

/** How long one request to the identity provider may take before it counts as failed. */
export const PROVIDER_TIMEOUT_MS = 10_000;

const jwksCache = new Map<string, Promise<SigningJwk[]>>();
const jwksReloads = new Map<string, Promise<SigningJwk[]>>();
/** When a newly fetched key set last lacked a key, by key set URL and `kid`. */
const missingKeys = new Map<string, number>();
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

const signingKeyId = ({ header }: JwtParts) => {
  if (header.alg !== "RS256" || typeof header.kid !== "string")
    throw new Error("Unsupported identity assertion.");
  return header.kid;
};

const isSignedWith = async (parts: JwtParts, jwk: SigningJwk) => {
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    asArrayBuffer(parts.signature),
    new TextEncoder().encode(parts.signingInput),
  );
};

/** Checks the signature with the key the provider publishes now, and remembers a key that fits. */
const isSignedWithPublishedKey = async (
  parts: JwtParts,
  jwksUri: string,
  { newlyIssued }: { newlyIssued: boolean },
) => {
  const jwk = await publishedKey(trustedIdpUrl(jwksUri), signingKeyId(parts), newlyIssued);
  if (!jwk) throw new SigningKeyUnavailableError("Identity signing key was not found.");
  const valid = await isSignedWith(parts, jwk);
  if (valid) rememberKey(trustedIdpUrl(jwksUri), jwk);
  return valid;
};

/**
 * Checks the signature of an assertion stored with an entry. Unlike a new sign-in, it may have been
 * made with a key the provider has since retired, so keys this device has used before count too.
 * Throws `SigningKeyUnavailableError` when there is no key to check it with.
 */
export const isStoredAssertionSigned = async (parts: JwtParts, jwksUri: string) => {
  const known = rememberedKeys(trustedIdpUrl(jwksUri), signingKeyId(parts));
  for (const jwk of known) if (await isSignedWith(parts, jwk)) return true;
  try {
    return await isSignedWithPublishedKey(parts, jwksUri, { newlyIssued: false });
  } catch (error) {
    // The named key is known and doesn't fit, so the signature is wrong even without the provider.
    if (known.length && error instanceof SigningKeyUnavailableError) return false;
    throw error;
  }
};

/** Verifies an assertion the provider has just issued. */
export const verifyJwt = async (
  token: string,
  configuration: Pick<IdpConfiguration, "issuer" | "audience" | "jwks_uri">,
  nonce?: string,
) => {
  const parts = unpackJwt(token);
  if (!(await isSignedWithPublishedKey(parts, configuration.jwks_uri, { newlyIssued: true })))
    throw new Error("Identity assertion signature is invalid.");
  validateClaims(parts.claims, configuration, nonce);
  return parts.claims;
};

/** The audience of identity assertions the editor issues itself, and the usual one for providers. */
export const defaultAudience = "subscript-editor";

/** Drops one trailing slash, which providers may or may not include in their issuer. */
export const normalizeIssuer = (issuer: string) => issuer.replace(/\/$/, "");

const isIssuedBy = (claims: Record<string, unknown>, issuer: string) =>
  typeof claims.iss === "string" && normalizeIssuer(claims.iss) === normalizeIssuer(issuer);

/** What an assertion is checked against. With several audiences, it needs to name one of them. */
type ExpectedClaims = { issuer: string; audience: string | string[] };

export const validateClaims = (
  claims: Record<string, unknown>,
  configuration: ExpectedClaims,
  nonce?: string,
  at = Date.now(),
) => {
  const instant = Math.floor(at / 1000);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const accepted = [configuration.audience].flat();
  if (
    !isIssuedBy(claims, configuration.issuer) ||
    !accepted.some((expected) => audience.includes(expected))
  )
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

const fetchJwks = async (uri: string): Promise<SigningJwk[]> => {
  try {
    const response = await fetch(uri, {
      cache: "no-store",
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`The key set answered ${response.status}.`);
    const body = (await response.json()) as { keys?: SigningJwk[] };
    if (!Array.isArray(body.keys)) throw new Error("The key set has no keys.");
    return body.keys;
  } catch (cause) {
    throw new SigningKeyUnavailableError("Identity signing keys are unavailable.", { cause });
  }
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
const publishedKey = async (trustedUri: string, kid: string, newlyIssued: boolean) => {
  const wasCached = jwksCache.has(trustedUri);
  const held = findKey(await loadJwks(trustedUri), kid);
  if (held || !wasCached) return held;
  const missingKey = JSON.stringify([trustedUri, kid]);
  const missingSince = missingKeys.get(missingKey) ?? Number.NEGATIVE_INFINITY;
  if (!newlyIssued && Date.now() - missingSince < missingKeyRetryMs) return undefined;
  const published = findKey(await reloadJwks(trustedUri), kid);
  if (!published) missingKeys.set(missingKey, Date.now());
  return published;
};
