-- The pictures and videos that people add to their quizzes. The files themselves are elsewhere (src/files.ts), under the same id, which cannot be guessed.
-- owner_id: who sent it; empty once their account is gone. state: 'coming' while it is sent, 'making' while it is made ready, then 'ready' or 'failed' (and `why`).
-- size: the room it takes in all its versions, or may take while it is on its way, in bytes. unused_since: when it was first seen that no quiz has it.
CREATE TABLE media (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES "user" (id) ON DELETE SET NULL,
  state TEXT NOT NULL,
  why TEXT,
  kind TEXT,
  sent BIGINT NOT NULL,
  size BIGINT NOT NULL,
  width INTEGER,
  height INTEGER,
  seconds DOUBLE PRECISION,
  sound INTEGER,
  made_at BIGINT NOT NULL,
  unused_since BIGINT
);
CREATE INDEX media_owner ON media (owner_id);

-- Which of them a quiz has, whoever wrote it there.
CREATE FUNCTION quiz_media(data TEXT) RETURNS TEXT[] LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(array_agg(DISTINCT s -> 'media' ->> 'id') FILTER (WHERE s -> 'media' ->> 'id' IS NOT NULL), '{}') FROM json_array_elements(data::json -> 'slides') s
$$;
ALTER TABLE quiz ADD COLUMN media TEXT[] GENERATED ALWAYS AS (quiz_media(data)) STORED;
CREATE INDEX quiz_media_ids ON quiz USING gin (media);
