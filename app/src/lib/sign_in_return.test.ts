import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreSignInFragment, startSignIn, withReturnAddress } from "./sign_in_return";

const signInUrl = `${location.origin}/users/sign_in`;
const open = (address: string) => history.replaceState(null, "", address);
const address = () => `${location.pathname}${location.search}${location.hash}`;
const returnTo = (url: string) => new URL(url).searchParams.get("return_to");

/** Clicks Sign In on the open page and returns the address the browser is sent to. */
const leave = () => {
  const assign = vi.fn();
  const { origin, pathname, search, hash } = location;
  vi.stubGlobal("location", { origin, pathname, search, hash, assign });
  startSignIn(signInUrl);
  vi.unstubAllGlobals();
  return assign.mock.calls[0][0] as string;
};

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  open("/");
});

describe("the return address", () => {
  it("is the open page's path and query, without the fragment", () => {
    open("/drafts?x=1&y=2#room=secret");
    const url = withReturnAddress(`${signInUrl}?theme=dark&return_to=%2Fwrite`);
    expect(returnTo(url)).toBe("/drafts?x=1&y=2");
    expect(new URL(url).searchParams.get("theme")).toBe("dark");
    expect(url).not.toContain("secret");
  });

  it("is a full URL for a provider on another origin", () => {
    open("/drafts?x=1#room=secret");
    expect(returnTo(withReturnAddress("https://idp.test/sign_in"))).toBe(
      `${location.origin}/drafts?x=1`,
    );
  });

  it("never reads as another site's address", () => {
    open(`${location.origin}//evil.test/page`);
    expect(returnTo(withReturnAddress(signInUrl))).toBe("/evil.test/page");
  });
});

describe("the fragment", () => {
  it("is restored once on the page the writer left", () => {
    open("/drafts?x=1#mode=edit&room=secret");
    const destination = leave();
    expect(destination).not.toContain("secret");

    open(returnTo(destination)!);
    restoreSignInFragment();
    expect(address()).toBe("/drafts?x=1#mode=edit&room=secret");

    open("/drafts?x=1");
    restoreSignInFragment();
    expect(address()).toBe("/drafts?x=1");
  });

  it("is not restored on another page or over a newer fragment", () => {
    open("/drafts#room=secret");
    leave();
    open("/other");
    restoreSignInFragment();
    expect(address()).toBe("/other");
    open("/drafts#room=newer");
    restoreSignInFragment();
    expect(address()).toBe("/drafts#room=newer");
  });

  it("is forgotten by a later sign-in from a page without one", () => {
    open("/drafts#room=secret");
    leave();
    open("/drafts");
    leave();
    restoreSignInFragment();
    expect(address()).toBe("/drafts");
  });

  it("is forgotten when Back resumes the page without reloading it", () => {
    open("/drafts#room=secret");
    leave();
    dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    open("/drafts");
    restoreSignInFragment();
    expect(address()).toBe("/drafts");
  });

  it("is skipped when session storage is blocked or holds something else", () => {
    open("/drafts#room=secret");
    sessionStorage.setItem("subscript.editor.sign-in-return.v1", "{");
    restoreSignInFragment();
    const blocked = () => {
      throw new Error("blocked");
    };
    for (const method of ["getItem", "setItem", "removeItem"] as const)
      vi.spyOn(Storage.prototype, method).mockImplementation(blocked);
    expect(returnTo(leave())).toBe("/drafts");
    open("/drafts");
    restoreSignInFragment();
    expect(address()).toBe("/drafts");
  });
});
