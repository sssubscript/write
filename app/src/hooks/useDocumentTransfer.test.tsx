import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Analytics } from "../lib/analytics";
import type { WriteConfig } from "../lib/config";
import * as download from "../lib/download";
import type { DeviceIdentity } from "../lib/identity";
import type { LocalProject, ProjectSnapshot } from "../lib/project";
import { useDocumentTransfer } from "./useDocumentTransfer";
import { FEEDBACK_UPLOAD_TIMEOUT_MS } from "./useFeedbackUpload";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const snapshot = {
  title: "First script",
  logline: "",
  genres: [],
  titlePage: [],
  paragraphs: [{ id: "one", type: "action", text: "Ann cooks." }],
  annotations: [],
} as unknown as ProjectSnapshot;

const config = { homepage: "https://subscript.to" } as WriteConfig;
const analytics = { track: vi.fn() } as unknown as Analytics;

const signedOut = {
  idp: { status: "signed-out", csrfToken: "csrf", signInUrl: "/users/sign_in" },
} as DeviceIdentity;
const signedIn = { idp: { status: "authoritative", csrfToken: "csrf" } } as DeviceIdentity;

function Feedback({
  projectId,
  identity = signedIn,
  draft = snapshot,
}: {
  projectId: string;
  identity?: DeviceIdentity | null;
  draft?: ProjectSnapshot;
}) {
  const transfer = useDocumentTransfer({
    project: null,
    snapshot: draft,
    projectId,
    identity,
    config,
    analytics,
    openImportedScript: () => {},
  });
  return (
    <>
      <button type="button" onClick={() => void transfer.getFeedback()}>
        {transfer.feedbackStatus}
      </button>
      <output>
        {transfer.feedbackError?.message}
        {transfer.feedbackError?.signInUrl && <a href={transfer.feedbackError.signInUrl}>in</a>}
      </output>
    </>
  );
}

let root: Root;
let host: HTMLElement;
let assign: ReturnType<typeof vi.fn>;
let requests: {
  init: RequestInit;
  signal: AbortSignal;
  respond: (body: object, status?: number) => void;
  reply: (response: Response) => void;
  fail: (error: unknown) => void;
}[];

const render = (projectId: string, props: Partial<Parameters<typeof Feedback>[0]> = {}) =>
  act(() => root.render(<Feedback projectId={projectId} {...props} />));
const message = () => host.querySelector("output")!.textContent;
const signInLink = () => host.querySelector("output a")?.getAttribute("href") ?? null;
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
            init,
            signal,
            respond: (body, status = 200) =>
              resolve(new Response(JSON.stringify(body), { status })),
            reply: resolve,
            fail: reject,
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

  it("shows the server's error message and offers sign-in after a 401", async () => {
    render("first", { identity: signedOut });
    click();
    expect(requests[0].init.headers).toEqual({ "X-CSRF-Token": "csrf" });
    requests[0].respond({ error: "Please sign in to Subscript first." }, 401);
    await settle();
    expect(status()).toBe("error");
    expect(message()).toBe("Please sign in to Subscript first.in");
    expect(signInLink()).toBe("/users/sign_in");
  });

  it("offers sign-in when a signed-out upload is refused without a message", async () => {
    render("first", { identity: signedOut });
    click();
    requests[0].respond({}, 403);
    await settle();
    expect(message()).toContain("Subscript refused the upload.");
    expect(signInLink()).toBe("/users/sign_in");
  });

  it("does not offer sign-in to a signed-in writer whose upload is refused", async () => {
    render("first");
    click();
    requests[0].respond({ error: "Too large" }, 413);
    await settle();
    expect(message()).toBe("Too large");
    expect(signInLink()).toBeNull();
  });

  it.each([
    [401, "Sign in to Subscript to get feedback."],
    [403, "Subscript refused the upload. Reload the page and try again."],
    [413, "This script is too large to upload for feedback."],
    [422, "Subscript could not accept this upload."],
    [503, "Subscript could not take the upload right now. Try again in a moment."],
  ])("explains a %i without a message", async (status, expected) => {
    render("first");
    click();
    requests[0].respond({}, status);
    await settle();
    expect(message()).toBe(expected);
  });

  it.each([
    [
      "a 500 HTML page",
      () => new Response("<h1>Internal Server Error</h1>", { status: 500 }),
      "Subscript could not take the upload right now. Try again in a moment.",
    ],
    [
      "a 200 without redirect_url",
      () => Response.json({}),
      "Subscript did not return a feedback page. Try again.",
    ],
  ])("explains %s", async (_name, response, expected) => {
    render("first", { identity: signedOut });
    click();
    requests[0].reply(response());
    await settle();
    expect(message()).toBe(expected);
    expect(signInLink()).toBeNull();
  });

  it("explains a network failure", async () => {
    render("first");
    click();
    requests[0].fail(new TypeError("Failed to fetch"));
    await settle();
    expect(message()).toBe("Could not reach Subscript. Check your connection and try again.");
  });

  it("explains a timeout", async () => {
    vi.useFakeTimers();
    render("first");
    click();
    act(() => vi.advanceTimersByTime(FEEDBACK_UPLOAD_TIMEOUT_MS));
    await settle();
    expect(message()).toBe("Subscript took too long to answer. Try again.");
  });

  it("does not upload without a CSRF token from the identity provider", async () => {
    const unverified = {
      idp: { status: "error", message: "Subscript could not verify your account." },
    } as DeviceIdentity;
    render("first", { identity: unverified });
    click();
    expect(requests).toHaveLength(0);
    expect(status()).toBe("error");
    expect(message()).toBe("Subscript could not verify your account.");
    render("first", { identity: null });
    click();
    expect(requests).toHaveLength(0);
    expect(message()).toContain("Reload the page");
  });

  it("clears the failure once the script is edited, but not on other updates", async () => {
    render("first");
    click();
    requests[0].respond({ error: "Too large" }, 413);
    await settle();
    expect(message()).toBe("Too large");
    // A new snapshot with the same text, such as a presence update, keeps the message.
    render("first", { draft: { ...snapshot, paragraphs: [...snapshot.paragraphs] } });
    expect(message()).toBe("Too large");
    const edited = {
      ...snapshot,
      paragraphs: [{ id: "one", type: "action", text: "Ann cooks dinner." }],
    } as unknown as ProjectSnapshot;
    render("first", { draft: edited });
    expect(status()).toBe("idle");
    expect(message()).toBe("");
  });
});

describe("useDocumentTransfer Final Draft title page", () => {
  type Transfer = ReturnType<typeof useDocumentTransfer>;
  let transfer: Transfer | null = null;
  const openImportedScript = vi.fn();

  function Transfer({ draft }: { draft: ProjectSnapshot }) {
    transfer = useDocumentTransfer({
      project: {} as LocalProject,
      snapshot: draft,
      projectId: "first",
      identity: signedIn,
      config,
      analytics,
      openImportedScript,
    });
    return <output>{transfer.importError}</output>;
  }

  const fdx = (titlePage: string) =>
    new File(
      [
        `<FinalDraft><Content><Paragraph Type="Action"><Text>Rain.</Text></Paragraph></Content>${titlePage}</FinalDraft>`,
      ],
      "night-file.fdx",
    );

  it("names an imported script after its title page and keeps the rest", async () => {
    act(() => root.render(<Transfer draft={snapshot} />));
    act(() =>
      transfer?.startImport(
        fdx(
          `<TitlePage><Content><Paragraph Alignment="Center" Type="Text"><Text>NIGHT</Text></Paragraph><Paragraph Alignment="Center" Type="Text"><Text>by</Text></Paragraph></Content></TitlePage>`,
        ),
      ),
    );
    await vi.waitFor(() => expect(openImportedScript).toHaveBeenCalled());
    const [title, paragraphs, titlePage] = openImportedScript.mock.calls[0];
    expect(title).toBe("NIGHT");
    expect(paragraphs.map(({ text }: { text: string }) => text)).toEqual(["Rain."]);
    expect(titlePage).toEqual([{ text: "by", alignment: "Center" }]);
  });

  it("names an imported script after its file when it has no title page", async () => {
    openImportedScript.mockClear();
    act(() => root.render(<Transfer draft={snapshot} />));
    act(() => transfer?.startImport(fdx("")));
    await vi.waitFor(() => expect(openImportedScript).toHaveBeenCalled());
    expect(openImportedScript.mock.calls[0][0]).toBe("night-file");
    expect(openImportedScript.mock.calls[0][2]).toEqual([]);
  });

  it("exports a title page with the current title and the kept text", async () => {
    const save = vi.spyOn(download, "downloadBlob").mockImplementation(() => {});
    const draft = { ...snapshot, titlePage: [{ text: "by Ana", alignment: "Center" }] };
    act(() => root.render(<Transfer draft={draft} />));
    act(() => transfer?.exportFile());
    const xml = await (save.mock.calls[0][0] as Blob).text();
    const lines = new DOMParser()
      .parseFromString(xml, "application/xml")
      .querySelectorAll("TitlePage Paragraph");
    expect(Array.from(lines).map((line) => line.textContent)).toEqual(["First script", "by Ana"]);
  });

  it("imports script notes and exports notes as script notes (#457)", async () => {
    openImportedScript.mockClear();
    act(() => root.render(<Transfer draft={snapshot} />));
    act(() =>
      transfer?.startImport(
        new File(
          [
            `<FinalDraft DocumentType="Script" Version="5"><Content><Paragraph Type="Action"><ScriptNote><Paragraph><Text>Cut?</Text></Paragraph></ScriptNote><Text>Rain.</Text></Paragraph></Content></FinalDraft>`,
          ],
          "noted.fdx",
        ),
      ),
    );
    await vi.waitFor(() => expect(openImportedScript).toHaveBeenCalled());
    const [, paragraphs, , notes] = openImportedScript.mock.calls[0];
    expect(notes).toEqual([
      { paragraphId: paragraphs[0].id, start: 0, end: 5, quote: "Rain.", body: "Cut?" },
    ]);

    const save = vi.spyOn(download, "downloadBlob").mockImplementation(() => {});
    save.mockClear();
    const note = { id: "n", paragraphId: "one", kind: "comment", start: 4, end: 9, body: "Why?" };
    const draft = { ...snapshot, annotations: [{ payload: note }] } as unknown as ProjectSnapshot;
    act(() => root.render(<Transfer draft={draft} />));
    act(() => transfer?.exportFile());
    const xml = await (save.mock.calls[0][0] as Blob).text();
    expect(xml).toContain(
      "<Text>Ann </Text><ScriptNote><Paragraph><Text>Why?</Text></Paragraph></ScriptNote><Text>cooks</Text>",
    );
  });
});
