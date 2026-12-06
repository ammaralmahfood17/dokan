/**
 * A hard byte cap for JSON bodies on public endpoints.
 *
 * `Content-Length` is a claim, not a guarantee: a chunked request without it is
 * buffered whole by `request.json()` (up to the platform's 4.5 MB) even though
 * every route here is sized for 64 KB — an anonymous caller could spend the
 * function's memory before any validation ran.
 *
 * Kept dependency-free (a ReadableStream in, a string or null out) so the rule
 * is unit-tested instead of only exercised through a route.
 */
export const MAX_JSON_BODY_BYTES = 64_000;

export async function readCappedText(
  body: ReadableStream<Uint8Array> | null
): Promise<string | null> {
  if (!body) return '';
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_JSON_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } catch {
    return null;
  }
}
