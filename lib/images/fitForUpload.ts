// A phone photo is often 5–10 MB; our upload routes take 4 MB and keep a scaled-down copy anyway. So a large photo is scaled down
// in the browser first — nobody has to resize anything by hand, and less is sent over a mobile connection. Browser only.
export async function fitForUpload(file: File, maxEdge: number): Promise<File> {
  if (file.size <= 3 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file; // the server will say so if it is still too large
  }
}
