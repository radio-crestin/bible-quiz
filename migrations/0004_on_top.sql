-- Whether this person wants to be on the online leaderboards: null until they answer, before their first online game or on the account page.
ALTER TABLE "user" ADD COLUMN "onTop" BOOLEAN;
