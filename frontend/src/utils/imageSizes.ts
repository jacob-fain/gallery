import type { PublicPhoto } from '../types';

// Mirrors IMAGE_SIZES in backend/src/services/imageService.ts. The backend
// resizes with withoutEnlargement, so a derived size is never wider than the
// original: a 1500px original has a 1500px "web" file, not a 1920px one.
const THUMBNAIL_MAX_WIDTH = 600;
const WEB_MAX_WIDTH = 1920;
const LARGE_MAX_WIDTH = 3840;

export interface ImageCandidate {
  src: string;
  width: number;
  height: number;
}

type PhotoFiles = Pick<PublicPhoto, 'width' | 'height'> & {
  thumbnailUrl?: string;
  webUrl?: string;
  largeUrl?: string;
};

/**
 * The derived images of a photo at their real pixel sizes, smallest first,
 * without duplicates. The large size lets a 4K or Retina screen draw a big
 * tile at its full resolution. Originals are never included: they can be
 * tens of megabytes and are only for zoom and downloads.
 */
export function derivedImages(photo: PhotoFiles): ImageCandidate[] {
  const candidates: ImageCandidate[] = [];
  if (!photo.width || !photo.height) return candidates;
  const ratio = photo.height / photo.width;

  const add = (src: string | undefined, maxWidth: number) => {
    if (!src) return;
    const width = Math.min(maxWidth, photo.width);
    if (candidates.some((c) => c.width === width)) return;
    candidates.push({ src, width, height: Math.round(width * ratio) });
  };

  add(photo.thumbnailUrl, THUMBNAIL_MAX_WIDTH);
  add(photo.webUrl, WEB_MAX_WIDTH);
  add(photo.largeUrl, LARGE_MAX_WIDTH);
  return candidates;
}

export interface ResponsiveImage {
  src: string;
  srcSet?: string;
  // Absent when the API sent no dimensions; the image then sizes itself on
  // load, as it did before dimensions existed.
  width?: number;
  height?: number;
}

/**
 * The attributes for a plain <img> of a photo: the smallest derived image as
 * the fallback src, every derived size in the srcset, and the intrinsic size
 * so the browser reserves the box before any bytes arrive. Pair it with a
 * `sizes` that matches the layout, or the browser assumes 100vw.
 */
export function responsiveImage(photo: PhotoFiles): ResponsiveImage {
  const candidates = derivedImages(photo);
  const largest = candidates[candidates.length - 1];
  if (!largest) return { src: photo.webUrl || photo.thumbnailUrl || '' };
  return {
    src: candidates[0].src,
    srcSet: candidates.map((c) => `${c.src} ${c.width}w`).join(', '),
    width: largest.width,
    height: largest.height,
  };
}
