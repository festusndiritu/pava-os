-- A merged invoice gathers several of one customer's open invoices so they can be paid once.
ALTER TYPE "DocumentStatus" ADD VALUE 'MERGED';

ALTER TABLE "Document" ADD COLUMN "mergedIntoId" TEXT;

CREATE INDEX "Document_mergedIntoId_idx" ON "Document"("mergedIntoId");

ALTER TABLE "Document" ADD CONSTRAINT "Document_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
