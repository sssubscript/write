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

const assembleIdentity = async (
  device: StoredDevice,
  config: Pick<WriteConfig, "idpConfigUrl">,
): Promise<DeviceIdentity> => {
  let authoritativeIdentity: IdentityProfile | null = null;
  let idp: DeviceIdentity["idp"] = { status: "signed-out" };

  try {
    const result = await requestAuthoritativeIdentity(device, config);
    authoritativeIdentity = result.identity;
    if (authoritativeIdentity) idp = { status: "authoritative", csrfToken: result.csrfToken };
    else
      idp = {
        status: "signed-out",
        signInUrl: result.signInUrl,
        csrfToken: result.csrfToken,
      };
  } catch {
    idp = {
      status: "error",
      message:
        "Subscript could not verify your account. Reload the page; if this continues, check the identity provider configuration.",
    };
  }

  const identity = authoritativeIdentity || (await makeSelfAssertion(device));
  return {
    id: device.id,
    name: identity.fullName,
    publicKey: device.publicKey,
    privateKey: device.privateKey,
    identity,
    idp,
  };
};

export const insecureContextMessage =
  "Write needs HTTPS (or localhost) to create your device identity. Open this page over https:// or from localhost.";

export async function loadIdentity(
  config: Pick<WriteConfig, "idpConfigUrl">,
): Promise<DeviceIdentity> {
  // Browsers only expose Web Crypto's subtle API in secure contexts (https or localhost).
  if (!globalThis.crypto?.subtle) throw new Error(insecureContextMessage);
  return assembleIdentity(await loadStoredDevice(), config);
}

export async function renameIdentity(
  identity: DeviceIdentity,
  name: string,
  config: Pick<WriteConfig, "idpConfigUrl">,
) {
  const device = await loadStoredDevice();
  const next = { ...device, name: name.trim() || device.name };
  await writeStoredDevice(next);
  return assembleIdentity(next, config);
}

const refreshIdentity = async (
  identity: DeviceIdentity,
  config: Pick<WriteConfig, "idpConfigUrl">,
) => {
  if (identity.identity && identity.identity.expiresAt > Date.now() + 60_000) return identity;
  const refreshed = await loadIdentity(config);
  Object.assign(identity, refreshed);
  return identity;
};

export async function sign<T>(
  identity: DeviceIdentity,
  payload: T,
  config: Pick<WriteConfig, "idpConfigUrl">,
): Promise<Signed<T>> {
  await refreshIdentity(identity, config);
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
