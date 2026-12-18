-- The audit trail no longer records routine sign-ins and sign-outs or edits to categories, brands and units:
-- they buried the entries that matter. Clear out the ones already written. Failed sign-ins are kept.
DELETE FROM "AuditLog"
WHERE "action" IN ('auth.login', 'auth.logout')
   OR "action" LIKE 'category.%'
   OR "action" LIKE 'brand.%'
   OR "action" LIKE 'unit.%';
