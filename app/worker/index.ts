export interface Env {
  ASSETS: Fetcher;
}

/** Fetched by the editor when opening local storage stalls behind a page in the back/forward cache. */
export const cacheFlushPath = "/cache-flush";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname === cacheFlushPath) {
      return new Response(null, {
        status: 204,
        headers: { "Cache-Control": "no-store", "Clear-Site-Data": '"cache"' },
      });
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
