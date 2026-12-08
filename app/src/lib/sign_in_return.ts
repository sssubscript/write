const storageKey = "subscript.editor.sign-in-return.v1";

// A provider that redirects to a path starting with `//` would leave this site, so keep one slash.
const currentPath = () => location.pathname.replace(/^\/{2,}/, "/");

/**
 * Adds the open page to a provider's sign-in address as `return_to`: a path on the editor's own
 * origin, or a full URL for a provider elsewhere. The fragment is left out because it can hold a
 * share room's key, which must never leave the browser.
 */
export const withReturnAddress = (signInUrl: string) => {
  const url = new URL(signInUrl);
  const path = `${currentPath()}${location.search}`;
  url.searchParams.set(
    "return_to",
    url.origin === location.origin ? path : `${location.origin}${path}`,
  );
  return url.toString();
};

const readStored = () => {
  try {
    return JSON.parse(sessionStorage.getItem(storageKey) || "null") as {
      path?: unknown;
      hash?: unknown;
    } | null;
  } catch {
    return null;
  }
};

const forget = () => {
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    // Storage is blocked, so nothing was kept.
  }
};

const rememberFragment = () => {
  forget();
  if (!location.hash) return;
  try {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({ path: currentPath(), hash: location.hash }),
    );
  } catch {
    // Signing in still works without storage; only the fragment is lost.
  }
};

// Going Back from the sign-in page can resume this page without reloading it. Its URL still has
// the fragment, and a kept copy would reopen the room after the writer leaves it.
const forgetWhenResumed = (event: PageTransitionEvent) => {
  if (event.persisted) forget();
};

/** Goes to the provider's sign-in page, keeping this page's fragment in the tab for the return. */
export const startSignIn = (signInUrl: string) => {
  rememberFragment();
  addEventListener("pageshow", forgetWhenResumed);
  location.assign(withReturnAddress(signInUrl));
};

/** Puts back the fragment `startSignIn` kept, once, when the writer is back on the page they left. */
export const restoreSignInFragment = () => {
  const stored = readStored();
  if (!stored || stored.path !== currentPath()) return;
  forget();
  if (location.hash || typeof stored.hash !== "string") return;
  // A bare fragment would resolve against a host page's <base>, so spell the address out.
  history.replaceState(
    history.state,
    "",
    `${location.origin}${location.pathname}${location.search}${stored.hash}`,
  );
};
