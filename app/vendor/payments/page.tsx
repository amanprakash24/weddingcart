import Link from 'next/link';
import { sharedPage } from '@/lib/auth/workingVendor';
import { vendorPaymentService } from '@/services/vendorPayment.service';
import VendorPaymentsScreen from '@/components/vendor/VendorPaymentsScreen';
import MoneyToCollect from '@/components/vendor/payments/MoneyToCollect';
import SpentScreen from '@/components/vendor/payments/SpentScreen';
import SuppliersScreen from '@/components/vendor/payments/SuppliersScreen';
import ToPayScreen from '@/components/vendor/payments/ToPayScreen';
import { platformScoped } from '@/lib/ownership/entry';

export const metadata = {
  title: 'Money | Shaadi Shopping',
  robots: { index: false, follow: false },
};

// Money (13 Dec 2026: was "Payments"): what comes in — To collect — and, for the business's own books, what goes out — To pay
// (supplier bills), Spent and Suppliers (Venue OS money-out). Only for the owner and anyone they let see money: To collect checks it here; Spent and Suppliers
// load through venue-scoped routes that check it on the server (lib/ownership/venueEntry.ts).
const TABS = [
  { key: 'collect', label: 'To collect' },
  { key: 'topay', label: 'To pay' },
  { key: 'spent', label: 'Spent' },
  { key: 'suppliers', label: 'Suppliers' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

function MoneyTabs({ active }: { active: TabKey }) {
  return (
    <nav aria-label="Money" className="sticky top-[3.75rem] z-10 overflow-x-auto rounded-xl border border-[var(--color-border-subtle)] bg-white/95 p-1.5 shadow-sm backdrop-blur md:top-[4.25rem]">
      <div className="flex min-w-max gap-1">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === 'collect' ? '/vendor/payments' : `/vendor/payments?tab=${t.key}`}
            aria-current={active === t.key ? 'page' : undefined}
            className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
              active === t.key ? 'bg-[var(--primary)] text-white' : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-surface-muted)]'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

// To collect: since 25 Nov 2026 the figures come from vendorPaymentService.forVendor — lib/vendor/vendorMoney.ts, the same
// calculation as the team's wedding page — not from payouts alone (which showed ₹0 for confirmed work).
async function ToCollect() {
  const who = await sharedPage('view_financials');
  const { totals, works } = await vendorPaymentService.forVendor(who.vendorId);
  // The business's OWN bookings first (what its own couples still owe, loaded venue-scoped from /api/vendor-os/collections); the
  // payouts from Shaadi Shopping below (Shaadi Shopping's records — this page's own scope).
  // A vendor working through Shaadi Shopping sees that money first (25 Nov 2026: their own-bookings box said "₹0" above it, and
  // read as if Shaadi Shopping's work was worth nothing); a business with no Shaadi Shopping work keeps its own bookings first.
  const own = (
    <div className="mx-auto max-w-3xl px-3 pt-6 sm:px-6">
      <MoneyToCollect />
    </div>
  );
  const fromUs = <VendorPaymentsScreen totals={totals} works={works} />;
  return works.length > 0 ? (
    <>
      {fromUs}
      {own}
    </>
  ) : (
    <>
      {own}
      {fromUs}
    </>
  );
}

async function VendorMoneyPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const active: TabKey = tab === 'topay' || tab === 'spent' || tab === 'suppliers' ? tab : 'collect';
  return (
    <>
      <div className="mx-auto max-w-5xl px-3 pt-4 sm:px-6">
        <MoneyTabs active={active} />
      </div>
      {active === 'collect' ? (
        <ToCollect />
      ) : (
        <div className="mx-auto max-w-5xl px-3 py-6 sm:px-6">{active === 'topay' ? <ToPayScreen /> : active === 'spent' ? <SpentScreen /> : <SuppliersScreen />}</div>
      )}
    </>
  );
}

// Record ownership: this page works as Shaadi Shopping (lib/ownership/entry.ts) — To collect reads what Shaadi Shopping shares
// with the vendor. Spent and Suppliers read nothing here: their routes run in the business's own scope.
export default platformScoped(VendorMoneyPage);
