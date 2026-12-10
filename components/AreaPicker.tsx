'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { exactArea, searchAreas, tidyName, type AreaLike } from '@/lib/areas/areas';

// The area picker (10 Dec 2026): type a few letters, pick the area from the city's list (other spellings and small typing slips
// find it too). When the area is not there, the typed name is sent instead: for a vendor it waits for the team to check it; when the
// team types it, it is added to the list. Used by registration, the vendor's listing edits and the team's Vendors form.

export interface AreaValue {
  areaId: string; // "" = none picked
  areaSuggestion: string; // the typed name when it is not in the list ("" = none)
  label: string; // what the box shows
}
export const NO_AREA: AreaValue = { areaId: '', areaSuggestion: '', label: '' };

/** What a form sends: the picked area, or the typed name (also when the form is sent before leaving the box). */
export function areaPayload(v: AreaValue): { areaId: string; areaSuggestion: string } {
  if (v.areaId) return { areaId: v.areaId, areaSuggestion: '' };
  return { areaId: '', areaSuggestion: (v.areaSuggestion || v.label).trim() };
}

interface Props {
  city: string;
  value: AreaValue;
  onChange: (v: AreaValue) => void;
  by: 'vendor' | 'team';
  inputClassName?: string;
  invalid?: boolean;
  id?: string;
  describedBy?: string;
}

export default function AreaPicker({ city, value, onChange, by, inputClassName, invalid, id, describedBy }: Props) {
  const [areas, setAreas] = useState<(AreaLike & { id: string })[]>([]);
  const [loaded, setLoaded] = useState<string | null>(null); // the city whose list is loaded
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!city) return;
    let gone = false;
    fetch(`/api/areas?city=${encodeURIComponent(city)}`)
      .then((r) => r.json())
      .then((d) => {
        if (gone) return;
        setAreas(Array.isArray(d?.data) ? d.data : []);
        setLoaded(city);
      })
      .catch(() => {
        if (!gone) setLoaded(city);
      });
    return () => {
      gone = true;
    };
  }, [city]);

  const typed = value.areaId ? '' : value.label;
  const matches = useMemo(() => searchAreas(value.areaId ? '' : value.label, areas, 8), [areas, value.areaId, value.label]);
  const exact = typed.trim() ? exactArea(typed, areas) : null;
  const offerNew = typed.trim().length >= 2 && !exact;
  const options: ({ kind: 'area'; area: AreaLike & { id: string } } | { kind: 'new'; name: string })[] = [
    ...matches.map((area) => ({ kind: 'area' as const, area })),
    ...(offerNew ? [{ kind: 'new' as const, name: tidyName(typed) }] : []),
  ];

  const pick = (o: (typeof options)[number]) => {
    if (o.kind === 'area') onChange({ areaId: o.area.id, areaSuggestion: '', label: o.area.name });
    else onChange({ areaId: '', areaSuggestion: o.name, label: o.name });
    setOpen(false);
  };

  // Leaving the box: a name that IS an area in the list picks it; anything else stays as a typed suggestion.
  const settle = () => {
    setOpen(false);
    if (value.areaId || !typed.trim()) return;
    if (exact) onChange({ areaId: exact.id, areaSuggestion: '', label: exact.name });
    else onChange({ areaId: '', areaSuggestion: tidyName(typed), label: tidyName(typed) });
  };

  if (!city) return <p className="text-xs text-gray-500">Choose the city first.</p>;

  return (
    <div ref={boxRef} className="relative" onBlur={(e) => !boxRef.current?.contains(e.relatedTarget as Node) && settle()}>
      <input
        id={id}
        role="combobox"
        aria-expanded={open && options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        value={value.label}
        placeholder={loaded === city && areas.length === 0 ? 'Type your area' : 'Start typing, e.g. Boring Road'}
        className={inputClassName}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange({ areaId: '', areaSuggestion: '', label: e.target.value });
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' && open && options[active]) {
            e.preventDefault();
            pick(options[active]);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && options.length > 0 && (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-gray-200 bg-white py-1 text-sm shadow-lg">
          {options.map((o, i) => (
            <li
              key={o.kind === 'area' ? o.area.id : 'new'}
              role="option"
              aria-selected={i === active}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o)}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3 py-2.5 ${i === active ? 'bg-rose-50' : ''}`}
            >
              {o.kind === 'area' ? (
                <>
                  <span className="font-medium text-gray-900">{o.area.name}</span>
                  {o.area.aliases.length > 0 && <span className="ml-2 text-xs text-gray-500">also {o.area.aliases.slice(0, 2).join(', ')}</span>}
                </>
              ) : (
                <span className="text-gray-800">
                  {by === 'team' ? <>Add <b>“{o.name}”</b> as a new area</> : <>Use <b>“{o.name}”</b> <span className="text-xs text-gray-500">(not in our list yet: our team will check it)</span></>}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {!value.areaId && value.areaSuggestion && (
        <p className="mt-1 text-xs text-amber-700">
          {by === 'team' ? `“${value.areaSuggestion}” will be added to the Areas list when you save.` : `“${value.areaSuggestion}” is not in our list yet; our team will check it.`}
        </p>
      )}
    </div>
  );
}
