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
