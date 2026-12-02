import { execFileSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Builds the embed bundle (`dist-embed/subscript-write.js`) that `embed.spec.ts` loads into a
 * host page, so the specs always exercise the current sources. Set `E2E_SKIP_EMBED_BUILD=1` to
 * reuse an existing build.
 */
export default function globalSetup() {
  if (process.env.E2E_SKIP_EMBED_BUILD) return;
  execFileSync(
    "pnpm",
    ["exec", "vite", "build", "--config", "vite.embed.config.ts", "--logLevel", "warn"],
    {
      cwd: dirname(dirname(fileURLToPath(import.meta.url))),
      stdio: "inherit",
    },
  );
}
