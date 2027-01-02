'use client';

import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Picks } from '@/lib/food/foodMenu';
import type { FoodSection } from '@/lib/food/menuScript';

// The dishes of a food menu, course by course (2 Jan 2027): how many are chosen, never more than the limit. Used by the client in My
// Wedding and by the team when it chooses for a client on the phone. readOnly: only what was chosen.

export default function DishPicker({ sections, picks, onChange, readOnly = false }: { sections: FoodSection[]; picks: Picks; onChange?: (next: Picks) => void; readOnly?: boolean }) {
  const [open, setOpen] = useState<string | null>(readOnly ? null : (sections[0]?.title ?? null));
  const uid = useId();
  if (readOnly) {
    return (
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {sections.map((s) => (
          <div key={s.title} className="border-b border-[var(--color-border-subtle)] pb-2">
            <dt className="text-sm text-[var(--color-text-muted)]">{s.title}</dt>
            <dd className="text-base font-semibold text-[var(--color-text-primary)]">{(picks[s.title] ?? []).join(', ') || 'Not chosen'}</dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <ul className="space-y-2">
      {sections.map((s, i) => {
        const chosen = picks[s.title] ?? [];
        const full = chosen.length >= s.choose;
        const isOpen = open === s.title;
        const toggle = (dish: string, on: boolean) => {
          const next = s.choose === 1 ? [dish] : on ? [...chosen, dish].slice(0, s.choose) : chosen.filter((d) => d !== dish);
          onChange?.({ ...picks, [s.title]: next });
        };
        return (
          <li key={s.title} className="overflow-hidden rounded-2xl border border-[var(--color-border-default)] bg-white">
            <button type="button" aria-expanded={isOpen} aria-controls={`${uid}-${i}`} onClick={() => setOpen(isOpen ? null : s.title)} className="flex min-h-14 w-full items-center gap-2 px-4 py-2 text-left">
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold text-[var(--color-text-primary)]">{s.title}</span>
                {chosen.length > 0 && !isOpen && <span className="block truncate text-sm text-[var(--color-text-secondary)]">{chosen.join(', ')}</span>}
              </span>
              <span className={`shrink-0 text-sm font-semibold ${full ? 'text-[#15803D]' : 'text-[#92400E]'}`}>{chosen.length} of {s.choose} chosen{full ? ' ✓' : ''}</span>
              <ChevronDown className={`h-4 w-4 shrink-0 ${isOpen ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            {isOpen && (
              <fieldset id={`${uid}-${i}`} className="border-t border-[var(--color-border-subtle)] px-2 py-1">
                <legend className="sr-only">{s.title}: choose {s.choose}</legend>
                <div className="grid sm:grid-cols-2">
                  {s.dishes.map((d) => {
                    const on = chosen.includes(d);
                    const off = full && !on && s.choose > 1;
                    return (
                      <label key={d} className={`flex min-h-11 items-center gap-3 rounded-xl px-2 text-base ${off ? 'text-[var(--color-text-muted)]' : 'cursor-pointer text-[var(--color-text-primary)]'}`}>
                        <input type={s.choose === 1 ? 'radio' : 'checkbox'} name={`${uid}-${i}`} checked={on} disabled={off} onChange={(e) => toggle(d, e.target.checked)} style={{ accentColor: 'var(--primary)' }} className="h-5 w-5 shrink-0" />
                        {d}
                      </label>
                    );
                  })}
                </div>
                {full && s.choose > 1 && <p className="px-2 pb-2 text-sm text-[var(--color-text-muted)]">All {s.choose} chosen. Untick one to change it.</p>}
              </fieldset>
            )}
          </li>
        );
      })}
    </ul>
  );
}
