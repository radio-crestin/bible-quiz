-- Who looks after this domain, besides the one that OWNER_EMAIL names: src/worker/auth.ts. An email here opens nothing until it is proven to be theirs.
CREATE TABLE owner (email TEXT PRIMARY KEY CHECK (email = lower(email)), added_at BIGINT NOT NULL);
