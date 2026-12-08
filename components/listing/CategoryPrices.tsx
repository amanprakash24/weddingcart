import type { Vendor } from '@/types';

// Each category's own price and what it includes, as the vendor gave it and the team approved it (vendor registration plan, PR 4).
// Shown on the vendor and venue pages only when at least one category has a price; otherwise the pages read as before.
// Published information only: never a negotiated rate, commission or margin (those are never in this data).
export default function CategoryPrices({ vendor, className = '' }: { vendor: Vendor; className?: string }) {
  const rows = (vendor.categories ?? []).filter((c) => c.price);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="category-prices" className={className}>
      <h2 id="category-prices" className="mb-4 text-xl font-bold text-gray-900 font-playfair">Prices</h2>
      <ul className="space-y-4">
        {rows.map((c) => (
          <li key={c.slug} className="rounded-2xl border border-gray-200 bg-white p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-gray-900">{c.name}</h3>
              <p className="text-base font-bold text-amber-700">{c.price}</p>
            </div>
            {c.customQuotes && !c.price?.startsWith('Contact') && <p className="mt-1 text-xs text-gray-500">Customised quotations also available.</p>}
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
