-- Leads become an ongoing relationship: a log of touches plus a soft follow-up, instead of a
-- won/lost pipeline. Existing notes move into the log; stage maps onto the new status.

CREATE TYPE "LeadStatus" AS ENUM ('PROSPECT', 'CUSTOMER', 'DORMANT');
CREATE TYPE "LeadTouchType" AS ENUM ('VISIT', 'CALL', 'WHATSAPP', 'PRICES_SENT', 'OTHER');

ALTER TABLE "Lead"
  ADD COLUMN "contactRole" TEXT,
  ADD COLUMN "interest" TEXT,
  ADD COLUMN "status" "LeadStatus" NOT NULL DEFAULT 'PROSPECT',
  ADD COLUMN "followUpHint" TEXT,
  ADD COLUMN "lastContactAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "Lead" SET "status" = 'CUSTOMER' WHERE "convertedCustomerId" IS NOT NULL OR "stage" = 'WON';
UPDATE "Lead" SET "status" = 'DORMANT' WHERE "stage" = 'LOST' AND "convertedCustomerId" IS NULL;
UPDATE "Lead" SET "lastContactAt" = "updatedAt";

CREATE TABLE "LeadInteraction" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "type" "LeadTouchType" NOT NULL DEFAULT 'CALL',
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadInteraction_pkey" PRIMARY KEY ("id")
);

INSERT INTO "LeadInteraction" ("id", "leadId", "type", "note", "createdById", "createdAt")
SELECT 'mig_' || "id", "id", 'OTHER', "notes", "createdById", "createdAt"
FROM "Lead"
WHERE "notes" IS NOT NULL AND btrim("notes") <> '';

ALTER TABLE "Lead" DROP COLUMN "notes", DROP COLUMN "stage", DROP COLUMN "expectedValue";
DROP TYPE "LeadStage";

CREATE INDEX "Lead_status_idx" ON "Lead"("status");
CREATE INDEX "Lead_followUpAt_idx" ON "Lead"("followUpAt");
CREATE INDEX "LeadInteraction_leadId_createdAt_idx" ON "LeadInteraction"("leadId", "createdAt");

ALTER TABLE "LeadInteraction" ADD CONSTRAINT "LeadInteraction_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadInteraction" ADD CONSTRAINT "LeadInteraction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
