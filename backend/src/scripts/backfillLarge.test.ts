import { describe, expect, it, vi } from 'vitest';
import { largeKeyFor, run, type Deps, type LargeRow } from './backfillLarge';

const row = (id: string, over: Partial<LargeRow> = {}): LargeRow => ({
  id,
  s3_key: `galleries/g/${id}-dir/original.jpg`,
  s3_web_key: `galleries/g/${id}-dir/web.webp`,
  s3_thumbnail_key: `galleries/g/${id}-dir/thumb.webp`,
  width: 6000,
  ...over,
});

const deps = (rows: LargeRow[], over: Partial<Deps> = {}) => {
  const d: Deps = {
    listPhotos: async () => rows,
    readAll: vi.fn(async () => Buffer.from('original')),
    renderLarge: vi.fn(async () => ({ buffer: Buffer.alloc(2048), width: 3840 })),
    upload: vi.fn(async () => undefined),
    recordKey: vi.fn(async () => undefined),
    log: () => undefined,
    ...over,
  };
  return d;
};

describe('largeKeyFor', () => {
  it("puts large.webp in the web file's folder", () => {
    expect(largeKeyFor(row('a'))).toBe('galleries/g/a-dir/large.webp');
  });

  it('refuses a key that would overwrite one of the photo’s files', () => {
    expect(largeKeyFor(row('a', { s3_key: 'galleries/g/a-dir/large.webp' }))).toBeNull();
    expect(largeKeyFor(row('a', { s3_web_key: 'web.webp' }))).toBeNull();
  });
});

describe('run', () => {
  it('writes nothing on a dry run', async () => {
    const d = deps([row('a'), row('b')]);
    const result = await run(d, false);
    expect(result.listed).toBe(2);
    expect(d.readAll).not.toHaveBeenCalled();
    expect(d.upload).not.toHaveBeenCalled();
    expect(d.recordKey).not.toHaveBeenCalled();
  });

  it('renders from the original, uploads, then records the key', async () => {
    const d = deps([row('a')]);
    const result = await run(d, true);
    expect(d.readAll).toHaveBeenCalledWith('galleries/g/a-dir/original.jpg');
    expect(d.upload).toHaveBeenCalledWith(expect.any(Buffer), 'galleries/g/a-dir/large.webp', 'image/webp');
    expect(d.recordKey).toHaveBeenCalledWith('a', 'galleries/g/a-dir/large.webp');
    expect(result).toMatchObject({ done: 1, failed: 0 });
  });

  it('records no key when the upload fails, so a re-run retries it', async () => {
    const d = deps([row('a')], { upload: vi.fn(async () => Promise.reject(new Error('S3 down'))) });
    const result = await run(d, true);
    expect(d.recordKey).not.toHaveBeenCalled();
    expect(result.failed).toBe(1);
  });

  it('skips an original no wider than the web size', async () => {
    const d = deps([row('a')], { renderLarge: vi.fn(async () => null) });
    const result = await run(d, true);
    expect(d.upload).not.toHaveBeenCalled();
    expect(result.skipped).toBe(1);
  });
});
