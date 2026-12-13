-- Short Code is no longer part of Weaver Master. Remove it from existing JSON details.
UPDATE "weavers"
SET "details" = "details" - 'shortCode',
    "row_updated_time" = now()
WHERE "details" ? 'shortCode';
