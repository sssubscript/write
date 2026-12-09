// The issuer, key set address and audience of each configured identity provider, as its own config
// endpoint gave them. Account entries are checked against these, never against what an entry says.

/** `audience` is missing for providers remembered before it was recorded. */
export type TrustedProvider = { issuer: string; jwksUri: string; audience?: string };

const storageKey = "subscript.editor.trusted-providers.v1";
const loadedProviders = new Map<string, TrustedProvider>();

const isTrustedProvider = (value: unknown): value is TrustedProvider => {
  const provider = value as Partial<TrustedProvider> | null | undefined;
  return (
    typeof provider?.issuer === "string" &&
    typeof provider.jwksUri === "string" &&
    (provider.audience === undefined || typeof provider.audience === "string")
  );
};

const readProviders = (): Record<string, unknown> => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey) || "{}");
    return stored && typeof stored === "object" ? { ...stored } : {};
  } catch {
    return {};
  }
};

/** The provider last loaded from this config address, so entries stay verifiable offline. */
export const rememberedProvider = (configUrl: string): TrustedProvider | undefined => {
  const loaded = loadedProviders.get(configUrl);
  if (loaded) return loaded;
  const stored = readProviders()[configUrl];
  return isTrustedProvider(stored) ? stored : undefined;
};

/** Call only with what the config endpoint at `configUrl` answered. */
export const rememberProvider = (configUrl: string, provider: TrustedProvider) => {
  loadedProviders.set(configUrl, provider);
  try {
    localStorage.setItem(storageKey, JSON.stringify({ ...readProviders(), [configUrl]: provider }));
  } catch {
    // Without storage, the provider is known until the page closes.
  }
};
