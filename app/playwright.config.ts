import { defineConfig, devices } from "@playwright/test";
import {
  defaultBaseURL,
  port,
  relayAppBaseURL,
  relayAppPort,
  relayURL,
  subscriptBaseURL,
  subscriptHomepage,
  subscriptPort,
} from "./e2e/servers";

const devServer = (serverPort: number, extraArgs = "") =>
  `pnpm exec vite --host 127.0.0.1 --port ${serverPort} --strictPort${extraArgs}`;

/** Specs that need the Subscript build: Get Feedback and identity provider sign-in. */
const subscriptSpecs = /(feedback|identity-provider)\.spec\.ts/;

/** Specs that run against the real signaling worker instead of the in-process broker. */
const relaySpecs = /relay\.spec\.ts/;

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: defaultBaseURL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      testIgnore: [subscriptSpecs, relaySpecs],
      use: { ...devices["Desktop Chrome"] },
    },
    // Get Feedback only renders in a Subscript build, which also has an identity provider by
    // default, so these specs run against a second dev server built with
    // `VITE_SUBSCRIPT_ENABLED=true`.
    {
      name: "subscript",
      testMatch: subscriptSpecs,
      use: { ...devices["Desktop Chrome"], baseURL: subscriptBaseURL },
    },
    // A build whose only signaling relay is the real worker, which `relay.spec.ts` starts and
    // stops on `relayPort`. One worker, so only one spec at a time owns that port.
    {
      name: "relay",
      testMatch: relaySpecs,
      fullyParallel: false,
      workers: 1,
      use: { ...devices["Desktop Chrome"], baseURL: relayAppBaseURL },
    },
  ],
  webServer: [
    {
      command: devServer(port),
      url: defaultBaseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // Vite refuses a second dev server for the same project unless the lock is bypassed.
      command: devServer(subscriptPort, " --bypass-lock"),
      url: subscriptBaseURL,
      env: { VITE_SUBSCRIPT_ENABLED: "true", VITE_HOMEPAGE: subscriptHomepage },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: devServer(relayAppPort, " --bypass-lock"),
      url: relayAppBaseURL,
      env: { VITE_SIGNALING_URL: relayURL },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
