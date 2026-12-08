import EventAdminClient from '@/components/admin/EventAdminClient';
import { redirect } from 'next/navigation';
import { eventService } from '@/services/event.service';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';

export const dynamic = 'force-dynamic';

export default async function AdminEventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  // The sign-in check in proxy.ts reads only the cookie; this page reads data itself, so it makes the full check.
  if (!(await requireRole(ADMIN_ROLES))) redirect('/admin/login');
  const { id } = await params;
  const event = await eventService.getById(id);
  if (!event) {
    return <main className="p-8 text-slate-700">Event not found.</main>;
  }

  return <EventAdminClient eventId={id} />;
}
