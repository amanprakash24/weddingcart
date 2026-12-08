import type { Vendor } from '@/types';

// Each category's own price, its answered details (PR 6) and what it includes, as the vendor gave it and the team approved it (vendor registration plan, PR 4).
// Shown on the vendor and venue pages only when at least one category has a price; otherwise the pages read as before.
// Published information only: never a negotiated rate, commission or margin (those are never in this data).
export default function CategoryPrices({ vendor, className = '' }: { vendor: Vendor; className?: string }) {
  // A category shows when it has a price or answered details (PR 6: cuisines, deliverables …); otherwise the page reads as before.
  const rows = (vendor.categories ?? []).filter((c) => c.price || c.details?.length);
  if (rows.length === 0) return null;
  const heading = rows.some((c) => c.details?.length) ? (rows.some((c) => c.price) ? 'Prices and details' : 'Details') : 'Prices';
  return (
    <section aria-labelledby="category-prices" className={className}>
      <h2 id="category-prices" className="mb-4 text-xl font-bold text-gray-900 font-playfair">{heading}</h2>
      <ul className="space-y-4">
        {rows.map((c) => (
          <li key={c.slug} className="rounded-2xl border border-gray-200 bg-white p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-gray-900">{c.name}</h3>
              {c.price && <p className="text-base font-bold text-amber-700">{c.price}</p>}
            </div>
            {c.customQuotes && !c.price?.startsWith('Contact') && <p className="mt-1 text-xs text-gray-500">Customised quotations also available.</p>}
            {c.details && c.details.length > 0 && (
              <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
                {c.details.map((d) => (
                  <div key={d.label} className="flex gap-1.5">
                    <dt className="shrink-0 font-semibold text-gray-800">{d.label}:</dt>
                    <dd className="text-gray-600">{d.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            <PriceList title="Included" items={c.included} />
            <PriceList title="Not included" items={c.notIncluded} />
            <PriceList title="Extra charges" items={c.extraCharges} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PriceList({ title, items }: { title: string; items?: string[] }) {
  if (!items?.length) return null;
  return (
    <p className="mt-2 text-xs leading-relaxed text-gray-600">
      <span className="font-semibold text-gray-800">{title}:</span> {items.join(' · ')}
    </p>
  );
}
