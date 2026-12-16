import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AnalyticsBridge,
  createAnalytics,
  firstTouchFrom,
  persistFirstTouch,
} from "./analytics";

const bridge = () => ({ capture: vi.fn(), setPersonPropertiesOnce: vi.fn() });

beforeEach(() => localStorage.clear());
afterEach(() => {
  delete window.subscriptWriteAnalytics;
  vi.restoreAllMocks();
});

describe("analytics bridge", () => {
  it("is a silent no-op when no host bridge is injected", () => {
    const analytics = createAnalytics();
    expect(() => {
      analytics.track("document created");
      analytics.track("document exported", { format: "fdx" });
      persistFirstTouch("https://write.subscript.to/?utm_source=x", "");
      analytics.recordFirstTouch();
    }).not.toThrow();
  });

  it("forwards events to a bridge passed through config", () => {
    const injected = bridge();
    const analytics = createAnalytics(injected);
    analytics.track("document created");
    analytics.track("document opened", { shared: true });
    analytics.track("document exported", { format: "subscript" });
    analytics.track("feedback shared", { format: "fdx" });
    expect(injected.capture.mock.calls).toEqual([
      ["document created", {}],
      ["document opened", { shared: true }],
      ["document exported", { format: "subscript" }],
      ["feedback shared", { format: "fdx" }],
    ]);
  });

  it("finds a bridge the host injects on window after creation", () => {
    const analytics = createAnalytics();
    const injected = bridge();
    window.subscriptWriteAnalytics = injected;
    analytics.track("document created");
    expect(injected.capture).toHaveBeenCalledWith("document created", {});
  });

  it("sends stored first-touch to a bridge the host injects after mounting, once", () => {
    persistFirstTouch("https://write.subscript.to/?utm_source=late", "");
    const analytics = createAnalytics();
    analytics.recordFirstTouch();
    const injected = bridge();
    window.subscriptWriteAnalytics = injected;
    analytics.track("document created");
    analytics.track("document opened", { shared: false });
    analytics.recordFirstTouch();
    const firstTouch = {
      utm_source: "late",
      referring_domain: "$direct",
      landing_page: "https://write.subscript.to/",
    };
    expect(injected.setPersonPropertiesOnce.mock.calls).toEqual([[firstTouch]]);
    expect(injected.setPersonPropertiesOnce.mock.invocationCallOrder[0]).toBeLessThan(
      injected.capture.mock.invocationCallOrder[0],
    );
    expect(injected.capture).toHaveBeenCalledTimes(2);
  });

  it("does not resend first-touch to a bridge that received it at mount", () => {
    persistFirstTouch("https://write.subscript.to/?utm_source=early", "");
    const injected = bridge();
    window.subscriptWriteAnalytics = injected;
    const analytics = createAnalytics();
    analytics.recordFirstTouch();
    analytics.track("document created");
    expect(injected.setPersonPropertiesOnce).toHaveBeenCalledTimes(1);
  });

  it("sends first-touch again when the host replaces the bridge", () => {
    persistFirstTouch("https://write.subscript.to/?utm_source=swap", "");
    const first = bridge();
    window.subscriptWriteAnalytics = first;
    const analytics = createAnalytics();
    analytics.recordFirstTouch();
    const second = bridge();
    window.subscriptWriteAnalytics = second;
    analytics.track("document created");
    expect(first.setPersonPropertiesOnce).toHaveBeenCalledTimes(1);
    expect(second.setPersonPropertiesOnce).toHaveBeenCalledTimes(1);
    expect(second.setPersonPropertiesOnce).toHaveBeenCalledWith(
      expect.objectContaining({ utm_source: "swap" }),
    );
  });

  it("tracks events on a late bridge without setPersonPropertiesOnce", () => {
    persistFirstTouch("https://write.subscript.to/?utm_source=late", "");
    const analytics = createAnalytics();
    const injected = { capture: vi.fn() };
    window.subscriptWriteAnalytics = injected;
    analytics.track("document created");
    expect(injected.capture).toHaveBeenCalledWith("document created", {});
  });

  it("drops properties outside each event's allowlist so content cannot leak", () => {
    const injected = bridge();
    const analytics = createAnalytics(injected);
    const leaky = { format: "fdx", title: "My Secret Script", fileName: "secret.fdx" };
    // @ts-expect-error extra properties are rejected by the type as well
    analytics.track("document exported", leaky);
    // @ts-expect-error unknown formats are rejected
    analytics.track("document exported", { format: "INT. KITCHEN - NIGHT" });
    expect(injected.capture.mock.calls).toEqual([
      ["document exported", { format: "fdx" }],
      ["document exported", {}],
    ]);
  });

  it("keeps the editor working when the host bridge throws", () => {
    const analytics = createAnalytics({
      capture: () => {
        throw new Error("host failure");
      },
      setPersonPropertiesOnce: () => {
        throw new Error("host failure");
      },
    } satisfies AnalyticsBridge);
    persistFirstTouch("https://write.subscript.to/", "");
    expect(() => {
      analytics.track("document created");
      analytics.recordFirstTouch();
    }).not.toThrow();
  });
});

describe("first-touch attribution", () => {
  it("reads UTM parameters, the referring domain, and the landing page without query or hash", () => {
    expect(
      firstTouchFrom(
        "https://write.subscript.to/draft?utm_source=newsletter&utm_medium=email&utm_campaign=fall&x=1#room=abc",
        "https://www.google.com/search?q=screenwriting",
      ),
    ).toEqual({
      utm_source: "newsletter",
      utm_medium: "email",
      utm_campaign: "fall",
      referring_domain: "www.google.com",
      landing_page: "https://write.subscript.to/draft",
    });
  });

  it("marks visits without a referrer as direct", () => {
    expect(firstTouchFrom("https://write.subscript.to/", "")).toEqual({
      referring_domain: "$direct",
      landing_page: "https://write.subscript.to/",
    });
  });

  it("does not overwrite first-touch values on later visits", () => {
    persistFirstTouch("https://write.subscript.to/?utm_source=first&utm_campaign=launch", "");
    persistFirstTouch(
      "https://write.subscript.to/?utm_source=second&utm_campaign=retarget",
      "https://ads.example.com/",
    );
    const injected = bridge();
    createAnalytics(injected).recordFirstTouch();
    expect(injected.setPersonPropertiesOnce).toHaveBeenCalledWith({
      utm_source: "first",
      utm_campaign: "launch",
      referring_domain: "$direct",
      landing_page: "https://write.subscript.to/",
    });
  });

  it("replaces stored first-touch data that is not valid JSON", () => {
    localStorage.setItem("subscript.editor.first-touch.v1", "{not json");
    expect(persistFirstTouch("https://write.subscript.to/?utm_source=retry", "")).toEqual({
      utm_source: "retry",
      referring_domain: "$direct",
      landing_page: "https://write.subscript.to/",
    });
    expect(JSON.parse(localStorage.getItem("subscript.editor.first-touch.v1") ?? "")).toEqual({
      utm_source: "retry",
      referring_domain: "$direct",
      landing_page: "https://write.subscript.to/",
    });
  });

  it("records first touch for this visit when storage cannot be read", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect(persistFirstTouch("https://write.subscript.to/?utm_medium=email", "")).toEqual({
      utm_medium: "email",
      referring_domain: "$direct",
      landing_page: "https://write.subscript.to/",
    });
  });

  it("returns null and sends nothing when first touch cannot be stored", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(persistFirstTouch("https://write.subscript.to/?utm_source=full", "")).toBeNull();
    const injected = bridge();
    createAnalytics(injected).recordFirstTouch();
    expect(injected.setPersonPropertiesOnce).not.toHaveBeenCalled();
  });
});
