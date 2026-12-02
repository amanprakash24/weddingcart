import type { WorkspaceWeddingEvent } from './types';
import { functionLabel, type VendorRow } from '@/lib/wedding/controlRoom';
import { useWorkspaceMoney } from './MoneyContext';

const REQUIREMENTS = ['Venue', 'Decoration', 'Catering', 'Photography', 'Videography', 'DJ', 'SFX', 'Makeup', 'Entertainment', 'Transport', 'Accommodation', 'Other'];

// Other words a quotation line uses for the same requirement (a line's category is typed by staff: "Food", "Hall", "Snacks" …).
const ALSO: Record<string, string[]> = { Venue: ['hall', 'lawn', 'banquet'], Catering: ['food', 'snack', 'caterer'], Decoration: ['decor'], Photography: ['photo'], Videography: ['video'], Accommodation: ['room', 'hotel', 'stay'] };
const words = (requirement: string) => [requirement.toLowerCase(), ...(ALSO[requirement] ?? [])];

// Each service counts once, under the first requirement it matches (so "Photo & Video" is Photography, not also Videography).
function requirementOf(category: string): string {
  const value = category.toLowerCase();
  return REQUIREMENTS.slice(0, -1).find((name) => words(name).some((w) => value.includes(w))) ?? 'Other';
}
const matches = (category: string, requirement: string) => requirementOf(category) === requirement;

// One line per kind of service the wedding needs: which function, what state it is in, what was quoted, what was agreed, and who has it.
// A quoted service nobody is booked for yet shows as "Needs a vendor" with its quoted price as the estimate; a cancelled vendor is not listed.
// A service is classified by what it is on its quotation line (serviceCategory), falling back to the vendor listing's category; services
// not part of any function are counted too (PR A correction, 2 Dec 2026).
export default function ServiceRequirements({ events, unassigned, servicesWithoutFunction = [] }: { events: WorkspaceWeddingEvent[]; unassigned: VendorRow[]; servicesWithoutFunction?: WorkspaceWeddingEvent['vendorBookings'] }) {
  // Quoted prices: anyone with access to this wedding's money; agreed vendor prices: the coordinator and founder (MoneyContext).
  const money = useWorkspaceMoney();
  const rows = REQUIREMENTS.map((name) => {
    const all = [...events.flatMap((event) => event.vendorBookings.map((booking) => ({ ...booking, functionName: functionLabel(event) }))), ...servicesWithoutFunction.map((booking) => ({ ...booking, functionName: '' }))];
    const bookings = all.filter((booking) => booking.status !== 'CANCELLED' && booking.status !== 'DECLINED' && matches(booking.serviceCategory || booking.vendorCategory, name));
    const waiting = unassigned.filter((row) => matches(row.category, name));
    return { name, bookings, waiting };
  });

  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-5">
      <h2 className="mb-3 text-lg font-bold text-gray-900">Services & requirements</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-gray-400"><tr><th className="pb-2 pr-4 font-medium">Requirement</th><th className="pb-2 pr-4 font-medium">Function</th><th className="pb-2 pr-4 font-medium">Status</th><th className="pb-2 pr-4 font-medium">Estimated</th><th className="pb-2 pr-4 font-medium">Final</th><th className="pb-2 pr-4 font-medium">Assigned partner</th></tr></thead>
          <tbody>{rows.map((row) => {
            const total = row.bookings.reduce((sum, booking) => sum + booking.agreedPrice, 0);
            const estimate = row.waiting.reduce((sum, r) => sum + (r.quotedPrice ?? 0), 0);
            const functions = [...row.bookings.map((booking) => booking.functionName), ...row.waiting.map((r) => r.functionName ?? '')].filter(Boolean);
            const status = [...row.bookings.map((booking) => booking.status.replaceAll('_', ' ').toLowerCase()), ...row.waiting.map(() => 'needs a vendor')].join(', ');
            return (
              <tr key={row.name} className="border-t border-gray-100">
                <td className="py-2 pr-4 font-medium text-gray-900">{row.name}</td>
                <td className="py-2 pr-4 text-gray-600">{functions.join(', ') || '—'}</td>
                <td className="py-2 pr-4 capitalize text-gray-600">{status || 'Not assigned'}</td>
                <td className="py-2 pr-4 text-gray-500">{money.access !== 'none' && estimate > 0 ? `₹${estimate.toLocaleString('en-IN')}` : '—'}</td>
                <td className="py-2 pr-4 font-medium text-gray-700">{money.vendorMoney && row.bookings.length ? `₹${total.toLocaleString('en-IN')}` : '—'}</td>
                <td className="py-2 pr-4 text-gray-600">{row.bookings.map((booking) => booking.vendorName).join(', ') || '—'}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      {events.length === 0 && servicesWithoutFunction.length === 0 && unassigned.length === 0 && <p className="mt-3 text-sm text-gray-400">Add a function before assigning service requirements.</p>}
    </div>
  );
}
