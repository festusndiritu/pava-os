-- The eTIMS invoice number, typed in after a sale is rung up on eTIMS by hand.
ALTER TABLE "Document" ADD COLUMN "etimsInvoiceNo" TEXT;
