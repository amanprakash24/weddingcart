// "limit" and "page" from an address, kept inside sane bounds: a request can never ask for the whole table at once.
export function pageSize(limit: string | null, opts: { usual: number; most: number }): number {
  const n = parseInt(limit ?? '', 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, opts.most) : opts.usual;
}

export function pageNumber(page: string | null): number {
  const n = parseInt(page ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}
