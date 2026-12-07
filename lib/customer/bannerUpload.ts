import { v2 as cloudinary } from 'cloudinary';
import { ValidationError } from '@/lib/errors';
import { ONBOARDING_ALLOWED_FORMATS, validateOnboardingImage } from '@/lib/onboardingUpload';
import { BANNER_MAX_EDGE, BANNER_UPLOAD_FOLDER } from '@/lib/customer/banner';

// Storing the couple's banner photo (7 Dec 2026). Server only. Same checks as business profile photos: the type is decided from the
// file's own bytes (JPEG / PNG / WebP, under 4 MB) and only a scaled-down copy is kept. Folder and file name are chosen here.
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export async function storeBannerPhoto(file: FormDataEntryValue | null): Promise<string> {
  if (!(file instanceof File)) throw new ValidationError('Choose a photo to upload');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = validateOnboardingImage(file.type, bytes);
  if (!check.ok) throw new ValidationError(check.error);
  const result = await new Promise<{ secure_url?: string }>((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          folder: BANNER_UPLOAD_FOLDER,
          resource_type: 'image',
          allowed_formats: ONBOARDING_ALLOWED_FORMATS,
          tags: ['wedding-banner'],
          use_filename: false,
          unique_filename: true,
          overwrite: false,
          transformation: [{ width: BANNER_MAX_EDGE, height: BANNER_MAX_EDGE, crop: 'limit', quality: 'auto:good' }],
        },
        (error, res) => (error || !res ? reject(error ?? new Error('Empty Cloudinary response')) : resolve(res as { secure_url?: string }))
      )
      .end(Buffer.from(bytes));
  });
  if (!result.secure_url?.startsWith('https://')) throw new Error('Cloudinary returned no https URL');
  return result.secure_url;
}

// When a photo is replaced or removed, the old file is deleted too, so each wedding keeps at most one banner photo. Best effort:
// only a file in our own banner folder, and a failure here never stops the change the couple made.
export async function deleteBannerPhoto(url: string | null | undefined): Promise<void> {
  if (!url) return;
  const at = url.indexOf(`/${BANNER_UPLOAD_FOLDER}/`);
  if (at < 0 || !url.startsWith(`https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`)) return;
  const publicId = url.slice(at + 1).replace(/\.[A-Za-z0-9]+$/, '');
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
  } catch {
    /* left in the folder; harmless */
  }
}
