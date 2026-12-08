import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rememberedKeys, rememberKey } from "./provider_keys";

const uri = "https://idp.example/jwks.json";
const storageKey = "subscript.editor.provider-keys.v1";
const key = (kid: string, n = "modulus") => ({ kty: "RSA", kid, n, e: "AQAB" });

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it("returns every key remembered under an id, once each", () => {
  rememberKey(uri, key("k1", "old"));
  rememberKey(uri, key("k1", "new"));
  rememberKey(uri, key("k1", "new"));
  rememberKey(uri, key("k2"));
  expect(rememberedKeys(uri, "k1")).toEqual([key("k1", "old"), key("k1", "new")]);
  expect(rememberedKeys("https://other.example/jwks.json", "k1")).toEqual([]);
});

it("drops the oldest keys past the limit", () => {
  for (let index = 0; index <= 100; index += 1) rememberKey(uri, key(`k${index}`));
  expect(rememberedKeys(uri, "k0")).toEqual([]);
  expect(rememberedKeys(uri, "k1")).toHaveLength(1);
  expect(rememberedKeys(uri, "k100")).toHaveLength(1);
});

it.each(["{broken", '{"keys":[]}', "[null,{}]"])("ignores unusable stored data: %s", (stored) => {
  localStorage.setItem(storageKey, stored);
  expect(rememberedKeys(uri, "k1")).toEqual([]);
  rememberKey(uri, key("k1"));
  expect(rememberedKeys(uri, "k1")).toEqual([key("k1")]);
});

it("carries on when storage is full", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  expect(() => rememberKey(uri, key("k1"))).not.toThrow();
});
