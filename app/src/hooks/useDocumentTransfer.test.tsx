import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Analytics } from "../lib/analytics";
import type { WriteConfig } from "../lib/config";
import type { ProjectSnapshot } from "../lib/project";
import { FEEDBACK_UPLOAD_TIMEOUT_MS, useDocumentTransfer } from "./useDocumentTransfer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const snapshot = {
  title: "First script",
  logline: "",
  genres: [],
  paragraphs: [{ id: "one", type: "action", text: "Ann cooks." }],
} as unknown as ProjectSnapshot;

const config = { homepage: "https://subscript.to" } as WriteConfig;
const analytics = { track: vi.fn() } as unknown as Analytics;

function Feedback({ projectId }: { projectId: string }) {
  const transfer = useDocumentTransfer({
    project: null,
    snapshot,
    projectId,
    identity: null,
    config,
    analytics,
    openImportedScript: () => {},
  });
  return (
    <button type="button" onClick={() => void transfer.getFeedback()}>
      {transfer.feedbackStatus}
    </button>
  );
}

let root: Root;
let host: HTMLElement;
let assign: ReturnType<typeof vi.fn>;
let requests: { signal: AbortSignal; respond: (body: object) => void }[];

const render = (projectId: string) => act(() => root.render(<Feedback projectId={projectId} />));
const status = () => host.querySelector("button")!.textContent;
const click = () => act(() => host.querySelector("button")!.click());
const settle = () => act(async () => {});

beforeEach(() => {
  requests = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const signal = init.signal!;
          signal.addEventListener("abort", () => reject(signal.reason));
          requests.push({
            signal,
            respond: (body) => resolve(new Response(JSON.stringify(body), { status: 200 })),
          });
        }),
    ),
  );
  assign = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({
    ...window.location,
    origin: "https://write.subscript.to",
    assign,
  } as Location);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useDocumentTransfer Get Feedback", () => {
  it("navigates to the redirect when the upload succeeds", async () => {
    render("first");
    click();
    expect(status()).toBe("uploading");
    requests[0].respond({ redirect_url: "/scripts/1" });
    await settle();
    expect(assign).toHaveBeenCalledWith("https://subscript.to/scripts/1");
  });

  it("gives up and reports a failure when the upload hangs", async () => {
    vi.useFakeTimers();
    render("first");
    click();
    act(() => vi.advanceTimersByTime(FEEDBACK_UPLOAD_TIMEOUT_MS - 1));
    expect(status()).toBe("uploading");
    act(() => vi.advanceTimersByTime(1));
    await settle();
    expect(requests[0].signal.aborted).toBe(true);
    expect(status()).toBe("error");
    expect(assign).not.toHaveBeenCalled();
  });

  it("cancels the upload when another script is opened, leaving that script alone", async () => {
    render("first");
    click();
    render("second");
    expect(status()).toBe("idle");
    await settle();
    expect(requests[0].signal.aborted).toBe(true);
    requests[0].respond({ redirect_url: "/scripts/1" });
    await settle();
    expect(assign).not.toHaveBeenCalled();
    expect(status()).toBe("idle");
    render("first");
    expect(status()).toBe("idle");
  });
});
