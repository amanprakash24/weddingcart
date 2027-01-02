// Reads a menu the team pastes in (2 Jan 2027, Client OS food menu): the Google Form script they already write for each venue, or a
// plain list. The script is only READ as text, never run. Pure and client-safe.
//
//   script:  addCheckboxQuestion('Starters – Select 3 dishes', ['Paneer Ball', …], 3);   addSingleQuestion('Dal – Select 1 dish', […]);
//   list:    Starters - 3            (a course and how many to choose, then one dish per line)
//            Paneer Ball
//   card:    Moving Snacks / Veg - Choose any One / Paneer Ball … / Non Veg - Choose any One / …   (as venues print it)

export interface FoodSection {
  title: string; // "Starters"
  choose: number; // how many the client picks
  dishes: string[];
}
export interface ParsedMenu {
  name: string | null;
  sections: FoodSection[];
  included: string[]; // "Coffee", "Ice Cream (1 variety)"
}

type Token = { t: 'str' | 'num' | 'id' | 'p'; v: string };

function tokens(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) i++;
    else if (src.startsWith('//', i)) { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; }
    else if (src.startsWith('/*', i)) { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 2; }
    else if (c === "'" || c === '"' || c === '`') {
      let s = '';
      i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\\') { s += src[i + 1] === 'n' ? '\n' : (src[i + 1] ?? ''); i += 2; }
        else s += src[i++];
      }
      i++;
      const plus = out[out.length - 1];
      const before = out[out.length - 2];
      if (plus?.v === '+' && plus.t === 'p' && before?.t === 'str') { out.pop(); before.v += s; } // 'a' + 'b'
      else out.push({ t: 'str', v: s });
    } else if (/\d/.test(c)) { const m = /^\d+/.exec(src.slice(i, i + 20))!; out.push({ t: 'num', v: m[0] }); i += m[0].length; }
    else if (/[A-Za-z_$]/.test(c)) { let j = i; while (j < src.length && /[\w$]/.test(src[j])) j++; out.push({ t: 'id', v: src.slice(i, j) }); i = j; }
    else { out.push({ t: 'p', v: c }); i++; }
  }
  return out;
}

const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const COUNT = new RegExp(`(?:\\b(?:select|choose|pick|any)\\b\\s*(?:any\\s*)?(?:exactly\\s*)?)(\\d{1,2}|${WORDS.slice(1).join('|')})\\b`, 'i');
const numberOf = (v: string) => (/^\d/.test(v) ? Number(v) : WORDS.indexOf(v.toLowerCase()));

/** "Starters – Select 3 dishes" → { title: "Starters", choose: 3 } */
export function titleAndCount(raw: string): { title: string; choose: number | null } {
  const text = tidy(raw);
  const m = COUNT.exec(text);
  if (m) return { title: tidy(text.slice(0, m.index).replace(/[\s(\[:–—-]+$/, '')), choose: numberOf(m[1]) }; // no title: "Choose any One" on its own line
  const end = /^(.*?)\s*[–—:(-]\s*(\d{1,2})\s*\)?\s*:?$/.exec(text);
  return end ? { title: tidy(end[1]), choose: Number(end[2]) } : { title: text, choose: null };
}

export function uniqueDishes(list: readonly string[]): string[] {
  const seen = new Set<string>();
  return list.map(tidy).filter((d) => d && !seen.has(d.toLowerCase()) && !!seen.add(d.toLowerCase()));
}

/** "Ice Cream – 1 variety included" → "Ice Cream (1 variety)" */
export function includedItem(line: string): string {
  const m = /^(.*?)\s*[–—:-]\s*(.*?)\s*\bincluded\b\.?$/i.exec(tidy(line));
  return m ? (m[2] ? `${m[1]} (${m[2]})` : m[1]) : tidy(line);
}

function fromScript(src: string): ParsedMenu {
  const t = tokens(src);
  const sections: FoodSection[] = [];
  const included: string[] = [];
  let name: string | null = null;
  const is = (i: number, v: string) => t[i]?.t === 'p' && t[i].v === v;
  const list = (i: number): { items: string[]; end: number } | null => {
    if (!is(i, '[')) return null;
    const items: string[] = [];
    let j = i + 1;
    for (; j < t.length && !is(j, ']'); j++) {
      if (t[j].t === 'str') items.push(t[j].v);
      else if (!is(j, ',')) return null;
    }
    return { items, end: j + 1 };
  };
  const add = (rawTitle: string, dishes: string[], count: number | null) => {
    const { title, choose } = titleAndCount(rawTitle);
    const clean = uniqueDishes(dishes);
    if (title && clean.length) sections.push({ title, choose: count ?? choose ?? 1, dishes: clean });
  };
  let title: string | null = null;
  for (let i = 0; i < t.length; i++) {
    if (t[i].t !== 'id' || !is(i + 1, '(') || t[i].v === 'function') continue;
    const arg = t[i + 2];
    if (t[i].v === 'create' && arg?.t === 'str' && !name) name = tidy(arg.v.split('–')[0]) || null;
    else if (t[i].v === 'setTitle' && arg?.t === 'str') title = arg.v;
    else if (t[i].v === 'setHelpText' && arg?.t === 'str' && title && /includ/i.test(title)) included.push(...arg.v.split('\n').map(includedItem).filter(Boolean));
    else if (t[i].v === 'setChoiceValues') {
      // a question written out in full: only one that says how many to choose is food ("Expected Number of Guests" is not)
      const l = list(i + 2);
      if (!l || !title) continue;
      let count = titleAndCount(title).choose;
      for (let j = l.end; j < t.length && t[j].v !== 'setTitle' && !is(j, ';'); j++) if (t[j].v === 'requireSelectExactly' && t[j + 2]?.t === 'num') count = Number(t[j + 2].v);
      if (count !== null) add(title, l.items, count);
    } else if (arg?.t === 'str' && is(i + 3, ',')) {
      const l = list(i + 4);
      if (l) add(arg.v, l.items, is(l.end, ',') && t[l.end + 1]?.t === 'num' ? Number(t[l.end + 1].v) : null);
    }
  }
  return { name, sections, included: uniqueDishes(included) };
}

function fromList(src: string): ParsedMenu {
  const sections: FoodSection[] = [];
  const included: string[] = [];
  let current: FoodSection | null = null;
  let inIncluded = false;
  let heading = ''; // "Moving Snacks", above "Veg - Choose any One" and "Non Veg - Choose any One"
  const takeHeading = () => tidy(current?.dishes.pop() ?? pending ?? '');
  let pending: string | null = null; // a first line with no course yet
  for (const raw of src.split(/\r?\n/)) {
    const line = tidy(raw.replace(/^\s*(?:[•*▪●-]|\d{1,2}[.)])\s+/, ''));
    if (!line) continue;
    if (/^includ(ed|es)\b.*$/i.test(line)) { inIncluded = true; const rest = line.replace(/^\w+[^:]*:?/, ''); if (rest.trim()) included.push(...rest.split(',')); continue; }
    const colon = line.indexOf(':');
    const head = titleAndCount(colon > 0 ? line.slice(0, colon) : line);
    if (head.choose !== null) {
      inIncluded = false;
      let title = head.title;
      const diet = /^(veg|non[ -]?veg)\.?$/i.exec(title);
      if (!title) title = heading = takeHeading();
      else if (diet) {
        if (!/^non/i.test(title)) heading = takeHeading(); // "Veg" comes first, right under the heading
        title = tidy(`${heading} (${/^non/i.test(title) ? 'Non Veg' : 'Veg'})`);
      }
      if (!title) continue;
      current = { title, choose: head.choose, dishes: colon > 0 ? line.slice(colon + 1).split(',') : [] };
      sections.push(current);
    } else if (inIncluded) included.push(...line.split(',').map(includedItem));
    else if (current) current.dishes.push(...line.split(','));
    else pending = line;
  }
  return { name: null, sections: sections.map((s) => ({ ...s, dishes: uniqueDishes(s.dishes) })).filter((s) => s.dishes.length), included: uniqueDishes(included) };
}

/** A course only non-vegetarians eat from: left out with one tap for a pure veg client. */
export const isNonVeg = (title: string) => /\bnon[ -]?veg|\bfish\b|\bchicken\b|\bmutton\b|\begg\b/i.test(title);

export function parseMenu(src: string): ParsedMenu {
  return /\(\s*['"`]/.test(src) && /\[/.test(src) ? fromScript(src) : fromList(src);
}
