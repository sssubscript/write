import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configFromEnv, defaultConfig, mergeConfig, signalingUrls } from "./config";

describe("signaling configuration", () => {
  it("defaults to the reachable public y-webrtc relays", () => {
    expect(signalingUrls(defaultConfig.signalingUrl)).toEqual([
      "wss://y-webrtc-signaling.fly.dev",
      "wss://y-webrtc.fly.dev",
    ]);
  });

  it("no longer defaults to the offline y-webrtc-eu relay", () => {
    expect(defaultConfig.signalingUrl).not.toContain("y-webrtc-eu.fly.dev");
  });

  it("splits comma-separated overrides and drops blanks", () => {
    const config = mergeConfig({ signalingUrl: " wss://a.example , ,wss://b.example " });
    expect(signalingUrls(config.signalingUrl)).toEqual(["wss://a.example", "wss://b.example"]);
  });
});

const envKeys = [
  "VITE_SUBSCRIPT_ENABLED",
  "VITE_HOMEPAGE",
  "VITE_SIGNALING_URL",
  "VITE_STUN_URL",
  "VITE_TURN_URL",
  "VITE_TURN_USERNAME",
  "VITE_TURN_CREDENTIAL",
  "VITE_EDITOR_IDP_CONFIG_URL",
  "VITE_CACHE_FLUSH_URL",
] as const;

describe("configFromEnv", () => {
  beforeEach(() => {
    // Start every test from an empty environment so a developer's shell or
    // .env file cannot leak into the expectations.
    for (const key of envKeys) vi.stubEnv(key, "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("falls back to the defaults, plus the worker's cache flush endpoint, when nothing is set", () => {
    const config = configFromEnv();
    expect(config).toEqual({ ...defaultConfig, cacheFlushUrl: "/cache-flush" });
    expect(config).not.toHaveProperty("turnUrl");
    expect(config).not.toHaveProperty("idpConfigUrl");
  });

  it("uses the homepage and signaling overrides when set", () => {
    vi.stubEnv("VITE_HOMEPAGE", "https://example.test");
    vi.stubEnv("VITE_SIGNALING_URL", "wss://a.example,wss://b.example");
    const config = configFromEnv();
    expect(config.homepage).toBe("https://example.test");
    expect(signalingUrls(config.signalingUrl)).toEqual(["wss://a.example", "wss://b.example"]);
    expect(config.stunUrl).toBe(defaultConfig.stunUrl);
  });

  it("passes STUN and TURN settings through", () => {
    vi.stubEnv("VITE_STUN_URL", "stun:stun.example:3478");
    vi.stubEnv("VITE_TURN_URL", "turn:turn.example:3478");
    vi.stubEnv("VITE_TURN_USERNAME", "user");
    vi.stubEnv("VITE_TURN_CREDENTIAL", "secret");
    expect(configFromEnv()).toMatchObject({
      stunUrl: "stun:stun.example:3478",
      turnUrl: "turn:turn.example:3478",
      turnUsername: "user",
      turnCredential: "secret",
    });
  });

  it("enables Subscript and its default identity config only for the string true", () => {
    vi.stubEnv("VITE_SUBSCRIPT_ENABLED", "true");
    const enabled = configFromEnv();
    expect(enabled.subscriptEnabled).toBe(true);
    expect(enabled.idpConfigUrl).toBe("/write/identity/config");

    vi.stubEnv("VITE_SUBSCRIPT_ENABLED", "false");
    const disabled = configFromEnv();
    expect(disabled.subscriptEnabled).toBe(false);
    expect(disabled.idpConfigUrl).toBeUndefined();

    vi.stubEnv("VITE_SUBSCRIPT_ENABLED", "1");
    expect(configFromEnv().subscriptEnabled).toBe(false);
  });

  it("prefers an explicit identity config URL whether or not Subscript is enabled", () => {
    vi.stubEnv("VITE_EDITOR_IDP_CONFIG_URL", "https://idp.example/config");
    expect(configFromEnv().idpConfigUrl).toBe("https://idp.example/config");

    vi.stubEnv("VITE_SUBSCRIPT_ENABLED", "true");
    expect(configFromEnv().idpConfigUrl).toBe("https://idp.example/config");
  });

  it("defaults the cache flush URL to the worker's endpoint unless one is set", () => {
    expect(configFromEnv().cacheFlushUrl).toBe("/cache-flush");

    vi.stubEnv("VITE_CACHE_FLUSH_URL", "/write/cache-flush");
    expect(configFromEnv().cacheFlushUrl).toBe("/write/cache-flush");
  });
});
