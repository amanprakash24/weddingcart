import { randomUUID } from 'crypto';
import { v2 as cloudinary } from 'cloudinary';

// Puts one drawn slide (PNG) in our Cloudinary account, in its own folder, never overwriting (27 Dec 2026). Server only.
cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });

export async function uploadSlide(png: Buffer, batchId: string, n: number): Promise<string> {
  const r = await cloudinary.uploader.upload(`data:image/png;base64,${png.toString('base64')}`, {
    folder: 'shaadishopping/content/agent',
    public_id: `${batchId}-${n}-${randomUUID().slice(0, 8)}`,
    overwrite: false,
    resource_type: 'image',
    tags: ['content-agent'],
  });
  return r.secure_url;
}
