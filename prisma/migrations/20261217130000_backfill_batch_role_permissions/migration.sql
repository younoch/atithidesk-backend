-- T31: give existing organizations the new batch permission keys
-- (progress.md → Production batches → Permissions). Only keys that are
-- missing are appended, so rerunning changes nothing. The organizationRoles
-- marker moves only for organizations whose rows actually changed.

-- manager rows get all four keys.
WITH missing AS (
  SELECT o."id", o."organizationId",
         (SELECT array_agg(v.key) FROM (VALUES
            ('batch:read'), ('batch:write'), ('batch:sale'), ('batch-event:create')
          ) AS v(key)
          WHERE NOT (v.key = ANY(o."permissions"))) AS added
  FROM "OrganizationRole" o
  JOIN "Role" r ON r."id" = o."roleId"
  WHERE r."name" = 'manager'
),
updated AS (
  UPDATE "OrganizationRole" o
  SET "permissions" = o."permissions" || m.added
  FROM missing m
  WHERE o."id" = m."id" AND m.added IS NOT NULL
  RETURNING o."organizationId"
)
INSERT INTO "SyncMarker" ("organizationId", "resource", "changedAt")
SELECT DISTINCT "organizationId", 'organizationRoles'::"SyncResource",
       clock_timestamp() AT TIME ZONE 'UTC'
FROM updated
ON CONFLICT ("organizationId", "resource") DO UPDATE
SET "changedAt" = GREATEST(
  clock_timestamp() AT TIME ZONE 'UTC',
  "SyncMarker"."changedAt" + interval '1 millisecond'
);

-- staff rows get batch:read and batch-event:create.
WITH missing AS (
  SELECT o."id", o."organizationId",
         (SELECT array_agg(v.key) FROM (VALUES
            ('batch:read'), ('batch-event:create')
          ) AS v(key)
          WHERE NOT (v.key = ANY(o."permissions"))) AS added
  FROM "OrganizationRole" o
  JOIN "Role" r ON r."id" = o."roleId"
  WHERE r."name" = 'staff'
),
updated AS (
  UPDATE "OrganizationRole" o
  SET "permissions" = o."permissions" || m.added
  FROM missing m
  WHERE o."id" = m."id" AND m.added IS NOT NULL
  RETURNING o."organizationId"
)
INSERT INTO "SyncMarker" ("organizationId", "resource", "changedAt")
SELECT DISTINCT "organizationId", 'organizationRoles'::"SyncResource",
       clock_timestamp() AT TIME ZONE 'UTC'
FROM updated
ON CONFLICT ("organizationId", "resource") DO UPDATE
SET "changedAt" = GREATEST(
  clock_timestamp() AT TIME ZONE 'UTC',
  "SyncMarker"."changedAt" + interval '1 millisecond'
);
