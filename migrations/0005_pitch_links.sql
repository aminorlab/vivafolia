-- Pitch pack share links (ADMIN.md 10a). A link keeps the options chosen (destination, "Prepared for", period, blocks) and
-- shows live numbers when opened, like an organiser report link. Nothing about a visitor is stored.
CREATE TABLE pitch_links (
  token       TEXT PRIMARY KEY CHECK (length(token) >= 22),
  options     TEXT NOT NULL CHECK (json_valid(options)),
  created_by  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
