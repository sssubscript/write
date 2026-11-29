import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WriteConfig } from "./lib/config";

// Stand in for App so importing the entry point doesn't start the full app
// (identity, persistence, WebRTC); record the props each render receives.
const rendered = vi.hoisted(() => ({ configs: [] as WriteConfig[] }));

vi.mock("./App", () => ({
  default: ({ config }: { config: WriteConfig }) => {
    rendered.configs.push(config);
    return <p data-testid="app-stub">{config.homepage}</p>;
  },
}));

afterEach(() => {
  rendered.configs = [];
  vi.unstubAllEnvs();
  vi.resetModules();
  document.body.innerHTML = "";
});

const importEntry = async () => {
  const root = document.createElement("div");
  root.id = "root";
  document.body.append(root);
  await act(async () => {
    await import("./main");
  });
  return root;
};

describe("main entry point", () => {
  it("renders App into #root with the config from the environment", async () => {
    vi.stubEnv("VITE_HOMEPAGE", "https://example.test/home");
    vi.stubEnv("VITE_SUBSCRIPT_ENABLED", "true");
    const { configFromEnv } = await import("./lib/config");

    const root = await importEntry();

    expect(root.querySelector('[data-testid="app-stub"]')?.textContent).toBe(
      "https://example.test/home",
    );
    expect(rendered.configs.length).toBeGreaterThan(0);
    for (const config of rendered.configs) {
      expect(config).toEqual(configFromEnv());
    }
    expect(rendered.configs[0]).toMatchObject({
      homepage: "https://example.test/home",
      subscriptEnabled: true,
    });
  });

  it("renders under StrictMode", async () => {
    await importEntry();

    // StrictMode double-invokes function components in development.
    expect(rendered.configs.length).toBe(2);
  });
});
