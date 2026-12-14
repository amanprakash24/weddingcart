'use client';

import { Plus, Trash2 } from 'lucide-react';
import {
  MAX_PACKAGES,
  PRICE_TYPES,
  PRICE_TYPE_LABEL,
  UNIT_LABEL,
  priceLine,
  promptsFor,
  unitsFor,
} from '@/lib/vendorCategories/pricing';
import type { PriceType, VendorPriceUnit } from '@/generated/prisma/enums';

// One category's price and packages (vendor registration plan, PR 4): used on the registration form (one box per chosen category)
// and on the team's Pricing editor. Only the units that fit the category are offered; the suggestions are tap-to-add, never
// filled in for the vendor. The server checks everything again (lib/vendorCategories/pricing.ts).

export interface PackageDraft {
  id?: string | null;
  name: string;
  description: string;
  price: string;
  unit: string;
  included: string[];
  notIncluded: string[];
  extraCharges: string[];
  conditions: string;
}

export interface PricingDraft {
  priceType: string;
  priceUnit: string;
  priceFrom: string;
  priceTo: string;
  included: string[];
  notIncluded: string[];
  extraCharges: string[];
  customQuotes: boolean;
  packages: PackageDraft[];
}

export const emptyPricing = (): PricingDraft => ({ priceType: '', priceUnit: '', priceFrom: '', priceTo: '', included: [], notIncluded: [], extraCharges: [], customQuotes: false, packages: [] });
const emptyPackage = (): PackageDraft => ({ name: '', description: '', price: '', unit: 'PACKAGE', included: [], notIncluded: [], extraCharges: [], conditions: '' });

// What the API takes for one category.
export function pricingPayload(d: PricingDraft) {
  return {
    pricing: { priceType: d.priceType || null, priceUnit: d.priceUnit || null, priceFrom: d.priceFrom || null, priceTo: d.priceTo || null, included: d.included, notIncluded: d.notIncluded, extraCharges: d.extraCharges, customQuotes: d.customQuotes },
    packages: d.packages.filter((p) => p.name.trim()).map((p) => ({ ...p, price: p.price || null })),
  };
}

export function draftFrom(row: {
  priceType: PriceType | null; priceUnit: VendorPriceUnit | null; priceFrom: number | null; priceTo: number | null;
  included: string[]; notIncluded: string[]; extraCharges: string[]; customQuotes: boolean;
  packages?: { id: string; name: string; description: string; price: number; unit: VendorPriceUnit | null; features: string[]; notIncluded: string[]; extraCharges: string[]; conditions: string; isPerPlate: boolean }[];
}): PricingDraft {
  return {
    priceType: row.priceType ?? '',
    priceUnit: row.priceUnit ?? '',
    priceFrom: row.priceFrom === null ? '' : String(row.priceFrom),
    priceTo: row.priceTo === null ? '' : String(row.priceTo),
    included: row.included, notIncluded: row.notIncluded, extraCharges: row.extraCharges, customQuotes: row.customQuotes,
    packages: (row.packages ?? []).map((p) => ({
      id: p.id, name: p.name, description: p.description, price: String(p.price), unit: p.unit ?? (p.isPerPlate ? 'PER_PLATE' : 'PACKAGE'),
      included: p.features, notIncluded: p.notIncluded, extraCharges: p.extraCharges, conditions: p.conditions,
    })),
  };
}

const input = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300';
const small = 'block text-xs font-medium text-gray-700 mb-1';

// A list of short lines, with tap-to-add suggestions.
function Lines({ label, value, onChange, suggestions, id }: { label: string; value: string[]; onChange: (v: string[]) => void; suggestions: string[]; id: string }) {
  const unused = suggestions.filter((s) => !value.includes(s));
  return (
    <div>
      <label htmlFor={id} className={small}>{label} <span className="font-normal text-gray-400">(one per line)</span></label>
      <textarea id={id} rows={Math.max(2, value.length + 1)} value={value.join('\n')} onChange={(e) => onChange(e.target.value.split('\n'))} onBlur={() => onChange(value.map((v) => v.trim()).filter(Boolean))} className={input} />
      {unused.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {unused.map((s) => (
            <button key={s} type="button" onClick={() => onChange([...value.filter(Boolean), s])} className="min-h-7 rounded-full border border-dashed border-gray-300 px-2 text-[11px] text-gray-600 hover:border-amber-400 hover:text-amber-700">
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function CategoryPricingFields({ slug, name, value, onChange, idPrefix }: { slug: string; name: string; value: PricingDraft; onChange: (v: PricingDraft) => void; idPrefix: string }) {
  const units = unitsFor(slug);
  const prompts = promptsFor(slug);
  const set = (patch: Partial<PricingDraft>) => onChange({ ...value, ...patch });
  const setPkg = (i: number, patch: Partial<PackageDraft>) => set({ packages: value.packages.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const quote = value.priceType === 'ON_QUOTE';
  const complimentary = value.priceUnit === 'COMPLIMENTARY';
  const preview = priceLine({
    priceType: (value.priceType || null) as PriceType | null,
    priceUnit: (value.priceUnit || null) as VendorPriceUnit | null,
    priceFrom: value.priceFrom === '' ? null : Number(value.priceFrom),
    priceTo: value.priceTo === '' ? null : Number(value.priceTo),
  });
  const id = (k: string) => `${idPrefix}-${k}`;

  return (
    <div className="space-y-3">
      <fieldset>
        <legend className={small}>How is {name} priced? <span className="text-rose-500">*</span></legend>
        <div className="flex flex-wrap gap-1.5">
          {PRICE_TYPES.map((t) => (
            <label key={t} className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium ${value.priceType === t ? 'border-amber-400 bg-amber-50 text-amber-800' : 'border-gray-200 bg-white text-gray-600'}`}>
              <input type="radio" name={id('type')} className="h-3.5 w-3.5 accent-amber-500" checked={value.priceType === t} onChange={() => set({ priceType: t, ...(t === 'ON_QUOTE' && { priceFrom: '', priceTo: '', customQuotes: true }) })} />
              {PRICE_TYPE_LABEL[t]}
            </label>
          ))}
        </div>
      </fieldset>

      {value.priceType && !quote && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={id('unit')} className={small}>Price is <span className="text-rose-500">*</span></label>
            <select id={id('unit')} value={value.priceUnit} onChange={(e) => set({ priceUnit: e.target.value })} className={input}>
              <option value="">Choose…</option>
              {units.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
            </select>
          </div>
          {!complimentary && (
            <div>
              <label htmlFor={id('from')} className={small}>{value.priceType === 'RANGE' ? 'From (₹)' : value.priceType === 'STARTING_FROM' ? 'Starting from (₹)' : 'Price (₹)'} <span className="text-rose-500">*</span></label>
              <input id={id('from')} inputMode="numeric" value={value.priceFrom} onChange={(e) => set({ priceFrom: e.target.value.replace(/[^\d]/g, '') })} className={input} />
            </div>
          )}
          {!complimentary && value.priceType === 'RANGE' && (
            <div>
              <label htmlFor={id('to')} className={small}>Up to (₹) <span className="text-rose-500">*</span></label>
              <input id={id('to')} inputMode="numeric" value={value.priceTo} onChange={(e) => set({ priceTo: e.target.value.replace(/[^\d]/g, '') })} className={input} />
            </div>
          )}
        </div>
      )}
      {preview && <p className="text-xs text-gray-500">Couples will read: <span className="font-semibold text-gray-800">{preview}</span></p>}
      {!quote && value.priceType && (
        <label className="inline-flex items-center gap-2 text-xs text-gray-700">
          <input type="checkbox" className="h-3.5 w-3.5 accent-amber-500" checked={value.customQuotes} onChange={(e) => set({ customQuotes: e.target.checked })} />
          I also make customised quotations
        </label>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Lines id={id('inc')} label="Included" value={value.included} onChange={(v) => set({ included: v })} suggestions={prompts.included} />
        <Lines id={id('notinc')} label="Not included" value={value.notIncluded} onChange={(v) => set({ notIncluded: v })} suggestions={prompts.notIncluded} />
        <Lines id={id('extra')} label="Extra charges" value={value.extraCharges} onChange={(v) => set({ extraCharges: v })} suggestions={[]} />
      </div>

      <div>
        <p className={small}>Packages <span className="font-normal text-gray-400">(optional, up to {MAX_PACKAGES})</span></p>
        <div className="space-y-3">
          {value.packages.map((p, i) => (
            <div key={i} className="rounded-xl border border-gray-200 bg-gray-50 p-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                <div>
                  <label htmlFor={id(`p${i}-name`)} className={small}>Package name</label>
                  <input id={id(`p${i}-name`)} value={p.name} onChange={(e) => setPkg(i, { name: e.target.value })} className={input} list={id('pkg-names')} />
                </div>
                <div>
                  <label htmlFor={id(`p${i}-price`)} className={small}>Price (₹)</label>
                  <input id={id(`p${i}-price`)} inputMode="numeric" value={p.price} onChange={(e) => setPkg(i, { price: e.target.value.replace(/[^\d]/g, '') })} className={input} />
                </div>
                <div>
                  <label htmlFor={id(`p${i}-unit`)} className={small}>Per</label>
                  <select id={id(`p${i}-unit`)} value={p.unit} onChange={(e) => setPkg(i, { unit: e.target.value })} className={input}>
                    <option value="PACKAGE">{UNIT_LABEL.PACKAGE}</option>
                    {units.filter((u) => u !== 'PACKAGE' && u !== 'COMPLIMENTARY').map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
                  </select>
                </div>
                <button type="button" aria-label={`Remove package ${i + 1}`} onClick={() => set({ packages: value.packages.filter((_, j) => j !== i) })} className="mt-5 inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <label htmlFor={id(`p${i}-desc`)} className={`${small} mt-2`}>Description</label>
              <input id={id(`p${i}-desc`)} value={p.description} onChange={(e) => setPkg(i, { description: e.target.value })} className={input} />
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Lines id={id(`p${i}-inc`)} label="Included" value={p.included} onChange={(v) => setPkg(i, { included: v })} suggestions={[]} />
                <Lines id={id(`p${i}-notinc`)} label="Not included" value={p.notIncluded} onChange={(v) => setPkg(i, { notIncluded: v })} suggestions={[]} />
                <Lines id={id(`p${i}-extra`)} label="Extra charges" value={p.extraCharges} onChange={(v) => setPkg(i, { extraCharges: v })} suggestions={[]} />
              </div>
              <label htmlFor={id(`p${i}-cond`)} className={`${small} mt-2`}>Conditions <span className="font-normal text-gray-400">(optional)</span></label>
              <input id={id(`p${i}-cond`)} value={p.conditions} onChange={(e) => setPkg(i, { conditions: e.target.value })} placeholder="e.g. Minimum 200 guests" className={input} />
            </div>
          ))}
        </div>
        <datalist id={id('pkg-names')}>{prompts.packages.map((n) => <option key={n} value={n} />)}</datalist>
        {value.packages.length < MAX_PACKAGES && (
          <button type="button" onClick={() => set({ packages: [...value.packages, emptyPackage()] })} className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-full border border-gray-300 px-3 text-xs font-semibold text-gray-700 hover:border-amber-400">
            <Plus className="h-3.5 w-3.5" /> Add a package
          </button>
        )}
      </div>
    </div>
  );
}
