-- Invoices can take several payments over time; record who took each one.
ALTER TABLE "DocumentPayment" ADD COLUMN "createdById" TEXT;
