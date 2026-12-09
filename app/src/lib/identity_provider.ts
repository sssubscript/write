import type { WriteConfig } from "./config";
import type { StoredDevice } from "./identity_device";
import { randomNonce, samePublicJwk } from "./identity_encoding";
import {
  type IdpConfiguration,
  normalizeIssuer,
  SigningKeyUnavailableError,
  trustedIdpUrl,
  verifyJwt,
} from "./identity_jwt";
import type { IdentityProfile } from "./identity_types";
import { withReturnAddress } from "./sign_in_return";
import { rememberedProvider, rememberProvider, type TrustedProvider } from "./trusted_provider";

export type AuthoritativeIdentityResult = {
  identity: IdentityProfile | null;
  signInUrl?: string;
  csrfToken?: string;
};

export type IdentityTokenClaims = Record<string, unknown> & {
  sub: string;
  name: string;
  exp: number;
};

const fetchIdpConfiguration = async (
  idpUrl: string,
  signal?: AbortSignal,
): Promise<IdpConfiguration> => {
  const configUrl = trustedIdpUrl(idpUrl);
  const response = await fetch(configUrl, {
    cache: "no-store",
    credentials: "include",
    signal,
  });
  if (!response.ok) throw new Error("Identity provider configuration is unavailable.");
  const configuration = (await response.json()) as IdpConfiguration;
  configuration.issuer = normalizeIssuer(trustedIdpUrl(configuration.issuer));
  configuration.token_endpoint = trustedIdpUrl(configuration.token_endpoint);
  configuration.jwks_uri = trustedIdpUrl(configuration.jwks_uri);
  rememberProvider(configUrl, {
    issuer: configuration.issuer,
    jwksUri: configuration.jwks_uri,
    audience: configuration.audience,
  });
  return configuration;
};

const configTimeoutMs = 10_000;
const pendingProviders = new Map<string, Promise<TrustedProvider>>();

const loadProvider = async (configUrl: string): Promise<TrustedProvider> => {
  try {
    const signal = AbortSignal.timeout(configTimeoutMs);
    const { issuer, jwks_uri, audience } = await fetchIdpConfiguration(configUrl, signal);
    return { issuer, jwksUri: jwks_uri, audience };
  } catch (cause) {
    throw new SigningKeyUnavailableError("The identity provider is unavailable.", { cause });
  } finally {
    pendingProviders.delete(configUrl);
  }
};

/**
 * The provider whose account entries this copy of Write can verify. Throws
 * `SigningKeyUnavailableError` when none is configured, or when its config was never loaded on this
 * device and can't be now.
 */
export const configuredProvider = async ({
  idpConfigUrl,
}: Pick<WriteConfig, "idpConfigUrl">): Promise<TrustedProvider> => {
  if (!idpConfigUrl) throw new SigningKeyUnavailableError("No identity provider is configured.");
  const configUrl = trustedIdpUrl(idpConfigUrl);
  const known = rememberedProvider(configUrl);
  if (known) return known;
  // Every entry of an audit asks at once, so they share one request.
  const pending = pendingProviders.get(configUrl) ?? loadProvider(configUrl);
  pendingProviders.set(configUrl, pending);
  return pending;
};

const signInUrlFor = (configuration: IdpConfiguration) => {
  if (!configuration.sign_in_endpoint) return undefined;
  return withReturnAddress(trustedIdpUrl(configuration.sign_in_endpoint));
};

const requestIdentityToken = async (
  configuration: IdpConfiguration,
  device: StoredDevice,
  nonce: string,
) => {
  const response = await fetch(configuration.token_endpoint, {
    method: "POST",
    cache: "no-store",
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": configuration.csrf_token || "" },
    body: JSON.stringify({ device_jwk: device.publicKey, nonce }),
  });
  if (!response.ok) throw new Error("Identity provider rejected this device key.");
  const { token } = (await response.json()) as { token?: string };
  if (!token) throw new Error("Identity provider did not return an assertion.");
  return token;
};

const isBoundToDevice = (
  claims: Record<string, unknown>,
  device: Pick<StoredDevice, "publicKey">,
) => {
  const binding = claims.cnf as { jwk?: JsonWebKey } | undefined;
  return Boolean(binding?.jwk && samePublicJwk(binding.jwk, device.publicKey));
};

const hasProfileClaims = (claims: Record<string, unknown>) =>
  typeof claims.sub === "string" && typeof claims.name === "string";

/**
 * Accepts a verified identity token only when it is bound to this device's public key and
 * carries the subject, name and expiry claims the editor relies on.
 */
export const isValidIdentityToken = (
  claims: Record<string, unknown>,
  device: Pick<StoredDevice, "publicKey">,
): claims is IdentityTokenClaims =>
  isBoundToDevice(claims, device) && hasProfileClaims(claims) && typeof claims.exp === "number";

const optionalString = (value: unknown) => (typeof value === "string" ? value : undefined);

const identityFromClaims = (
  claims: IdentityTokenClaims,
  configuration: IdpConfiguration,
  token: string,
): IdentityProfile => ({
  subject: claims.sub,
  fullName: claims.name,
  username: optionalString(claims.preferred_username),
  avatarUrl: optionalString(claims.picture),
  profileUrl: optionalString(claims.profile),
  issuer: configuration.issuer,
  jwksUri: configuration.jwks_uri,
  assurance: "authoritative",
  assertion: token,
  expiresAt: claims.exp * 1000,
});

export const requestAuthoritativeIdentity = async (
  device: StoredDevice,
  config: Pick<WriteConfig, "idpConfigUrl">,
): Promise<AuthoritativeIdentityResult> => {
  if (!config.idpConfigUrl) return { identity: null };
  const configuration = await fetchIdpConfiguration(config.idpConfigUrl);
  const signInUrl = signInUrlFor(configuration);
  const csrfToken = configuration.csrf_token;
  if (configuration.authenticated === false) return { identity: null, signInUrl, csrfToken };
  const nonce = randomNonce();
  const token = await requestIdentityToken(configuration, device, nonce);
  const claims = await verifyJwt(token, configuration, nonce);
  if (!isValidIdentityToken(claims, device))
    throw new Error("Identity assertion is not bound to this device key.");
  return { signInUrl, csrfToken, identity: identityFromClaims(claims, configuration, token) };
};
