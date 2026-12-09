import type { WriteConfig } from "./config";
import {
  asArrayBuffer,
  base64ToBytes,
  canonical,
  legacyCanonical,
  samePublicJwk,
} from "./identity_encoding";
import {
  defaultAudience,
  isStoredAssertionSigned,
  SigningKeyUnavailableError,
  unpackJwt,
  validateClaims,
} from "./identity_jwt";
import { configuredProvider } from "./identity_provider";
import type { Author, Signed } from "./identity_types";
import type { TrustedProvider } from "./trusted_provider";

// The identity assertion is signed by the device (self-issued) or the identity provider, so its
// claims fix the author's display name, and for a self-issued assertion the device id as well.
const claimsNameAuthor = (claims: Record<string, unknown>, author: Author) =>
  claims.name === author.name && author.identity?.fullName === author.name;

type Identity = NonNullable<Author["identity"]>;
type IdentifiedAuthor = Author & { identity: Identity };
type VerifyConfig = Pick<WriteConfig, "idpConfigUrl">;
type JwtParts = ReturnType<typeof unpackJwt>;

/** A self-issued assertion must be signed with EdDSA by the entry's own device key. */
const selfIssuedHeaderMatches = (parts: JwtParts, author: IdentifiedAuthor) =>
  parts.header.alg === "EdDSA" && samePublicJwk(parts.header.jwk as JsonWebKey, author.publicKey);

/** Its claims fix the author's name and device id. */
const selfIssuedClaimsMatch = (parts: JwtParts, author: IdentifiedAuthor) =>
  claimsNameAuthor(parts.claims, author) &&
  parts.claims.sub === `urn:subscript:device:${author.id}`;

const verifySelfIssued = async (parts: JwtParts, author: IdentifiedAuthor, signedAt: number) => {
  if (!selfIssuedHeaderMatches(parts, author) || !selfIssuedClaimsMatch(parts, author))
    return false;
  validateClaims(
    parts.claims,
    { issuer: author.identity.issuer, audience: defaultAudience },
    undefined,
    signedAt,
  );
  const key = await crypto.subtle.importKey("jwk", author.publicKey, { name: "Ed25519" }, false, [
    "verify",
  ]);
  return crypto.subtle.verify(
    { name: "Ed25519" },
    key,
    asArrayBuffer(parts.signature),
    new TextEncoder().encode(parts.signingInput),
  );
};

/** A provider assertion must bind the entry's device key (`cnf`) to the author's subject and name. */
const providerClaimsBindAuthor = (claims: Record<string, unknown>, author: IdentifiedAuthor) => {
  const binding = claims.cnf as { jwk?: JsonWebKey } | undefined;
  if (!binding?.jwk || !samePublicJwk(binding.jwk, author.publicKey)) return false;
  return claims.sub === author.identity.subject && claimsNameAuthor(claims, author);
};

/**
 * The issuer, its keys and its audience come from the configured provider. An entry names an issuer
 * and keys too, but whoever wrote it could have named any issuer together with keys of their own.
 */
const verifyProviderIssued = async (
  parts: JwtParts,
  author: IdentifiedAuthor,
  signedAt: number,
  config: VerifyConfig,
) => {
  const { issuer } = author.identity;
  let provider: TrustedProvider | undefined;
  let unavailable: SigningKeyUnavailableError | undefined;
  try {
    provider = await configuredProvider(config);
  } catch (error) {
    if (!(error instanceof SigningKeyUnavailableError)) throw error;
    unavailable = error;
  }
  // Checked before the signature, so a mismatch is a failure even when the keys are unavailable.
  // Without the provider, the audience can't be judged, so only the rest is.
  const audience = provider ? acceptedAudiences(provider) : claimedAudiences(parts);
  validateClaims(parts.claims, { issuer, audience }, undefined, signedAt);
  if (!providerClaimsBindAuthor(parts.claims, author)) return false;
  if (!provider) throw unavailable;
  if (issuer !== provider.issuer)
    throw new SigningKeyUnavailableError("The entry's issuer is not the configured provider.");
  return isStoredAssertionSigned(parts, provider.jwksUri);
};

/**
 * The configured audience, plus the default so that entries signed before a provider changed its
 * audience still verify.
 */
const acceptedAudiences = (provider: TrustedProvider) =>
  provider.audience ? [provider.audience, defaultAudience] : [defaultAudience];

const claimedAudiences = ({ claims }: JwtParts) =>
  (Array.isArray(claims.aud) ? claims.aud : [claims.aud]).filter(
    (value): value is string => typeof value === "string",
  );

const verifyIdentity = async (author: Author, at: string | undefined, config: VerifyConfig) => {
  // Every entry the editor signs carries an identity assertion; one without it was stripped.
  if (!author.identity) return false;
  const identified = author as IdentifiedAuthor;
  const parts = unpackJwt(author.identity.assertion);
  const signedAt = at ? Date.parse(at) : Date.now();
  if (Number.isNaN(signedAt)) return false;
  return author.identity.assurance === "self-issued"
    ? verifySelfIssued(parts, identified, signedAt)
    : verifyProviderIssued(parts, identified, signedAt, config);
};

const noteTextFields = ["paragraphId", "quote", "body", "kind"] as const;

const looksLikeNote = (value: Record<string, unknown>) =>
  noteTextFields.every((field) => typeof value[field] === "string") && value.kind !== "replace";

/**
 * Before #174, notes other than replacements were signed with `"replacement":undefined`, which a
 * JSON round trip drops. Puts that key back on every such note so the legacy bytes can be rebuilt.
 */
const withLegacyReplacement = (value: unknown): unknown => {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(withLegacyReplacement);
  const record = Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
      key,
      withLegacyReplacement(entry),
    ]),
  );
  if (looksLikeNote(record) && !("replacement" in record)) record.replacement = undefined;
  return record;
};

/** Every byte form this entry may have been signed as, newest first and without repeats. */
const signedForms = <T>(entry: Signed<T>) => {
  const { id, name } = entry.author;
  const messages = [{ author: { id, name }, payload: entry.payload }, entry.payload];
  return [
    ...new Set(
      messages.flatMap((message) => [
        canonical(message),
        legacyCanonical(message),
        legacyCanonical(withLegacyReplacement(message)),
      ]),
    ),
  ];
};

/**
 * `unchecked` means there is no trusted key to check the entry with: the provider's key is
 * unavailable, or the entry names a provider other than the configured one.
 */
export type SignatureStatus = "verified" | "failed" | "unchecked";

export async function checkSignature<T>(
  entry: Signed<T>,
  config: VerifyConfig,
): Promise<SignatureStatus> {
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      entry.author.publicKey,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const signature = asArrayBuffer(base64ToBytes(entry.signature));
    // Entries signed before the author block was covered (#175) were signed over the payload
    // alone; their name and id are then held to the identity assertion's signed claims.
    let deviceValid = false;
    for (const form of signedForms(entry)) {
      deviceValid = await crypto.subtle.verify(
        { name: "Ed25519" },
        key,
        signature,
        new TextEncoder().encode(form),
      );
      if (deviceValid) break;
    }
    if (!deviceValid) return "failed";
    const createdAt =
      "createdAt" in (entry.payload as object)
        ? String((entry.payload as { createdAt?: string }).createdAt)
        : undefined;
    return (await verifyIdentity(entry.author, createdAt, config)) ? "verified" : "failed";
  } catch (error) {
    return error instanceof SigningKeyUnavailableError ? "unchecked" : "failed";
  }
}

/** Without a `config` that names a provider, only entries signed as a local device verify. */
export const verify = async <T>(entry: Signed<T>, config: VerifyConfig = {}) =>
  (await checkSignature(entry, config)) === "verified";
