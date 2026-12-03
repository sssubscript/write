import { asArrayBuffer, base64ToBytes, samePublicJwk, signedBytes } from "./identity_encoding";
import { unpackJwt, validateClaims, verifyJwt } from "./identity_jwt";
import type { Author, Signed } from "./identity_types";

// The identity assertion is signed by the device (self-issued) or the identity provider, so its
// claims fix the author's display name, and for a self-issued assertion the device id as well.
const claimsNameAuthor = (claims: Record<string, unknown>, author: Author) =>
  claims.name === author.name && author.identity?.fullName === author.name;

const verifyIdentity = async (author: Author, at: string | undefined) => {
  // Every entry the editor signs carries an identity assertion; one without it was stripped.
  if (!author.identity) return false;
  const parts = unpackJwt(author.identity.assertion);
  const signedAt = at ? Date.parse(at) : Date.now();
  if (Number.isNaN(signedAt)) return false;
  if (author.identity.assurance === "self-issued") {
    if (
      parts.header.alg !== "EdDSA" ||
      !samePublicJwk(parts.header.jwk as JsonWebKey, author.publicKey)
    )
      return false;
    if (
      !claimsNameAuthor(parts.claims, author) ||
      parts.claims.sub !== `urn:subscript:device:${author.id}`
    )
      return false;
    validateClaims(
      parts.claims,
      { issuer: author.identity.issuer, audience: "subscript-editor" },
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
  }
  const configuration = {
    issuer: author.identity.issuer,
    audience: "subscript-editor",
    jwks_uri:
      author.identity.jwksUri || `${author.identity.issuer}/.well-known/subscript-editor-jwks.json`,
  };
  const claims = await verifyJwt(author.identity.assertion, configuration, undefined, signedAt);
  const binding = claims.cnf as { jwk?: JsonWebKey } | undefined;
  return Boolean(
    binding?.jwk &&
      samePublicJwk(binding.jwk, author.publicKey) &&
      claims.sub === author.identity.subject &&
      claimsNameAuthor(claims, author),
  );
};

export async function verify<T>(entry: Signed<T>) {
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      entry.author.publicKey,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const signature = asArrayBuffer(base64ToBytes(entry.signature));
    const signs = (legacy: boolean) =>
      crypto.subtle.verify(
        { name: "Ed25519" },
        key,
        signature,
        signedBytes(entry.payload, entry.author, legacy),
      );
    // Entries signed before the author block was covered still verify against the payload
    // alone; their name and id are then held to the identity assertion's signed claims.
    const deviceValid = (await signs(false)) || (await signs(true));
    if (!deviceValid) return false;
    const createdAt =
      "createdAt" in (entry.payload as object)
        ? String((entry.payload as { createdAt?: string }).createdAt)
        : undefined;
    return await verifyIdentity(entry.author, createdAt);
  } catch {
    return false;
  }
}
