import { ogImage } from "./og-image";
import { socialMeta } from "./social-meta";
import { saveReaction } from "./reactions";
import { reactionsReport } from "./reactions-report";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  REACTIONS_REPORT_KEY?: string;
}

// The /.netlify/functions/ paths are kept so pages readers already have open
// (and the home-screen copies) keep working.
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/.netlify/functions/reactions") return saveReaction(request, env.DB);
    if (pathname === "/.netlify/functions/reactions-report") {
      return reactionsReport(request, env.DB, env.REACTIONS_REPORT_KEY);
    }
    if (pathname.startsWith("/og-image/")) return ogImage(request);
    if (pathname.startsWith("/read/")) return socialMeta(request, env.ASSETS);
    const response = await env.ASSETS.fetch(request);
    if (!pathname.startsWith("/assets/")) return response;
    // A script or style that a newer publish removed must not come back as the home
    // page, or the browser would keep that page in place of the file for a year.
    if (response.headers.get("content-type")?.startsWith("text/html")) {
      return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    }
    // These names change whenever their contents do, so a browser may keep them.
    // Set here because public/_headers does not reach every response a Worker returns.
    const kept = new Response(response.body, response);
    kept.headers.set("cache-control", "public, max-age=31536000, immutable");
    return kept;
  },
};
