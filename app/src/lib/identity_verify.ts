import {
  asArrayBuffer,
  base64ToBytes,
  canonical,
  legacyCanonical,
  samePublicJwk,
} from "./identity_encoding";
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

const looksLikeNote = (value: Record<string, unknown>) =>
  typeof value.paragraphId === "string" &&
  typeof value.quote === "string" &&
  typeof value.body === "string" &&
  typeof value.kind === "string" &&
  value.kind !== "replace";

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

/** Every byte form this payload may have been signed as, newest first and without repeats. */
const signedForms = (payload: unknown) => [
  ...new Set([
    canonical(payload),
    legacyCanonical(payload),
    legacyCanonical(withLegacyReplacement(payload)),
  ]),
];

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
    let deviceValid = false;
    for (const form of signedForms(entry.payload)) {
      deviceValid = await crypto.subtle.verify(
        { name: "Ed25519" },
        key,
        signature,
        new TextEncoder().encode(form),
      );
      if (deviceValid) break;
    }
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
