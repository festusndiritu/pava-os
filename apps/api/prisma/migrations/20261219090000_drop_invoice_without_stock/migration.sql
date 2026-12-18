-- Fulfilment (shop stock vs supplied elsewhere) replaced selling beyond recorded stock.
ALTER TABLE "User" DROP COLUMN "canInvoiceWithoutStock";
