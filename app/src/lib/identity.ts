import type { WriteConfig } from "./config";
import { loadStoredDevice, type StoredDevice, writeStoredDevice } from "./identity_device";
import { bytesToBase64, jsonBase64, signedBytes } from "./identity_encoding";
import { defaultAudience } from "./identity_jwt";
import { requestAuthoritativeIdentity } from "./identity_provider";
import type { DeviceIdentity, IdentityProfile, Signed } from "./identity_types";

export { digest, samePublicJwk } from "./identity_encoding";
export { trustedIdpUrl } from "./identity_jwt";
export type {
  Author,
  DeviceIdentity,
  IdentityAssurance,
  IdentityProfile,
  Signed,
} from "./identity_types";
export { checkSignature, type SignatureStatus, verify } from "./identity_verify";

const makeSelfAssertion = async (device: StoredDevice): Promise<IdentityProfile> => {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: `urn:subscript:self:${device.id}`,
    sub: `urn:subscript:device:${device.id}`,
    aud: defaultAudience,
    iat: now,
    nbf: now,
    exp: now + 24 * 60 * 60,
    jti: crypto.randomUUID(),
    name: device.name,
    cnf: { jwk: device.publicKey },
  };
  const header = { alg: "EdDSA", typ: "JWT", jwk: device.publicKey };
  const signingInput = `${jsonBase64(header)}.${jsonBase64(claims)}`;
  const signature = await crypto.subtle.sign(
    { name: "Ed25519" },
    device.privateKey,
    new TextEncoder().encode(signingInput),
  );
  return {
    subject: claims.sub,
    fullName: device.name,
    issuer: claims.iss,
    assurance: "self-issued",
    assertion: `${signingInput}.${bytesToBase64(signature)}`,
    expiresAt: claims.exp * 1000,
  };
};

/** How long opening a script waits for the provider before going on without it. */
const OPENING_GRACE_MS = 2_500;

/** The same for renaming and signing, which hold up the writer's edits. */
const SIGNING_GRACE_MS = 1_000;

/** The promise's value, or undefined when it takes longer than `ms`. */
const within = <T>(promise: Promise<T>, ms: number): Promise<T | undefined> => {
  let timer: ReturnType<typeof setTimeout>;
  const expiry = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  return Promise.race([promise, expiry]).finally(() => clearTimeout(timer));
};

const identityFor = (
  device: StoredDevice,
  profile: IdentityProfile,
  idp: DeviceIdentity["idp"],
): DeviceIdentity => ({
  id: device.id,
  name: profile.fullName,
  publicKey: device.publicKey,
  privateKey: device.privateKey,
  identity: profile,
  idp,
});

/** This device's own identity, signed without the provider. */
const selfIssuedIdentity = async (idp: DeviceIdentity["idp"]) => {
  const device = await loadStoredDevice();
  return identityFor(device, await makeSelfAssertion(device), idp);
};

export const insecureContextMessage =
  "Write needs HTTPS (or localhost) to create your device identity. Open this page over https:// or from localhost.";

const loadDevice = async () => {
  // Browsers only expose Web Crypto's subtle API in secure contexts (https or localhost).
  if (!globalThis.crypto?.subtle) throw new Error(insecureContextMessage);
  return loadStoredDevice();
};

/** The account identity from the provider, or this device's own when there is none. */
export async function loadIdentity(
  config: Pick<WriteConfig, "idpConfigUrl">,
): Promise<DeviceIdentity> {
  const device = await loadDevice();
  let idp: DeviceIdentity["idp"];
  try {
    const { identity, signInUrl, csrfToken } = await requestAuthoritativeIdentity(device, config);
    if (identity) return identityFor(device, identity, { status: "authoritative", csrfToken });
    idp = { status: "signed-out", signInUrl, csrfToken };
  } catch {
    idp = {
      status: "error",
      message:
        "Subscript could not verify your account. Reload the page; if this continues, check the identity provider configuration.",
    };
  }
  // Reads the device again: it may have been renamed while the provider was answering.
  return selfIssuedIdentity(idp);
}

/**
 * The identity to open a script with. A provider that is slow to answer doesn't hold it up: the
 * `current` identity, or this device's own, stands in and `late` resolves once the provider
 * answers or fails.
 */
export async function openIdentity(
  config: Pick<WriteConfig, "idpConfigUrl">,
  current: DeviceIdentity | null = null,
): Promise<{ identity: DeviceIdentity; late?: Promise<DeviceIdentity> }> {
  // Creates the device on the first visit, so that the stand-in below can't create a second one.
  await loadDevice();
  const loading = loadIdentity(config);
  const loaded = await within(loading, OPENING_GRACE_MS);
  if (loaded) return { identity: loaded };
  const standIn =
    current ??
    (await selfIssuedIdentity({
      status: "pending",
      message: "Subscript is still verifying your account. Try again in a moment.",
    }));
  return { identity: standIn, late: loading };
}

export async function renameIdentity(
  identity: DeviceIdentity,
  name: string,
  config: Pick<WriteConfig, "idpConfigUrl">,
) {
  const device = await loadStoredDevice();
  await writeStoredDevice({ ...device, name: name.trim() || device.name });
  const renamed = await within(loadIdentity(config), SIGNING_GRACE_MS);
  return renamed ?? selfIssuedIdentity(identity.idp);
}

// Refreshes in progress, as the wait for them: once it has run out, later signatures don't wait.
const refreshes = new WeakMap<DeviceIdentity, Promise<unknown>>();

const startRefresh = (
  identity: DeviceIdentity,
  config: Pick<WriteConfig, "idpConfigUrl">,
): Promise<unknown> => {
  const refresh = loadIdentity(config)
    .then((refreshed) => Object.assign(identity, refreshed))
    .finally(() => refreshes.delete(identity));
  const wait = within(refresh, SIGNING_GRACE_MS);
  refreshes.set(identity, wait);
  return wait;
};

const expiresWithin = (identity: DeviceIdentity, ms: number) =>
  !identity.identity || identity.identity.expiresAt <= Date.now() + ms;

/** The identity to sign with, refreshed when it is about to expire. */
const refreshIdentity = async (
  identity: DeviceIdentity,
  config: Pick<WriteConfig, "idpConfigUrl">,
) => {
  if (!expiresWithin(identity, 60_000)) return identity;
  await (refreshes.get(identity) ?? startRefresh(identity, config));
  // While a slow refresh goes on, the old assertion is good until it expires, then the device's.
  return expiresWithin(identity, 0) ? selfIssuedIdentity(identity.idp) : identity;
};

export async function sign<T>(
  currentIdentity: DeviceIdentity,
  payload: T,
  config: Pick<WriteConfig, "idpConfigUrl">,
): Promise<Signed<T>> {
  const identity = await refreshIdentity(currentIdentity, config);
  const signature = await crypto.subtle.sign(
    { name: "Ed25519" },
    identity.privateKey,
    signedBytes(payload, identity),
  );
  return {
    payload,
    author: {
      id: identity.id,
      name: identity.name,
      publicKey: identity.publicKey,
      identity: identity.identity,
    },
    signature: bytesToBase64(signature),
    algorithm: "Ed25519",
  };
}
