-- Contact roles become an editable list. The old free-text `role` and every tag are carried over as
-- roles (matched case-insensitively), then the old columns are dropped. Take a database backup
-- before deploying: dropping "tags" and "followUpAt" cannot be undone.

-- CreateTable
CREATE TABLE "ContactRole" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "ContactRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_ContactToContactRole" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ContactToContactRole_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContactRole_name_key" ON "ContactRole"("name");

-- CreateIndex
CREATE INDEX "_ContactToContactRole_B_index" ON "_ContactToContactRole"("B");

-- AddForeignKey
ALTER TABLE "_ContactToContactRole" ADD CONSTRAINT "_ContactToContactRole_A_fkey" FOREIGN KEY ("A") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ContactToContactRole" ADD CONSTRAINT "_ContactToContactRole_B_fkey" FOREIGN KEY ("B") REFERENCES "ContactRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: one role per distinct old role/tag text (first spelling wins).
INSERT INTO "ContactRole" ("id", "name")
SELECT gen_random_uuid()::text, picked.v
FROM (
    SELECT DISTINCT ON (lower(old.v)) old.v
    FROM (
        SELECT btrim("role") AS v FROM "Contact"
        UNION ALL
        SELECT btrim(t) AS v FROM "Contact", unnest("tags") AS t
    ) AS old
    WHERE old.v IS NOT NULL AND old.v <> ''
    ORDER BY lower(old.v), old.v
) AS picked;

-- Backfill: give every contact the roles that match its old role and tags.
INSERT INTO "_ContactToContactRole" ("A", "B")
SELECT DISTINCT c."id", r."id"
FROM "Contact" c
CROSS JOIN LATERAL (
    SELECT btrim(c."role") AS v
    UNION ALL
    SELECT btrim(t) FROM unnest(c."tags") AS t
) AS old
JOIN "ContactRole" r ON lower(r."name") = lower(old.v);

-- AlterTable
ALTER TABLE "Contact" DROP COLUMN "role",
DROP COLUMN "tags",
DROP COLUMN "followUpAt";
