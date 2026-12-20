-- Live updates: tell the API, the moment a write commits, which table changed.
--
-- Statement-level triggers (one notification per statement, not per row) call pg_notify on the
-- "pava_changes" channel with just the table name. Postgres delivers a notification when the
-- transaction commits, and collapses identical ones inside one transaction, so a sale that touches
-- six tables produces six short messages, once, after it is saved. Nothing is sent for a rolled-back write.
--
-- The payload carries no data on purpose: the API decides what each signed-in person may see.
--
-- Additive only. To undo: DROP TRIGGER pava_live_notify ON each table below, then
-- DROP FUNCTION pava_notify_change().

CREATE OR REPLACE FUNCTION pava_notify_change() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('pava_changes', TG_TABLE_NAME);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'Document', 'DocumentItem', 'DocumentPayment', 'DocumentEditRequest',
    'Return', 'ReturnItem',
    'Product', 'ProductFamily',
    'InventoryBatch', 'InventoryMovement', 'InventoryReceipt',
    'Customer', 'CustomerLedgerEntry',
    'Contact', 'Lead', 'Expense'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS pava_live_notify ON %I', t);
    EXECUTE format(
      'CREATE TRIGGER pava_live_notify AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH STATEMENT EXECUTE FUNCTION pava_notify_change()',
      t
    );
  END LOOP;
END
$$;
