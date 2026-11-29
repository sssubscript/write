import { asArrayBuffer, base64ToBytes, canonical, samePublicJwk } from "./identity_encoding";
import { unpackJwt, validateClaims, verifyJwt } from "./identity_jwt";
import type { Author, Signed } from "./identity_types";

const verifyIdentity = async (author: Author, at: string | undefined) => {
  if (!author.identity) return true;
  const parts = unpackJwt(author.identity.assertion);
  const signedAt = at ? Date.parse(at) : Date.now();
  if (Number.isNaN(signedAt)) return false;
  if (author.identity.assurance === "self-issued") {
    if (
      parts.header.alg !== "EdDSA" ||
      !samePublicJwk(parts.header.jwk as JsonWebKey, author.publicKey)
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
      claims.sub === author.identity.subject,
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
    const deviceValid = await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      asArrayBuffer(base64ToBytes(entry.signature)),
      new TextEncoder().encode(canonical(entry.payload)),
    );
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
