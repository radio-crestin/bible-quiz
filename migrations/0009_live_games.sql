-- The games being played, and when each does its next thing: src/host/live.ts. The site made these itself as it started until now, so an older one has them already.
-- One process plays the games of all domains, so they are in the main one's part of the database.
CREATE TABLE IF NOT EXISTS public.live (kind TEXT NOT NULL, name TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (kind, name, key));
CREATE TABLE IF NOT EXISTS public.live_alarm (kind TEXT NOT NULL, name TEXT NOT NULL, at BIGINT NOT NULL, PRIMARY KEY (kind, name));
