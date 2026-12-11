/** Stored images (logo) are resized by the screen first; anything bigger is a bug or abuse. */
export const MAX_IMAGE_BYTES = 300 * 1024;

/**
 * Base64 → Buffer, accepting only real JPEG or PNG data (checked by its first bytes, not by
 * what the caller claims) within the size limit.
 */
export function decodeImage(base64: string): Buffer {
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length === 0) throw new Error("The image is empty.");
  if (buffer.length > MAX_IMAGE_BYTES) throw new Error("The image is too large. Choose a smaller picture.");
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (!isJpeg && !isPng) throw new Error("Only JPG or PNG pictures can be used.");
  return buffer;
}

/** "" or whitespace → null, so optional text fields never store empty strings. */
export function blankToNull(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
