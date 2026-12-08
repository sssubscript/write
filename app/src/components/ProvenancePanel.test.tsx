import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LocalProject, ProjectSnapshot } from "../lib/project";
import { ProvenancePanel } from "./ProvenancePanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Audit = Awaited<ReturnType<LocalProject["audit"]>>;

const allVerified: Audit = { valid: 7, failed: 0, unchecked: 0, total: 7 };
const noneChecked: Audit = { valid: 0, failed: 0, unchecked: 7, total: 7 };

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const renderPanel = async (audit: () => Promise<Audit>) => {
  const snapshot = { operations: [], annotations: [], checkpoints: [] };
  await act(async () =>
    root.render(
      <ProvenancePanel
        project={{ audit } as unknown as LocalProject}
        snapshot={snapshot as unknown as ProjectSnapshot}
        annotations={[]}
        isHistoryPreview={false}
        identity={null}
        history={{} as ComponentProps<typeof ProvenancePanel>["history"]}
        onSaveVersion={() => {}}
      />,
    ),
  );
};

const stamp = () => ({
  mark: container.querySelector(".audit-stamp > span")?.className,
  text: container.querySelector(".audit-stamp strong")?.textContent,
  detail: container.querySelector(".audit-stamp small")?.textContent,
});

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it.each<[string, Audit, string, string]>([
  ["verified", allVerified, "verified", "Ed25519 provenance audit"],
  ["unchecked", noneChecked, "unchecked", "7 couldn't be checked"],
  [
    "failed",
    { valid: 6, failed: 1, unchecked: 0, total: 7 },
    "invalid",
    "Ed25519 provenance audit",
  ],
  [
    "failed and unchecked",
    { valid: 4, failed: 1, unchecked: 2, total: 7 },
    "invalid",
    "1 failed, 2 couldn't be checked",
  ],
])("marks %s signatures", async (_name, audit, mark, detail) => {
  await renderPanel(async () => audit);
  expect(stamp()).toEqual({ mark, text: `${audit.valid}/7 signatures verified`, detail });
});

it("checks again at growing intervals until every signature can be checked", async () => {
  const audit = vi.fn(async () => noneChecked);
  await renderPanel(audit);
  await wait(30_000);
  expect(audit).toHaveBeenCalledTimes(2);
  await wait(30_000);
  expect(audit).toHaveBeenCalledTimes(2);

  audit.mockResolvedValue(allVerified);
  await wait(30_000);
  expect(stamp().mark).toBe("verified");
  await wait(60 * 60_000);
  expect(audit).toHaveBeenCalledTimes(3);
});

it("checks again when the browser comes back online", async () => {
  const audit = vi.fn(async () => noneChecked);
  await renderPanel(audit);
  audit.mockResolvedValue(allVerified);
  await act(async () => window.dispatchEvent(new Event("online")));
  expect(stamp().mark).toBe("verified");
});

it("ignores an audit that finishes after a newer one", async () => {
  let finishFirst = (_: Audit) => {};
  const audit = vi
    .fn<() => Promise<Audit>>()
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finishFirst = resolve;
      }),
    )
    .mockResolvedValue(allVerified);
  await renderPanel(audit);
  await act(async () => window.dispatchEvent(new Event("online")));
  await act(async () => finishFirst(noneChecked));
  expect(stamp().mark).toBe("verified");
});
