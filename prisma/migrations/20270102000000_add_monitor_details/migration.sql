ALTER TABLE "monitor"
  ADD COLUMN "environment" TEXT NOT NULL DEFAULT 'Production'
    CHECK ("environment" IN ('Production', 'Staging', 'Development', 'Testing')),
  ADD COLUMN "type" TEXT NOT NULL DEFAULT 'REST API'
    CHECK ("type" IN ('REST API', 'GraphQL', 'Website', 'Other')),
  ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "description" VARCHAR(200);
