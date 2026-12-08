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

/** What an assertion is checked against. With several audiences, it needs to name one of them. */
type ExpectedClaims = { issuer: string; audience: string | string[] };

type JwtParts = {
  header: Record<string, unknown>;
  claims: Record<string, unknown>;
  signingInput: string;
  signature: Uint8Array;
};

type SigningJwk = JsonWebKey & { kid?: string };

/** The audience of identity assertions the editor issues itself, and the usual one for providers. */
export const defaultAudience = "subscript-editor";

// Audiences from provider configs this page loaded, by issuer. Entries don't record an audience,
// and one they named themselves couldn't be trusted.
const configuredAudiences = new Map<string, string>();

export const rememberAudience = ({
  issuer,
  audience,
}: Pick<IdpConfiguration, "issuer" | "audience">) => {
  configuredAudiences.set(issuer, audience);
};

/**
 * The audiences accepted in an issuer's signed entries. The default stays accepted so that entries
 * signed before a provider changed its audience still verify.
 */
export const acceptedAudiences = (issuer: string) => {
  const configured = configuredAudiences.get(issuer);
  return configured ? [configured, defaultAudience] : [defaultAudience];
};

const jwksCache = new Map<string, Promise<SigningJwk[]>>();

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
  configuration: ExpectedClaims & Pick<IdpConfiguration, "jwks_uri">,
  nonce?: string,
  at?: number,
) => {
  const parts = unpackJwt(token);
  if (parts.header.alg !== "RS256" || typeof parts.header.kid !== "string")
    throw new Error("Unsupported identity assertion.");
  const keys = await loadJwks(configuration.jwks_uri);
  const jwk = keys.find((key) => key.kid === parts.header.kid && key.kty === "RSA");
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
  configuration: ExpectedClaims,
  nonce?: string,
  at = Date.now(),
) => {
  const instant = Math.floor(at / 1000);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const accepted = [configuration.audience].flat();
  if (
    claims.iss !== configuration.issuer ||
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

const loadJwks = (uri: string): Promise<SigningJwk[]> => {
  const trustedUri = trustedIdpUrl(uri);
  if (!jwksCache.has(trustedUri)) {
    jwksCache.set(
      trustedUri,
      fetch(trustedUri, { cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) throw new Error("Identity signing keys are unavailable.");
          const body = (await response.json()) as { keys?: JsonWebKey[] };
          if (!Array.isArray(body.keys)) throw new Error("Identity signing keys are invalid.");
          return body.keys as SigningJwk[];
        })
        .catch((error) => {
          jwksCache.delete(trustedUri);
          throw error;
        }),
    );
  }
  return jwksCache.get(trustedUri)!;
};
