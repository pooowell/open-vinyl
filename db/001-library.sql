CREATE TABLE IF NOT EXISTS vinyl_records (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  id text NOT NULL CHECK (length(id) BETWEEN 1 AND 600),
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object' AND data->>'id' = id),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS vinyl_records_user_created ON vinyl_records(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS vinyl_api_budgets (
  bucket text PRIMARY KEY,
  window_id bigint NOT NULL,
  count integer NOT NULL
);
-- This database has no browser-facing Data API. All queries run on the server,
-- authenticate the signed-in user, and scope every read and write by user_id.
