-- The tables behind connecting an app (Claude, ChatGPT, Cursor) with Harvous's own sign-in.
-- Additive, and unused until CONNECTOR_SIGN_IN=harvous is set on Fly.
-- Apply after create-auth-tables.sql, with the "Database change" workflow, before turning that on.

CREATE TABLE IF NOT EXISTS "AuthConnectClients" (
  "id" text PRIMARY KEY NOT NULL,
  "clientId" text NOT NULL CONSTRAINT "AuthConnectClients_clientId_unique" UNIQUE,
  "clientSecret" text,
  "clientDiscoveryId" text,
  "disabled" boolean DEFAULT false,
  "skipConsent" boolean,
  "enableEndSession" boolean,
  "subjectType" text,
  "scopes" text[],
  "clientCredentialsScopes" text[],
  "userId" text REFERENCES "AuthUsers" ("id") ON DELETE CASCADE,
  "createdAt" timestamp with time zone,
  "updatedAt" timestamp with time zone,
  "name" text,
  "uri" text,
  "icon" text,
  "contacts" text[],
  "tos" text,
  "policy" text,
  "softwareId" text,
  "softwareVersion" text,
  "softwareStatement" text,
  "redirectUris" text[] NOT NULL,
  "postLogoutRedirectUris" text[],
  "backchannelLogoutUri" text,
  "backchannelLogoutSessionRequired" boolean,
  "tokenEndpointAuthMethod" text,
  "applicationType" text,
  "jwks" text,
  "jwksUri" text,
  "grantTypes" text[],
  "responseTypes" text[],
  "requirePKCE" boolean,
  "dpopBoundAccessTokens" boolean,
  "referenceId" text,
  "metadata" jsonb
);
CREATE INDEX IF NOT EXISTS "AuthConnectClients_userIdIndex" ON "AuthConnectClients" ("userId");

CREATE TABLE IF NOT EXISTS "AuthConnectResources" (
  "id" text PRIMARY KEY NOT NULL,
  "identifier" text NOT NULL CONSTRAINT "AuthConnectResources_identifier_unique" UNIQUE,
  "name" text NOT NULL,
  "accessTokenTtl" integer,
  "refreshTokenTtl" integer,
  "signingAlgorithm" text,
  "signingKeyId" text,
  "allowedScopes" text[],
  "customClaims" jsonb,
  "dpopBoundAccessTokensRequired" boolean,
  "disabled" boolean DEFAULT false,
  "createdAt" timestamp with time zone,
  "updatedAt" timestamp with time zone,
  "policyVersion" integer DEFAULT 1,
  "metadata" jsonb
);

CREATE TABLE IF NOT EXISTS "AuthConnectClientResources" (
  "id" text PRIMARY KEY NOT NULL,
  "clientId" text NOT NULL REFERENCES "AuthConnectClients" ("clientId") ON DELETE CASCADE,
  "resourceId" text NOT NULL REFERENCES "AuthConnectResources" ("identifier") ON DELETE CASCADE,
  "metadata" jsonb,
  "createdAt" timestamp with time zone
);
CREATE UNIQUE INDEX IF NOT EXISTS "AuthConnectClientResources_clientId_resourceId_unique" ON "AuthConnectClientResources" ("clientId", "resourceId");
CREATE INDEX IF NOT EXISTS "AuthConnectClientResources_resourceIdIndex" ON "AuthConnectClientResources" ("resourceId");

CREATE TABLE IF NOT EXISTS "AuthConnectRefreshTokens" (
  "id" text PRIMARY KEY NOT NULL,
  "token" text NOT NULL,
  "clientId" text NOT NULL REFERENCES "AuthConnectClients" ("clientId") ON DELETE CASCADE,
  "sessionId" text REFERENCES "AuthSessions" ("id") ON DELETE SET NULL,
  "userId" text NOT NULL REFERENCES "AuthUsers" ("id") ON DELETE CASCADE,
  "referenceId" text,
  "authorizationCodeId" text,
  "resources" text[],
  "requestedUserInfoClaims" text[],
  "expiresAt" timestamp with time zone NOT NULL,
  "createdAt" timestamp with time zone NOT NULL,
  "revoked" timestamp with time zone,
  "rotatedAt" timestamp with time zone,
  "rotationReplayResponse" text,
  "rotationReplayExpiresAt" timestamp with time zone,
  "authTime" timestamp with time zone,
  "confirmation" jsonb,
  "scopes" text[] NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "AuthConnectRefreshTokens_token_unique" ON "AuthConnectRefreshTokens" ("token");
CREATE INDEX IF NOT EXISTS "AuthConnectRefreshTokens_clientIdIndex" ON "AuthConnectRefreshTokens" ("clientId");
CREATE INDEX IF NOT EXISTS "AuthConnectRefreshTokens_sessionIdIndex" ON "AuthConnectRefreshTokens" ("sessionId");
CREATE INDEX IF NOT EXISTS "AuthConnectRefreshTokens_userIdIndex" ON "AuthConnectRefreshTokens" ("userId");
CREATE INDEX IF NOT EXISTS "AuthConnectRefreshTokens_authorizationCodeIdIndex" ON "AuthConnectRefreshTokens" ("authorizationCodeId");

CREATE TABLE IF NOT EXISTS "AuthConnectAccessTokens" (
  "id" text PRIMARY KEY NOT NULL,
  "token" text NOT NULL,
  "clientId" text NOT NULL REFERENCES "AuthConnectClients" ("clientId") ON DELETE CASCADE,
  "sessionId" text REFERENCES "AuthSessions" ("id") ON DELETE SET NULL,
  "userId" text REFERENCES "AuthUsers" ("id") ON DELETE CASCADE,
  "referenceId" text,
  "authorizationCodeId" text,
  "resources" text[],
  "requestedUserInfoClaims" text[],
  "refreshId" text REFERENCES "AuthConnectRefreshTokens" ("id") ON DELETE CASCADE,
  "expiresAt" timestamp with time zone NOT NULL,
  "createdAt" timestamp with time zone NOT NULL,
  "revoked" timestamp with time zone,
  "confirmation" jsonb,
  "scopes" text[] NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "AuthConnectAccessTokens_token_unique" ON "AuthConnectAccessTokens" ("token");
CREATE INDEX IF NOT EXISTS "AuthConnectAccessTokens_clientIdIndex" ON "AuthConnectAccessTokens" ("clientId");
CREATE INDEX IF NOT EXISTS "AuthConnectAccessTokens_sessionIdIndex" ON "AuthConnectAccessTokens" ("sessionId");
CREATE INDEX IF NOT EXISTS "AuthConnectAccessTokens_userIdIndex" ON "AuthConnectAccessTokens" ("userId");
CREATE INDEX IF NOT EXISTS "AuthConnectAccessTokens_refreshIdIndex" ON "AuthConnectAccessTokens" ("refreshId");
CREATE INDEX IF NOT EXISTS "AuthConnectAccessTokens_authorizationCodeIdIndex" ON "AuthConnectAccessTokens" ("authorizationCodeId");

CREATE TABLE IF NOT EXISTS "AuthConnectConsents" (
  "id" text PRIMARY KEY NOT NULL,
  "clientId" text NOT NULL REFERENCES "AuthConnectClients" ("clientId") ON DELETE CASCADE,
  "userId" text REFERENCES "AuthUsers" ("id") ON DELETE CASCADE,
  "referenceId" text,
  "resources" text[],
  "requestedUserInfoClaims" text[],
  "scopes" text[] NOT NULL,
  "createdAt" timestamp with time zone,
  "updatedAt" timestamp with time zone
);
CREATE INDEX IF NOT EXISTS "AuthConnectConsents_clientIdIndex" ON "AuthConnectConsents" ("clientId");
CREATE INDEX IF NOT EXISTS "AuthConnectConsents_userIdIndex" ON "AuthConnectConsents" ("userId");

CREATE TABLE IF NOT EXISTS "AuthConnectAssertions" (
  "id" text PRIMARY KEY NOT NULL,
  "expiresAt" timestamp with time zone NOT NULL
);
CREATE INDEX IF NOT EXISTS "AuthConnectAssertions_expiresAtIndex" ON "AuthConnectAssertions" ("expiresAt");
