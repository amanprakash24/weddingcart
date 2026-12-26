import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { hasSuperAdmin } from '@/lib/auth/permissions';

// The content desk is the founder's (26 Dec 2026): it posts publicly in Shaadi Shopping's name. Everyone else is refused.
export async function contentFounder(): Promise<{ userId: string | null; name: string } | { refused: NextResponse }> {
  const session = await getSession();
  if (!session?.user) return { refused: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }) };
  if (!hasSuperAdmin(session.user.roles ?? [])) return { refused: NextResponse.json({ success: false, error: 'Only the founder can use the content desk' }, { status: 403 }) };
  return { userId: session.user.id ?? null, name: session.user.name || 'Founder' };
}
