import { CardSkeleton } from './Card';

// The shape of a page while it loads (loading.tsx files and Suspense fallbacks). Screen readers hear one short line.
export function PageSkeleton({ cards = 3, wide = false }: { cards?: number; wide?: boolean }) {
  return (
    <div role="status" className={`mx-auto flex w-full flex-col gap-4 px-3 py-6 sm:px-6 ${wide ? 'max-w-6xl' : 'max-w-3xl'}`}>
      <span className="sr-only">Loading…</span>
      <div aria-hidden className="skeleton h-8 w-48 rounded-lg" />
      {Array.from({ length: cards }).map((_, i) => <CardSkeleton key={i} lines={i === 0 ? 4 : 3} />)}
    </div>
  );
}

// Rows of a table while they load.
export function RowsSkeleton({ rows = 6, label }: { rows?: number; label: string }) {
  return (
    <div role="status" className="divide-y divide-gray-100">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} aria-hidden className="flex items-center gap-4 px-5 py-4">
          <div className="skeleton h-10 w-10 shrink-0 rounded-lg" />
          <div className="flex-1 space-y-2"><div className="skeleton h-4 w-2/5 rounded" /><div className="skeleton h-3 w-1/4 rounded" /></div>
          <div className="skeleton hidden h-6 w-20 rounded-full sm:block" />
        </div>
      ))}
    </div>
  );
}
