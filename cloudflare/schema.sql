-- One row per reader per devotional. A reader who changes their answer updates
-- their row instead of adding a second vote. visitor_id is a random ID made in
-- the reader's browser; no name, IP address, or other personal detail is kept.
CREATE TABLE IF NOT EXISTS devotional_reactions (
  id          integer PRIMARY KEY,
  series_slug text    NOT NULL,
  day         integer NOT NULL CHECK (day > 0),
  reaction    text    NOT NULL CHECK (reaction IN ('spoke', 'helpful', 'okay', 'not_today')),
  visitor_id  text    NOT NULL,
  created_at  text    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  text    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (series_slug, day, visitor_id)
);
