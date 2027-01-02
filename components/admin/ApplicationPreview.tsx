'use client';

import { blockFor, type CategoryBlock } from '@/lib/vendorCategories/blocks';
import { packagePriceLine, priceLine } from '@/lib/vendorCategories/pricing';
import { publicDetails } from '@/lib/vendorCategories/questions';
import { capacityLine, PROPERTY_TYPES, roomLine, sameDayLine } from '@/lib/venue/property';
import { PriceList } from '@/components/listing/CategoryPrices';

// The public page as it would read if approved now (vendor registration plan, PR 7). Team only, watermarked. Built from the
// application with the same public rules as the live page: approved photos only (pending ones are left out and counted), the
// category's public details only (never team-only answers), and never the owner's phone, email or any internal figure.

type Cat = { id: string; slug: string; name: string };
type Media = { id: string; kind: string; url: string; status: string; isCover: boolean };

export default function ApplicationPreview({ app, categories }: {
  app: { businessName: string; city: string; experience: string; description: string; categoryBlocks: unknown; media: Media[] };
  categories: Cat[];
}) {
  const is = (v: string, want: string) => v.toUpperCase() === want; // the API sends these lower case
  const approved = app.media.filter((m) => is(m.kind, 'PHOTO') && is(m.status, 'APPROVED'));
  const photos = [...approved.filter((m) => m.isCover), ...approved.filter((m) => !m.isCover)];
  const waiting = app.media.filter((m) => is(m.kind, 'PHOTO') && is(m.status, 'PENDING')).length;
  const blocks = categories.map((c) => ({ c, b: blockFor(app.categoryBlocks, c.id) })).filter((x): x is { c: Cat; b: CategoryBlock } => x.b !== null);
  const main = blocks.find((x) => x.c.id === categories[0]?.id)?.b;
  const venue = blocks.find((x) => x.b.venue)?.b.venue;

  return (
    <div className="relative overflow-hidden rounded-2xl border-2 border-dashed border-amber-300 bg-white">
      <p className="bg-amber-100 px-3 py-1.5 text-center text-[11px] font-bold uppercase tracking-wider text-amber-800">Preview — not published</p>
      <div className="p-4">
        {photos.length > 0 ? (
          <div className="mb-3 grid grid-cols-3 gap-1.5">
            {photos.slice(0, 6).map((m, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img loading="lazy" decoding="async" key={m.id} src={m.url} alt={`Photo ${i + 1}`} className={`h-24 w-full rounded-lg object-cover ${i === 0 ? 'col-span-2 row-span-2 h-[12.4rem]' : ''}`} />
            ))}
          </div>
        ) : (
          <p className="mb-3 rounded-lg bg-gray-50 p-6 text-center text-xs text-gray-500">No approved photo yet — the page would have no picture.</p>
        )}
        {waiting > 0 && <p className="mb-2 text-[11px] text-amber-700">{waiting} photo{waiting === 1 ? '' : 's'} waiting for a decision {waiting === 1 ? 'is' : 'are'} not shown.</p>}

        <h2 className="text-lg font-bold text-gray-900 font-playfair">{app.businessName}</h2>
        <p className="text-xs text-gray-600">
          {categories.map((c) => c.name).join(' · ')}{app.city ? ` · ${app.city}` : ''}{app.experience ? ` · ${app.experience} of experience` : ''}
        </p>
        <p className="mt-1 text-sm font-bold text-amber-700">{(main && priceLine(main.pricing)) || 'Contact for a customised quotation'}</p>
        {app.description && <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-gray-700">{app.description}</p>}

        {venue && (
          <div className="mt-4 rounded-xl bg-gray-50 p-3 text-xs text-gray-700">
            <p className="font-semibold text-gray-900">{PROPERTY_TYPES[venue.property.propertyType as keyof typeof PROPERTY_TYPES] ?? 'Venue'} · {venue.spaces.length} space{venue.spaces.length === 1 ? '' : 's'}</p>
            <ul className="mt-1 space-y-0.5">
              {venue.spaces.map((s) => <li key={s.name}>{s.name}: {capacityLine(s) ?? 'capacity not given'}{s.pricing ? ` · ${priceLine(s.pricing) ?? ''}` : ''}</li>)}
            </ul>
            {venue.rooms.length > 0 && <ul className="mt-1 space-y-0.5">{venue.rooms.map((r) => <li key={r.name}>{r.name}: {roomLine(r)}</li>)}</ul>}
            {sameDayLine({ sameDayWeddings: venue.sameDay.weddings, sameDayShifts: venue.sameDay.shifts }) && <p className="mt-1">{sameDayLine({ sameDayWeddings: venue.sameDay.weddings, sameDayShifts: venue.sameDay.shifts })}</p>}
          </div>
        )}

        {blocks.length > 0 && (
          <ul className="mt-4 space-y-3">
            {blocks.map(({ c, b }) => {
              const details = publicDetails(c.slug, b.answers);
              return (
                <li key={c.id} className="rounded-xl border border-gray-200 p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-gray-900">{c.name}</h3>
                    <p className="text-sm font-bold text-amber-700">{priceLine(b.pricing)}</p>
                  </div>
                  {details.length > 0 && <p className="mt-1 text-xs text-gray-600">{details.map((d) => `${d.label}: ${d.value}`).join(' · ')}</p>}
                  <PriceList title="Included" items={b.pricing.included} />
                  <PriceList title="Not included" items={b.pricing.notIncluded} />
                  <PriceList title="Extra charges" items={b.pricing.extraCharges} />
                  {b.packages.length > 0 && (
                    <ul className="mt-2 space-y-1 text-xs text-gray-700">
                      {b.packages.map((p) => <li key={p.name}><span className="font-semibold">{p.name}</span> — {packagePriceLine(p)}{p.included.length ? ` · ${p.included.join(', ')}` : ''}</li>)}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-4 text-[11px] text-gray-500">The enquiry button on the live page uses Shaadi Shopping’s number. The vendor’s phone and email are never shown.</p>
      </div>
    </div>
  );
}
