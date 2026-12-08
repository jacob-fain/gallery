-- A 3840px WebP for screens where the 1920px web size would be stretched
-- (4K, Retina). Null for a photo whose original is no wider than the web
-- size, and for older photos until scripts/backfill-large.ts renders theirs.
ALTER TABLE photos ADD COLUMN s3_large_key TEXT;
