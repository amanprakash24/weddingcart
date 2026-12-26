import { randomUUID } from 'crypto';
import { v2 as cloudinary } from 'cloudinary';

// The founder's own photo or video for a content-desk post (26 Dec 2026), sent by the browser straight to Cloudinary (a
// video is too big for our own upload route), the same way as the registration tour video (lib/onboardingVideo.ts).
// A signature is for ONE file: the folder, a random name and "no overwrite" are fixed here, so it cannot be reused to put
// more files in our storage. Server only.
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export const CONTENT_UPLOAD_FOLDER = 'shaadishopping/content';
export const CONTENT_LIMITS = { image: 20 * 1024 * 1024, video: 300 * 1024 * 1024 } as const; // Cloudinary plan limits apply too
const FORMATS = { image: ['jpg', 'jpeg', 'png', 'webp', 'heic'], video: ['mp4', 'mov', 'webm'] } as const;

export function contentUploadSignature(kind: 'image' | 'video') {
  const params = {
    timestamp: Math.round(Date.now() / 1000),
    folder: CONTENT_UPLOAD_FOLDER,
    public_id: `${kind}-${randomUUID()}`,
    overwrite: 'false',
    tags: `content-desk,${kind}`,
    allowed_formats: FORMATS[kind].join(','),
  };
  return {
    params,
    signature: cloudinary.utils.api_sign_request(params, process.env.CLOUDINARY_API_SECRET as string),
    apiKey: process.env.CLOUDINARY_API_KEY,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME ?? '',
    resourceType: kind,
    maxBytes: CONTENT_LIMITS[kind],
  };
}
