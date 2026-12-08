/**
 * Renders the 3840px large size for photos uploaded before it existed.
 *
 * Every photo wider than the web size with no large key gets one, written
 * next to its web file as large.webp, then the key is recorded. Photos no
 * wider than the web size need none: their web file is already full size.
 * Re-running picks up only what is still missing, so a run that stops part
 * way is finished by running it again.
 *
 * Dry run by default: it lists the photos it would render and writes
 * nothing. With --apply it renders and uploads. Originals are never written.
 *
 * Run inside the backend container, which has the database and S3 settings:
 *   node dist/scripts/backfillLarge.js
 *   node dist/scripts/backfillLarge.js --apply
 */

export const WEB_MAX_WIDTH = 1920;

export interface LargeRow {
  id: string;
  s3_key: string;
  s3_web_key: string;
  s3_thumbnail_key: string;
  width: number;
}

/**
 * The large file goes in the folder that already holds the photo's files.
 * Neither id can rebuild it: the folder is named by its own UUID, and the
 * gallery id is null for an unassigned photo and stale for a moved one.
 */
export function largeKeyFor(row: LargeRow): string | null {
  const slash = row.s3_web_key.lastIndexOf('/');
  if (slash <= 0) return null;
  const key = `${row.s3_web_key.slice(0, slash)}/large.webp`;
  // Never write over one of the photo's existing files.
  return [row.s3_key, row.s3_web_key, row.s3_thumbnail_key].includes(key) ? null : key;
}

export interface Deps {
  /** Photos with no large key, wider than the web size. */
  listPhotos(): Promise<LargeRow[]>;
  readAll(key: string): Promise<Buffer>;
  renderLarge(buffer: Buffer): Promise<{ buffer: Buffer; width: number } | null>;
  upload(buffer: Buffer, key: string, contentType: string): Promise<void>;
  recordKey(id: string, key: string): Promise<void>;
  log(line: string): void;
}

export async function run(deps: Deps, apply: boolean) {
  const rows = await deps.listPhotos();
  let done = 0;
  let failed = 0;
  let skipped = 0;
  for (const row of rows) {
    const key = largeKeyFor(row);
    if (!key) {
      failed += 1;
      deps.log(`REFUSE ${row.id}: no safe folder for large.webp`);
      continue;
    }
    if (!apply) {
      deps.log(`WOULD RENDER ${row.id} -> ${key}`);
      continue;
    }
    try {
      const large = await deps.renderLarge(await deps.readAll(row.s3_key));
      if (!large) {
        skipped += 1;
        deps.log(`SKIP ${row.id}: original is no wider than ${WEB_MAX_WIDTH}px`);
        continue;
      }
      await deps.upload(large.buffer, key, 'image/webp');
      // Last, so a photo that failed part way is still listed on a re-run.
      await deps.recordKey(row.id, key);
      done += 1;
      deps.log(`RENDERED ${row.id} ${large.width}px, ${Math.round(large.buffer.length / 1024)} KB`);
    } catch (err) {
      failed += 1;
      deps.log(`FAILED ${row.id}: ${(err as Error).message}`);
    }
  }
  deps.log(
    apply
      ? `${rows.length} photos listed, ${done} rendered, ${skipped} skipped, ${failed} failed.`
      : `${rows.length} photos would be rendered. Dry run: nothing was written.`
  );
  return { listed: rows.length, done, skipped, failed };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const { GetObjectCommand } = await import('@aws-sdk/client-s3');
  const { s3Client, S3_BUCKET } = await import('../config/s3');
  const { query } = await import('../config/db');
  const s3 = await import('../services/s3Service');
  const { renderLarge } = await import('../services/imageService');

  await run(
    {
      listPhotos: async () =>
        (
          await query(
            `SELECT id, s3_key, s3_web_key, s3_thumbnail_key, width FROM photos
             WHERE s3_large_key IS NULL AND width > $1 ORDER BY uploaded_at`,
            [WEB_MAX_WIDTH]
          )
        ).rows,
      readAll: async (key) => {
        const res = await s3Client.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }));
        return Buffer.from(await res.Body!.transformToByteArray());
      },
      renderLarge,
      upload: s3.uploadFile,
      recordKey: async (id, key) => {
        await query('UPDATE photos SET s3_large_key = $1 WHERE id = $2 AND s3_large_key IS NULL', [key, id]);
      },
      log: (line) => console.log(line),
    },
    apply
  ).then((result) => {
    if (result.failed > 0) process.exitCode = 1;
  });
}

if (require.main === module) {
  main().then(
    () => process.exit(process.exitCode ?? 0),
    (err) => {
      console.error(err);
      process.exit(1);
    }
  );
}
