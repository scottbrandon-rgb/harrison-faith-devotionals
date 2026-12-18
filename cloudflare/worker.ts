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
    return env.ASSETS.fetch(request);
  },
};
