// Byte, base64url and canonical-JSON helpers shared by identity signing and verification.

export const bytesToBase64 = (bytes: ArrayBuffer | Uint8Array) => {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

export const base64ToBytes = (value: string) => {
  const padded = value
    .replaceAll("-", "+")
    .replaceAll("_", "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
};

export const asArrayBuffer = (value: Uint8Array) =>
  value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;

const serialize = (value: unknown, keepUndefined: boolean): string => {
  if (value === undefined) return keepUndefined ? "undefined" : "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value
      .map((entry) => (keepUndefined && entry === undefined ? "" : serialize(entry, keepUndefined)))
      .join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => keepUndefined || entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => `${JSON.stringify(key)}:${serialize(entry, keepUndefined)}`)
    .join(",")}}`;
};

/**
 * Sorted-key JSON that drops `undefined` object values (and writes `undefined` array items as
 * `null`) the way `JSON.stringify` does, so a value canonicalizes to the same bytes before and
 * after a JSON round trip such as the signed archive export.
 */
export const canonical = (value: unknown): string => serialize(value, false);

/**
 * The canonical form used before #174, which wrote `undefined` object values as
 * `"key":undefined`. Only verification uses it, so signatures made with it stay valid.
 */
export const legacyCanonical = (value: unknown): string => serialize(value, true);

export const jsonBase64 = (value: unknown) =>
  bytesToBase64(new TextEncoder().encode(JSON.stringify(value)));

export const parseJsonBase64 = (value: string) =>
  JSON.parse(new TextDecoder().decode(base64ToBytes(value))) as Record<string, unknown>;

export const samePublicJwk = (left: JsonWebKey, right: JsonWebKey) => {
  const publicMaterial = (key: JsonWebKey) => ({
    crv: key.crv,
    kty: key.kty,
    x: key.x,
  });
  return canonical(publicMaterial(left)) === canonical(publicMaterial(right));
};

export const randomNonce = () => bytesToBase64(crypto.getRandomValues(new Uint8Array(32)));

export async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(canonical(value));
  return bytesToBase64(await crypto.subtle.digest("SHA-256", bytes));
}

/**
 * Bytes an entry's signature covers. Current entries sign the payload together with the
 * author's id and display name, so relabelling an entry breaks its signature. Entries signed
 * before that change covered the payload alone (`legacy`).
 */
export const signedBytes = (
  payload: unknown,
  author: { id: string; name: string },
  legacy = false,
) =>
  new TextEncoder().encode(
    canonical(legacy ? payload : { author: { id: author.id, name: author.name }, payload }),
  );
