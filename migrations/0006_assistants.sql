-- An assistant works on quizzes and stays connected, nothing more. Those registered before could also ask for the person's email and name: no longer. They stay connected.
UPDATE oauthClient SET scopes = '["offline_access"]', clientCredentialsScopes = NULL;
UPDATE oauthConsent SET scopes = '["offline_access"]', requestedUserInfoClaims = NULL;
UPDATE oauthRefreshToken SET scopes = '["offline_access"]', requestedUserInfoClaims = NULL, rotationReplayResponse = NULL, rotationReplayExpiresAt = NULL;
DELETE FROM oauthAccessToken;
