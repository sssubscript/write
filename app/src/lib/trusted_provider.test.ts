import { afterEach, beforeEach, expect, it, vi } from "vitest";

const storageKey = "subscript.editor.trusted-providers.v1";
const configUrl = "https://write.example/identity/config";
const provider = { issuer: "https://idp.example", jwksUri: "https://idp.example/jwks.json" };

/** The module as a newly loaded page has it, with nothing in memory. */
const freshModule = () => {
  vi.resetModules();
  return import("./trusted_provider");
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it("remembers a provider across page loads, for its own config address only", async () => {
  (await freshModule()).rememberProvider(configUrl, provider);
  const { rememberedProvider } = await freshModule();
  expect(rememberedProvider(configUrl)).toEqual(provider);
  expect(rememberedProvider("https://other.example/config")).toBeUndefined();
});

it.each(["{broken", "null", `{"${configUrl}":{"issuer":1}}`])(
  "ignores unusable stored data: %s",
  async (stored) => {
    localStorage.setItem(storageKey, stored);
    const { rememberedProvider, rememberProvider } = await freshModule();
    expect(rememberedProvider(configUrl)).toBeUndefined();
    rememberProvider(configUrl, provider);
    expect((await freshModule()).rememberedProvider(configUrl)).toEqual(provider);
  },
);

it("keeps the provider in memory when storage is full", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  const { rememberedProvider, rememberProvider } = await freshModule();
  rememberProvider(configUrl, provider);
  expect(rememberedProvider(configUrl)).toEqual(provider);
});
