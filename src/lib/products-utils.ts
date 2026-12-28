// FIX-C-001: Product helpers — extracted VERBATIM from products-client.tsx.
// Pure logic (validation, image removal, compression) outside the component.
import { createClient } from '@/lib/supabase/client';

/** Per-field validation errors */
export type FieldErrors = {
  name?: string;
  price?: string;
};

export function validateProduct(name: string, price: string): FieldErrors {
  const errors: FieldErrors = {};
  if (!name.trim()) {
    errors.name = 'الاسم مطلوب';
  } else if (name.trim().length < 2) {
    errors.name = 'الاسم يجب أن يكون حرفين على الأقل';
  }
  const parsedPrice = Number(price);
  if (!price.trim()) {
    errors.price = 'السعر مطلوب';
  } else if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
    errors.price = 'السعر غير صالح — أدخل رقماً صحيحاً';
  }
  return errors;
}

/** Best-effort: delete the storage object behind a product image URL (ignore failures) */
export async function removeProductImage(url: string | null | undefined) {
  if (!url) return;
  const marker = '/product-images/';
  const idx = url.indexOf(marker);
  if (idx === -1) return;
  const path = url.slice(idx + marker.length).split('?')[0];
  if (!path) return;
  try {
    const supabase = createClient();
    await supabase.storage.from('product-images').remove([path]);
  } catch {
    // best-effort — an orphaned object is preferable to failing the UI action
  }
}

/** Compress large product images to a WebP thumbnail (≤1024px). */
export async function compressImage(file: File): Promise<File> {
  if (file.size <= 300 * 1024) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= 500 * 1024) return file;
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  // `toBlob(…, 'image/webp')` does NOT fail on a browser that cannot encode WebP — it hands
  // back a PNG and the type was simply believed. That shipped 1.4–1.8MB PNGs named ".webp",
  // and decoding them inside the image optimizer is what OOM-killed the 512MB free instance.
  // Ask for WebP, then verify the answer before naming the file.
  const encode = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

  let blob = await encode('image/webp', 0.85);
  if (blob && blob.type !== 'image/webp') {
    blob = (await encode('image/jpeg', 0.85)) ?? blob;
  }
  if (!blob) return file;
  // JPEG is the universal fallback: every canvas implementation can encode it.
  const type = blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const ext = type === 'image/webp' ? '.webp' : '.jpg';
  return new File([blob], file.name.replace(/\.[^.]+$/, ext), { type });
}

/**
 * M5: after any product/category mutation, purge the public menu cache for
 * this project so the live QR menu reflects the change immediately instead of
 * after the 60s ISR window. Fire-and-forget — cache purge must never block or
 * fail the user's action. The endpoint re-checks membership server-side.
 * FIX-C-003 (audit 2.4): moved verbatim from products-client.tsx — now needed
 * by the extracted bulk/category hooks as well as the parent.
 */
export function revalidateMenuCache(projectId: string) {
  void fetch('/api/revalidate-menu', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId }),
  }).catch(() => {});
}
