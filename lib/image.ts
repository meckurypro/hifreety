// Centre-crops to a square, resizes to 512px and re-encodes as JPEG (this also drops EXIF/location data).
export async function toAvatarJpeg(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height); const out = 512;
  const c = document.createElement('canvas'); c.width = out; c.height = out;
  const ctx = c.getContext('2d'); if (!ctx) throw new Error('canvas');
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
  bmp.close();
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', 0.85));
}
