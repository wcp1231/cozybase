import { open } from 'node:fs/promises';

const IMAGE_EXTENSIONS: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

// PNG magic bytes: 89 50 4E 47
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
// JPEG magic bytes: FF D8 FF
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);
// GIF magic bytes: GIF8
const GIF_MAGIC = Buffer.from('GIF8', 'ascii');
// WebP magic: RIFF....WEBP
const RIFF_MAGIC = Buffer.from('RIFF', 'ascii');
const WEBP_MAGIC = Buffer.from('WEBP', 'ascii');

export async function detectSupportedImageMimeType(filePath: string): Promise<string | null> {
  // First try by extension
  const ext = filePath.toLowerCase().match(/\.[^.]+$/)?.[0];
  if (ext && IMAGE_EXTENSIONS[ext]) {
    return IMAGE_EXTENSIONS[ext];
  }

  // Then try by magic bytes
  let fileHandle;
  try {
    fileHandle = await open(filePath, 'r');
    const buffer = Buffer.alloc(12);
    const { bytesRead } = await fileHandle.read(buffer, 0, 12, 0);
    if (bytesRead < 4) {
      return null;
    }

    if (buffer.subarray(0, 4).equals(PNG_MAGIC)) return 'image/png';
    if (buffer.subarray(0, 3).equals(JPEG_MAGIC)) return 'image/jpeg';
    if (buffer.subarray(0, 4).equals(GIF_MAGIC)) return 'image/gif';
    if (
      bytesRead >= 12 &&
      buffer.subarray(0, 4).equals(RIFF_MAGIC) &&
      buffer.subarray(8, 12).equals(WEBP_MAGIC)
    ) {
      return 'image/webp';
    }

    return null;
  } catch {
    return null;
  } finally {
    await fileHandle?.close();
  }
}
