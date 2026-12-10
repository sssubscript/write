import { asArrayBuffer, base64ToBytes, samePublicJwk } from "./identity_encoding";
import {
  defaultAudience,
  SigningKeyUnavailableError,
  unpackJwt,
  validateClaims,
} from "./identity_jwt";
import { signedForms } from "./identity_signed_forms";
import type { Author, Signed } from "./identity_types";
import {
  claimsNameAuthor,
  type IdentifiedAuthor,
  type JwtParts,
  type VerifyConfig,
  verifyProviderIssued,
} from "./identity_verify_provider";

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
