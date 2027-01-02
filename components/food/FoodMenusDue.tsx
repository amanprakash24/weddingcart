'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Utensils } from 'lucide-react';
import type { FoodDue } from '@/services/foodMenu.service';

// Food menus that need someone now (2 Jan 2027): not added, not sent in time, sent and waiting, or a change asked. Nothing due, nothing shown.
const day = (ymd: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));

export default function FoodMenusDue({ api, hrefBase, hrefEnd = '#food' }: { api: string; hrefBase: string; hrefEnd?: string }) {
  const [items, setItems] = useState<FoodDue[]>([]);
  useEffect(() => {
    let live = true;
    fetch(api, { cache: 'no-store' }).then((r) => r.json()).then((j) => live && j.success && setItems(j.data)).catch(() => {});
    return () => { live = false; };
  }, [api]);
  if (!items.length) return null;
  return (
    <section aria-labelledby="food-due" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 id="food-due" className="flex items-center gap-2 text-lg font-bold text-slate-900"><Utensils className="h-5 w-5" aria-hidden />Food menus to look at</h2>
      <ul className="mt-2 divide-y divide-slate-200">
        {items.map((i, n) => (
          <li key={n}><Link href={`${hrefBase}/${i.weddingId}${hrefEnd}`} className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 py-2 text-sm">
            <span className="font-semibold text-slate-900">{i.client}{i.functionName ? `, ${i.functionName}` : ''} <span className="font-normal text-slate-600">· {day(i.day)}</span></span>
            <span className={`font-semibold ${i.urgent ? 'text-red-700' : 'text-amber-800'}`}>{i.text}</span>
          </Link></li>
        ))}
      </ul>
    </section>
  );
}
