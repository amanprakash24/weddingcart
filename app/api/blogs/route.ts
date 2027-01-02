import { NextRequest, NextResponse } from 'next/server';
import { blogService } from '@/services/blog.service';
import { requireAdmin } from '@/lib/adminAuth';
import { handleApiError } from '@/lib/errors';
import type { Blog } from '@/generated/prisma/client';
import { blogCoverImage } from '@/lib/images/workingImage';
import { platformScoped } from '@/lib/ownership/entry';
import { repairBlog } from '@/lib/blog/repairText';
import { pageNumber, pageSize } from '@/lib/http/pageSize';
import { readJsonBody } from '@/lib/readJsonBody';

// Admin/public callers still expect the legacy Mongo shape: lowercase
// 'draft'/'published' (Prisma's BlogStatus enum is uppercase) and an `_id`
// field (Prisma's is `id`). Shaping happens here at the route boundary, not
// in the repository/service, which stay truthful to the Prisma model.
function toResponseShape(blog: Blog) {
  return {
    ...repairBlog(blog),
    _id: blog.id,
    coverImage: blogCoverImage(blog.coverImage), // removed Unsplash photos → our own copy (lib/images/workingImage.ts)
    status: blog.status === 'PUBLISHED' ? 'published' : 'draft',
  };
}

async function handleGET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category');
    const page = pageNumber(searchParams.get('page'));
    const includeUnpublished = searchParams.get('all') === 'true' && (await requireAdmin());
    const limit = pageSize(searchParams.get('limit'), { usual: 9, most: includeUnpublished ? 200 : 20 }); // the admin list showed only its first 20 posts

    const { data, total } = await blogService.list({
      category: category ?? undefined,
      includeUnpublished,
      skip: (page - 1) * limit,
      take: limit,
    });

    return NextResponse.json({
      blogs: data.map(toResponseShape),
      total,
      page,
      pages: Math.ceil(total / limit),
    });
  } catch {
    return NextResponse.json({ error: 'Failed to fetch blogs' }, { status: 500 });
  }
}

async function handlePOST(req: NextRequest) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await readJsonBody(req);

    if (!body.title || !body.slug) {
      return NextResponse.json({ error: 'Title and slug are required' }, { status: 400 });
    }

    const blog = await blogService.create({
      title: body.title,
      slug: body.slug,
      excerpt: body.excerpt ?? '',
      content: body.content ?? '',
      coverImage: body.coverImage ?? '',
      author: body.author ?? 'ShaadiShopping Team',
      category: body.category ?? 'Wedding Tips',
      tags: body.tags ?? [],
      seoTitle: body.seoTitle ?? '',
      seoDescription: body.seoDescription ?? '',
      status: body.status === 'published' ? 'PUBLISHED' : 'DRAFT',
      readTime: body.readTime ?? 1,
    });

    return NextResponse.json({ blog: toResponseShape(blog) }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
