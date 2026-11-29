import { describe, expect, it } from "vitest";
import { isValidIdentityToken } from "./identity_provider";

const devicePublicKey: JsonWebKey = { kty: "OKP", crv: "Ed25519", x: "device-key" };
const device = { publicKey: devicePublicKey };
const validClaims = () => ({
  sub: "user-1",
  name: "Writer",
  exp: 1_900_000_000,
  cnf: { jwk: { ...devicePublicKey, key_ops: ["verify"], ext: true } },
});

describe("isValidIdentityToken", () => {
  it("accepts claims bound to this device's public key material", () => {
    expect(isValidIdentityToken(validClaims(), device)).toBe(true);
  });

  it.each([
    ["no confirmation claim", { cnf: undefined }],
    ["a confirmation claim without a key", { cnf: {} }],
    ["another device's key", { cnf: { jwk: { ...devicePublicKey, x: "other-key" } } }],
    ["a non-string subject", { sub: 42 }],
    ["a missing name", { name: undefined }],
    ["a non-numeric expiry", { exp: "1900000000" }],
  ])("rejects claims with %s", (_label, override) => {
    expect(isValidIdentityToken({ ...validClaims(), ...override }, device)).toBe(false);
  });
});
