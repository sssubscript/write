/** The default dev server, built without Subscript integration. */
export const port = Number(process.env.E2E_PORT || 1431);
export const defaultBaseURL = `http://127.0.0.1:${port}`;

/**
 * A second dev server built with `VITE_SUBSCRIPT_ENABLED=true`, for the Get Feedback and
 * identity provider specs.
 */
export const subscriptPort = Number(process.env.E2E_SUBSCRIPT_PORT || port + 1);
export const subscriptBaseURL = `http://127.0.0.1:${subscriptPort}`;

/** The Subscript homepage the Subscript build redirects to; specs stub it with `page.route`. */
export const subscriptHomepage = "https://subscript.test";

/**
 * A third dev server whose only signaling relay is the real worker (`signaling/src/index.ts`)
 * on `relayPort`, for `relay.spec.ts`. Each spec starts and stops that worker itself.
 */
export const relayAppPort = Number(process.env.E2E_RELAY_APP_PORT || port + 2);
export const relayAppBaseURL = `http://127.0.0.1:${relayAppPort}`;
export const relayPort = Number(process.env.E2E_RELAY_PORT || port + 3);
export const relayURL = `ws://127.0.0.1:${relayPort}`;
