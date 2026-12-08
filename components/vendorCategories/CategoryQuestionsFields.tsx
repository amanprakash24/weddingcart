'use client';

import { questionsFor, type Answers } from '@/lib/vendorCategories/questions';

// One category's short question section (vendor registration plan, PR 6): the registration form and the team's editor. Every
// question is optional; nothing is filled in for the vendor. The server checks the answers again (lib/vendorCategories/questions.ts).

export type AnswersDraft = Record<string, string | string[] | boolean>;

export function answersDraft(stored: unknown): AnswersDraft {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
  const out: AnswersDraft = {};
  for (const [k, v] of Object.entries(stored as Record<string, unknown>)) {
    if (typeof v === 'number') out[k] = String(v);
    else if (typeof v === 'string' || typeof v === 'boolean' || Array.isArray(v)) out[k] = v as string | string[] | boolean;
  }
  return out;
}

// The draft as the API takes it: numbers as numbers, empty answers left out.
export function answersPayload(slug: string, d: AnswersDraft): Answers | null {
  const out: Answers = {};
  for (const q of questionsFor(slug)) {
    const v = d[q.key];
    if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) continue;
    out[q.key] = q.kind === 'number' && typeof v === 'string' ? Number(v.replace(/,/g, '')) : v;
  }
  return Object.keys(out).length ? out : null;
}

const chip = (on: boolean) =>
  `min-h-9 rounded-full border px-3 text-xs font-medium transition-colors ${on ? 'border-amber-500 bg-amber-50 text-amber-800' : 'border-gray-300 text-gray-700 hover:border-amber-400'}`;

export default function CategoryQuestionsFields({ slug, value, onChange, idPrefix, showTeamOnly = true }: { slug: string; value: AnswersDraft; onChange: (v: AnswersDraft) => void; idPrefix: string; showTeamOnly?: boolean }) {
  const qs = questionsFor(slug);
  if (qs.length === 0) return null;
  const set = (key: string, v: string | string[] | boolean | undefined) => {
    const next = { ...value };
    if (v === undefined) delete next[key];
    else next[key] = v;
    onChange(next);
  };
  return (
    <div className="space-y-4">
      {qs.filter((q) => showTeamOnly || !q.admin).map((q) => {
        const id = `${idPrefix}-${q.key}`;
        const v = value[q.key];
        return (
          <div key={q.key}>
            <p id={`${id}-label`} className="mb-1.5 text-xs font-semibold text-gray-800">
              {q.label}
              {q.admin && <span className="ml-1 font-normal text-gray-500">(kept private, for Shaadi Shopping only)</span>}
            </p>
            {q.kind === 'multi' && (
              <div role="group" aria-labelledby={`${id}-label`} className="flex flex-wrap gap-2">
                {q.options!.map((o) => {
                  const list = Array.isArray(v) ? v : [];
                  const on = list.includes(o);
                  return (
                    <button key={o} type="button" aria-pressed={on} onClick={() => set(q.key, on ? list.filter((x) => x !== o) : [...list, o])} className={chip(on)}>
                      {o}
                    </button>
                  );
                })}
              </div>
            )}
            {q.kind === 'single' && (
              <div role="radiogroup" aria-labelledby={`${id}-label`} className="flex flex-wrap gap-2">
                {q.options!.map((o) => (
                  <button key={o} type="button" role="radio" aria-checked={v === o} onClick={() => set(q.key, v === o ? undefined : o)} className={chip(v === o)}>
                    {o}
                  </button>
                ))}
              </div>
            )}
            {q.kind === 'yesno' && (
              <div role="radiogroup" aria-labelledby={`${id}-label`} className="flex gap-2">
                {[true, false].map((b) => (
                  <button key={String(b)} type="button" role="radio" aria-checked={v === b} onClick={() => set(q.key, v === b ? undefined : b)} className={chip(v === b)}>
                    {b ? 'Yes' : 'No'}
                  </button>
                ))}
              </div>
            )}
            {q.kind === 'number' && (
              <div className="flex items-center gap-2">
                <input id={id} aria-labelledby={`${id}-label`} inputMode="numeric" value={typeof v === 'string' ? v : ''} onChange={(e) => set(q.key, e.target.value.replace(/[^\d]/g, '') || undefined)} className="h-10 w-32 rounded-lg border border-gray-300 px-3 text-sm" />
                {q.unit && <span className="text-xs text-gray-500">{q.unit}</span>}
              </div>
            )}
            {q.kind === 'text' && (
              <input id={id} aria-labelledby={`${id}-label`} maxLength={q.max} value={typeof v === 'string' ? v : ''} onChange={(e) => set(q.key, e.target.value || undefined)} className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm" />
            )}
          </div>
        );
      })}
    </div>
  );
}
