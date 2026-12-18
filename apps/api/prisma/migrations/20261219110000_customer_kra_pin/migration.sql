-- Customers get a KRA PIN and lose their location and address. Anything already typed into location
-- or address is kept by moving it into the notes first, so nothing is lost.

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN "kraPin" TEXT;

-- Keep what was in location / address
UPDATE "Customer"
SET "notes" = concat_ws(
    E'\n',
    NULLIF(btrim("notes"), ''),
    CASE WHEN NULLIF(btrim("location"), '') IS NOT NULL THEN 'Location: ' || btrim("location") END,
    CASE WHEN NULLIF(btrim("address"), '') IS NOT NULL THEN 'Address: ' || btrim("address") END
)
WHERE NULLIF(btrim("location"), '') IS NOT NULL OR NULLIF(btrim("address"), '') IS NOT NULL;

-- AlterTable
ALTER TABLE "Customer" DROP COLUMN "location",
DROP COLUMN "address";
