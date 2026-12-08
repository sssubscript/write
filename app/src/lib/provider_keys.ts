// Public keys that have verified an identity provider's assertion on this device. They keep
// entries verifiable offline and after the provider stops publishing a key it once signed with.

export type SigningJwk = JsonWebKey & { kid?: string };

/** A key is only ever used for the key set address it was loaded from. */
type RememberedKey = { jwksUri: string; kid: string; n: string; e: string };

const storageKey = "subscript.editor.provider-keys.v1";
/** Bounds what entries naming many different key sets can store. The oldest keys go first. */
const maxRememberedKeys = 100;

const isRememberedKey = (value: unknown): value is RememberedKey => {
  const key = value as Partial<RememberedKey> | null;
  return [key?.jwksUri, key?.kid, key?.n, key?.e].every((field) => typeof field === "string");
};

const readKeys = (): RememberedKey[] => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey) || "[]");
    return Array.isArray(stored) ? stored.filter(isRememberedKey) : [];
  } catch {
    return [];
  }
};

/** Every remembered key with this id; more than one when the provider reused the id. */
export const rememberedKeys = (jwksUri: string, kid: string): SigningJwk[] =>
  readKeys()
    .filter((key) => key.jwksUri === jwksUri && key.kid === kid)
    .map(({ n, e }) => ({ kty: "RSA", kid, n, e }));

/** Call only with a key loaded from `jwksUri` itself, never with one carried by an entry. */
export const rememberKey = (jwksUri: string, { kid, n, e }: SigningJwk) => {
  const key = { jwksUri, kid, n, e };
  if (!isRememberedKey(key)) return;
  const keys = readKeys();
  if (keys.some((known) => known.jwksUri === jwksUri && known.kid === kid && known.n === n)) return;
  try {
    localStorage.setItem(storageKey, JSON.stringify([...keys, key].slice(-maxRememberedKeys)));
  } catch {
    // Without storage, the provider's published keys are the only ones available.
  }
};
