import type { WriteConfig } from "./config";
import { samePublicJwk } from "./identity_encoding";
import {
  defaultAudience,
  isStoredAssertionSigned,
  SigningKeyUnavailableError,
  type unpackJwt,
  validateClaims,
} from "./identity_jwt";
import { configuredProvider } from "./identity_provider";
import type { Author } from "./identity_types";
import type { TrustedProvider } from "./trusted_provider";

type Identity = NonNullable<Author["identity"]>;
export type IdentifiedAuthor = Author & { identity: Identity };
export type VerifyConfig = Pick<WriteConfig, "idpConfigUrl">;
export type JwtParts = ReturnType<typeof unpackJwt>;

// The identity assertion is signed by the device (self-issued) or the identity provider, so its
// claims fix the author's display name, and for a self-issued assertion the device id as well.
export const claimsNameAuthor = (claims: Record<string, unknown>, author: Author) =>
  claims.name === author.name && author.identity?.fullName === author.name;

/** A provider assertion must bind the entry's device key (`cnf`) to the author's subject and name. */
const providerClaimsBindAuthor = (claims: Record<string, unknown>, author: IdentifiedAuthor) => {
  const binding = claims.cnf as { jwk?: JsonWebKey } | undefined;
  if (!binding?.jwk || !samePublicJwk(binding.jwk, author.publicKey)) return false;
  return claims.sub === author.identity.subject && claimsNameAuthor(claims, author);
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

type ProviderLookup =
  | { provider: TrustedProvider; unavailable?: undefined }
  | { provider?: undefined; unavailable: SigningKeyUnavailableError };

/** The configured provider, or why its keys can't be had. Any other failure is thrown. */
const lookUpProvider = async (config: VerifyConfig): Promise<ProviderLookup> => {
  try {
    return { provider: await configuredProvider(config) };
  } catch (error) {
    if (!(error instanceof SigningKeyUnavailableError)) throw error;
    return { unavailable: error };
  }
};

/** Checks the signature with the configured provider's keys, which must be the entry's issuer. */
const isSignedByProvider = (parts: JwtParts, issuer: string, lookup: ProviderLookup) => {
  if (!lookup.provider) throw lookup.unavailable;
  if (issuer !== lookup.provider.issuer)
    throw new SigningKeyUnavailableError("The entry's issuer is not the configured provider.");
  return isStoredAssertionSigned(parts, lookup.provider.jwksUri);
};

/**
 * The issuer, its keys and its audience come from the configured provider. An entry names an issuer
 * and keys too, but whoever wrote it could have named any issuer together with keys of their own.
 */
export const verifyProviderIssued = async (
  parts: JwtParts,
  author: IdentifiedAuthor,
  signedAt: number,
  config: VerifyConfig,
) => {
  const { issuer } = author.identity;
  const lookup = await lookUpProvider(config);
  // Checked before the signature, so a mismatch is a failure even when the keys are unavailable.
  // Without the provider, the audience can't be judged, so only the rest is.
  const audience = lookup.provider ? acceptedAudiences(lookup.provider) : claimedAudiences(parts);
  validateClaims(parts.claims, { issuer, audience }, undefined, signedAt);
  if (!providerClaimsBindAuthor(parts.claims, author)) return false;
  return isSignedByProvider(parts, issuer, lookup);
};
