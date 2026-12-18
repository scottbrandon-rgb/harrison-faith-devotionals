// POST /.netlify/functions/reactions
// Records (or updates) one anonymous reader's reaction to a devotional.
// Body: { slug: string, day: number, reaction: ReactionKey, visitorId: uuid }

import { ogData } from "./og-data";

// Must match REACTIONS in src/App.tsx. ("okay" is still allowed by the table's
// CHECK constraint but is no longer offered.)
const REACTIONS = ["spoke", "helpful", "not_today"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export async function saveReaction(req: Request, db: D1Database): Promise<Response> {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) ?? {};
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const { slug, day, reaction, visitorId } = body;
  if (
    typeof slug !== "string" ||
    typeof day !== "number" ||
    !Number.isInteger(day) ||
    typeof reaction !== "string" ||
    !REACTIONS.includes(reaction) ||
    typeof visitorId !== "string" ||
    !UUID_RE.test(visitorId)
  ) {
    return json({ error: "Invalid reaction" }, 400);
  }

  // Only accept reactions for devotionals that exist and are already published.
  const entry = ogData[`${slug}/${day}`];
  if (!entry) return json({ error: "Unknown devotional" }, 404);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  if ((entry.publishDate ?? "") > today) return json({ error: "Not yet published" }, 403);

  try {
    await db
      .prepare(
        `INSERT INTO devotional_reactions (series_slug, day, reaction, visitor_id)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (series_slug, day, visitor_id)
         DO UPDATE SET reaction = excluded.reaction,
                       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      )
      .bind(slug, day, reaction, visitorId.toLowerCase())
      .run();
  } catch (err) {
    console.error("Failed to save reaction", err);
    return json({ error: "Could not save reaction" }, 500);
  }

  return json({ ok: true });
}
