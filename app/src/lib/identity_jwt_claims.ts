const localHostnames = ["localhost", "127.0.0.1", "[::1]"];

const isSameOriginWebUrl = (url: URL, origin: string) =>
  url.origin === origin && ["http:", "https:"].includes(url.protocol);

const isLocalDevelopmentProvider = (url: URL) =>
  import.meta.env.DEV && url.protocol === "http:" && localHostnames.includes(url.hostname);

export const trustedIdpUrl = (value: string, origin = location.origin) => {
  const url = new URL(value, origin);
  if (
    url.protocol !== "https:" &&
    !isSameOriginWebUrl(url, origin) &&
    !isLocalDevelopmentProvider(url)
  )
    throw new Error("Identity provider endpoints must use HTTPS.");
  return url.toString();
};

/** The audience of identity assertions the editor issues itself, and the usual one for providers. */
export const defaultAudience = "subscript-editor";

/** Drops one trailing slash, which providers may or may not include in their issuer. */
export const normalizeIssuer = (issuer: string) => issuer.replace(/\/$/, "");

type Claims = Record<string, unknown>;

/** What an assertion is checked against. With several audiences, it needs to name one of them. */
type ExpectedClaims = { issuer: string; audience: string | string[] };

/** Leeway, in seconds, for clocks that disagree. */
const clockSkew = 60;

const isIssuedBy = (claims: Claims, issuer: string) =>
  typeof claims.iss === "string" && normalizeIssuer(claims.iss) === normalizeIssuer(issuer);

const namesAcceptedAudience = (claims: Claims, expected: ExpectedClaims["audience"]) => {
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  return [expected].flat().some((accepted) => audience.includes(accepted));
};

const isWithinValidityWindow = (claims: Claims, instant: number) =>
  typeof claims.exp === "number" &&
  typeof claims.iat === "number" &&
  !(claims.exp < instant - clockSkew || claims.iat > instant + clockSkew);

const isActive = (claims: Claims, instant: number) =>
  !(typeof claims.nbf === "number" && claims.nbf > instant + clockSkew);

type ClaimCheck = {
  passes: (claims: Claims, expected: ExpectedClaims, instant: number, nonce?: string) => boolean;
  message: string;
};

/** Checked in order; the first that fails names the error. */
const claimChecks: ClaimCheck[] = [
  {
    passes: (claims, expected) =>
      isIssuedBy(claims, expected.issuer) && namesAcceptedAudience(claims, expected.audience),
    message: "Identity assertion audience is invalid.",
  },
  {
    passes: (claims, _expected, instant) => isWithinValidityWindow(claims, instant),
    message: "Identity assertion is outside its validity window.",
  },
  {
    passes: (claims, _expected, instant) => isActive(claims, instant),
    message: "Identity assertion is not active yet.",
  },
  {
    passes: (claims, _expected, _instant, nonce) => !nonce || claims.nonce === nonce,
    message: "Identity assertion nonce does not match.",
  },
];

export const validateClaims = (
  claims: Claims,
  configuration: ExpectedClaims,
  nonce?: string,
  at = Date.now(),
) => {
  const instant = Math.floor(at / 1000);
  const failed = claimChecks.find((check) => !check.passes(claims, configuration, instant, nonce));
  if (failed) throw new Error(failed.message);
};
