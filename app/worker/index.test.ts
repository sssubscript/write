// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import worker, { type Env } from "./index";

function envWithAssets(respond: (request: Request) => Promise<Response>) {
  const fetch = vi.fn(respond);
  const env = { ASSETS: { fetch } } as unknown as Env;
  return { env, fetch };
}

describe("worker fetch", () => {
  it("forwards the request unchanged to the ASSETS binding", async () => {
    const { env, fetch } = envWithAssets(async () => new Response("ok"));
    const request = new Request("https://write.subscript.to/scripts/42?x=1", {
      method: "POST",
      headers: { "x-test": "yes" },
      body: "payload",
    });

    await worker.fetch(request, env);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(request);
    const forwarded = fetch.mock.calls[0][0];
    expect(forwarded.method).toBe("POST");
    expect(forwarded.url).toBe("https://write.subscript.to/scripts/42?x=1");
    expect(forwarded.headers.get("x-test")).toBe("yes");
    expect(await forwarded.text()).toBe("payload");
  });

  it("returns the ASSETS response as is", async () => {
    const assetResponse = new Response("<!doctype html>", {
      status: 404,
      headers: { "content-type": "text/html" },
    });
    const { env } = envWithAssets(async () => assetResponse);

    const response = await worker.fetch(new Request("https://write.subscript.to/missing"), env);

    expect(response).toBe(assetResponse);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe("text/html");
    expect(await response.text()).toBe("<!doctype html>");
  });

  it("propagates ASSETS failures", async () => {
    const { env } = envWithAssets(async () => {
      throw new Error("asset store unavailable");
    });

    await expect(worker.fetch(new Request("https://write.subscript.to/"), env)).rejects.toThrow(
      "asset store unavailable",
    );
  });

  it("answers the cache flush path with Clear-Site-Data instead of an asset", async () => {
    const { env, fetch } = envWithAssets(async () => new Response("asset"));

    const response = await worker.fetch(new Request("https://write.subscript.to/cache-flush"), env);

    expect(fetch).not.toHaveBeenCalled();
    expect(response.status).toBe(204);
    expect(response.headers.get("clear-site-data")).toBe('"cache"');
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
