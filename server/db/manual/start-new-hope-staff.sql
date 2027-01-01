-- New Hope Assembly of God's own staff list, started by hand.
-- Its organization was made in Clerk's development instance, which the live app can't read, and the
-- spaces belong to Derek's development account. So there is nothing to copy: this starts the list
-- with Derek's live account as its admin (Derek, 2027-01-01: "Use Harvous's own lists").
-- Apply after create-church-staff.sql and before turning on CHURCH_ROSTER. Safe to run twice.

INSERT INTO "ChurchStaffRosters" ("orgId", "source", "createdAt")
SELECT c."orgId", 'harvous', now()
FROM "Churches" c
WHERE c."orgId" = 'org_3GyrCAz5YiZK2p2IJPUwJZLGo8p'
ON CONFLICT DO NOTHING;

INSERT INTO "ChurchStaff" ("id", "orgId", "userId", "role", "createdAt")
SELECT 'chstf_' || gen_random_uuid(), r."orgId", u."userId", 'org:admin', now()
FROM "ChurchStaffRosters" r
JOIN "UserMetadata" u ON u."userId" = 'user_35FUJeLEI2L0gRjCJqIIbNWraRK'
WHERE r."orgId" = 'org_3GyrCAz5YiZK2p2IJPUwJZLGo8p'
ON CONFLICT DO NOTHING;

SELECT 'REPORT New Hope staff on the list (1 expected): ' || count(*)
FROM "ChurchStaff" WHERE "orgId" = 'org_3GyrCAz5YiZK2p2IJPUwJZLGo8p' AND "role" = 'org:admin';

SELECT 'REPORT New Hope leaders who are not on it (0 expected, they would lose access): ' || count(DISTINCT m."userId")
FROM "SpaceMemberships" m
JOIN "Spaces" s ON s."id" = m."spaceId"
WHERE s."orgId" = 'org_3GyrCAz5YiZK2p2IJPUwJZLGo8p' AND s."deletedAt" IS NULL
  AND m."role" = 'leader' AND m."grantSource" IS DISTINCT FROM 'grant'
  AND m."userId" NOT IN (SELECT "userId" FROM "ChurchStaff" WHERE "orgId" = s."orgId");

SELECT 'REPORT other churches without a list: ' || count(*)
FROM "Churches" c WHERE c."isActive" AND c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "ChurchStaffRosters" r WHERE r."orgId" = c."orgId");
