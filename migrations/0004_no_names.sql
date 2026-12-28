-- Nothing about a person that the site does not need. Whoever has an account gets a random nickname when they next open the panel.
UPDATE user SET name = '', image = NULL;
UPDATE session SET ipAddress = NULL, userAgent = NULL;
UPDATE account SET accessToken = NULL, refreshToken = NULL, idToken = NULL;
