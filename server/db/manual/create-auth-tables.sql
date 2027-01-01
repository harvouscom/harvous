-- Better Auth's tables (Auth*), so sign-in can live in Harvous's own database instead of Clerk.
-- Additive, and unused until BETTER_AUTH=on is set on Fly.
-- Apply with the "Database change" workflow before turning that on.

CREATE TABLE IF NOT EXISTS "AuthUsers" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "firstName" text,
  "lastName" text,
  "email" text NOT NULL,
  "emailVerified" boolean DEFAULT false NOT NULL,
  "image" text,
  "importedFromClerkAt" timestamp with time zone,
  "createdAt" timestamp with time zone NOT NULL,
  "updatedAt" timestamp with time zone NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "AuthUsers_email_unique" ON "AuthUsers" ("email");

CREATE TABLE IF NOT EXISTS "AuthEmailAliases" (
  "email" text PRIMARY KEY NOT NULL,
  "userId" text NOT NULL REFERENCES "AuthUsers" ("id") ON DELETE CASCADE,
  "createdAt" timestamp with time zone NOT NULL,
  "removedAt" timestamp with time zone
);
CREATE INDEX IF NOT EXISTS "AuthEmailAliases_userIdIndex" ON "AuthEmailAliases" ("userId");

CREATE TABLE IF NOT EXISTS "AuthSessions" (
  "id" text PRIMARY KEY NOT NULL,
  "userId" text NOT NULL REFERENCES "AuthUsers" ("id") ON DELETE CASCADE,
  "token" text NOT NULL,
  "expiresAt" timestamp with time zone NOT NULL,
  "ipAddress" text,
  "userAgent" text,
  "createdAt" timestamp with time zone NOT NULL,
  "updatedAt" timestamp with time zone NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "AuthSessions_token_unique" ON "AuthSessions" ("token");
CREATE INDEX IF NOT EXISTS "AuthSessions_userIdIndex" ON "AuthSessions" ("userId");

CREATE TABLE IF NOT EXISTS "AuthAccounts" (
  "id" text PRIMARY KEY NOT NULL,
  "userId" text NOT NULL REFERENCES "AuthUsers" ("id") ON DELETE CASCADE,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamp with time zone,
  "refreshTokenExpiresAt" timestamp with time zone,
  "scope" text,
  "password" text,
  "createdAt" timestamp with time zone NOT NULL,
  "updatedAt" timestamp with time zone NOT NULL
);
CREATE INDEX IF NOT EXISTS "AuthAccounts_userIdIndex" ON "AuthAccounts" ("userId");

CREATE TABLE IF NOT EXISTS "AuthVerifications" (
  "id" text PRIMARY KEY NOT NULL,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expiresAt" timestamp with time zone NOT NULL,
  "createdAt" timestamp with time zone NOT NULL,
  "updatedAt" timestamp with time zone NOT NULL
);
CREATE INDEX IF NOT EXISTS "AuthVerifications_identifierIndex" ON "AuthVerifications" ("identifier");

CREATE TABLE IF NOT EXISTS "AuthPasskeys" (
  "id" text PRIMARY KEY NOT NULL,
  "userId" text NOT NULL REFERENCES "AuthUsers" ("id") ON DELETE CASCADE,
  "name" text,
  "publicKey" text NOT NULL,
  "credentialID" text NOT NULL,
  "counter" integer NOT NULL,
  "deviceType" text NOT NULL,
  "backedUp" boolean NOT NULL,
  "transports" text,
  "aaguid" text,
  "createdAt" timestamp with time zone
);
CREATE INDEX IF NOT EXISTS "AuthPasskeys_userIdIndex" ON "AuthPasskeys" ("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "AuthPasskeys_credentialID_unique" ON "AuthPasskeys" ("credentialID");
