'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { Plus, Edit, Trash2, Eye, RefreshCw, Store, Search, Star, KeyRound, Archive, ArchiveRestore } from 'lucide-react';
import { useIsFounder } from '@/components/money/PaymentCorrection';
import { listingGaps } from '@/lib/listing/complete';
import VendorSignInList from '@/components/admin/VendorSignInList';

interface Category { id: string; name: string; slug: string; }
interface VendorRow {
  id: string; name: string; slug: string; city: string; category: string;
  status: 'DRAFT' | 'PENDING_VERIFICATION' | 'PUBLISHED' | 'ARCHIVED';
  priceMin: number; priceMax: number; isFeatured: boolean;
  description?: string; image?: string; packages?: { price: number }[]; categories?: { priceType?: string | null }[];
}

const STATUS_LABEL: Record<VendorRow['status'], string> = {
  DRAFT: 'Draft', PENDING_VERIFICATION: 'Pending Verification', PUBLISHED: 'Published', ARCHIVED: 'Archived',
};
const STATUS_STYLE: Record<VendorRow['status'], string> = {
  DRAFT: 'bg-gray-100 text-gray-600',
  PENDING_VERIFICATION: 'bg-amber-50 text-amber-700',
  PUBLISHED: 'bg-emerald-50 text-emerald-700',
  ARCHIVED: 'bg-slate-200 text-slate-600',
};

type ArchiveAction = 'archive' | 'restore';
// What the last Archive / Restore did, shown above the table until the next one.
type ArchiveNote = { text: string; skipped: { id: string; name: string; reason: string }[] };

export default function AdminVendorListClient() {
  const [vendors, setVendors] = useState<VendorRow[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  // Founder only: the vendor sign-in list (components/admin/VendorSignInList.tsx). The server refuses everyone else as well.
  const isFounder = useIsFounder();
  const [showSignIns, setShowSignIns] = useState(false);

  // Unfiltered — dashboard stats always reflect the whole vendor table, not
  // whatever the search/filter fields currently hold.
  const [allVendors, setAllVendors] = useState<VendorRow[]>([]);
  const [archivedCount, setArchivedCount] = useState(0);

  // Archive / restore (7 Dec 2026): tick vendors, or use a row's own button. Inline confirmation, no browser pop-up.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState<{ action: ArchiveAction; ids: string[] } | null>(null);
  const [working, setWorking] = useState(false);
  const [note, setNote] = useState<ArchiveNote | null>(null);

  const fetchStats = useCallback(async () => {
    const res = await fetch('/api/vendors?status=all&limit=1000');
    const data = await res.json();
    if (data.success) setAllVendors(data.data);
    const archived = await fetch('/api/vendors?status=ARCHIVED&limit=1000').then((r) => r.json()).catch(() => null);
    if (archived?.success) setArchivedCount(archived.data.length);
  }, []);

  // Only the newest load may fill the table: two quick filter changes start two loads, and an older one finishing last must not
  // show (and let you tick) vendors from the filter you just left (7 Dec 2026).
  const loadNumber = useRef(0);
  const fetchVendors = useCallback(async () => {
    const mine = ++loadNumber.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ status: statusFilter || 'all', limit: '500' });
      if (search) params.set('search', search);
      if (cityFilter) params.set('city', cityFilter);
      if (categoryFilter) params.set('category', categoryFilter);
      const res = await fetch(`/api/vendors?${params}`);
      const data = await res.json();
      if (mine !== loadNumber.current) return;
      if (data.success) {
        setVendors(data.data);
        // Only what is on screen can stay ticked.
        setSelected((cur) => new Set([...cur].filter((id) => data.data.some((v: VendorRow) => v.id === id))));
      }
    } finally {
      if (mine === loadNumber.current) setLoading(false);
    }
  }, [search, cityFilter, categoryFilter, statusFilter]);

  useEffect(() => {
    fetch('/api/categories').then((r) => r.json()).then((d) => { if (d.success) setCategories(d.data); });
    fetchStats();
  }, [fetchStats]);

  useEffect(() => { fetchVendors(); }, [fetchVendors]);

  const refresh = () => { fetchVendors(); fetchStats(); };

  const deleteVendor = async (vendor: VendorRow) => {
    if (!confirm(`Delete "${vendor.name}"? This cannot be undone.`)) return;
    setDeleting(vendor.id);
    await fetch(`/api/vendors/${vendor.id}`, { method: 'DELETE' });
    setDeleting(null);
    refresh();
  };

  const runArchive = async (action: ArchiveAction, ids: string[]) => {
    setWorking(true);
    setNote(null);
    try {
      const res = await fetch('/api/vendors/archive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, action }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.success) {
        setNote({ text: body.error ?? 'Could not save. Please try again.', skipped: [] });
      } else {
        const n: number = body.data.changed;
        const verb = action === 'archive' ? 'Archived' : 'Restored as Draft';
        setNote({ text: n === 0 && body.data.skipped.length === 0 ? 'Nothing to change.' : `${verb}: ${n} vendor${n === 1 ? '' : 's'}.`, skipped: body.data.skipped });
        setSelected(new Set());
        setAsking(null);
        refresh();
      }
    } catch {
      setNote({ text: 'Could not reach the server. Please try again.', skipped: [] });
    }
    setWorking(false);
  };

  const showingArchived = statusFilter === 'ARCHIVED';
  const bulkAction: ArchiveAction = showingArchived ? 'restore' : 'archive';
  const allTicked = vendors.length > 0 && vendors.every((v) => selected.has(v.id));
  const tick = (id: string) => setSelected((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const cities = [...new Set(allVendors.map((v) => v.city))].sort();

  const total = allVendors.length;
  const published = allVendors.filter((v) => v.status === 'PUBLISHED').length;
  const draft = allVendors.filter((v) => v.status === 'DRAFT').length;
  const pending = allVendors.filter((v) => v.status === 'PENDING_VERIFICATION').length;

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-6xl mx-auto">

        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 font-playfair">Vendors</h1>
            <p className="text-gray-500 text-sm mt-0.5">Manage your vendor listings</p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {isFounder && (
              <button
                type="button"
                onClick={() => setShowSignIns((s) => !s)}
                aria-expanded={showSignIns}
                className={`flex items-center gap-2 border px-3 py-2 rounded-xl text-sm transition-all ${showSignIns ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 text-gray-600 hover:text-gray-800 hover:bg-white'}`}
              >
                <KeyRound className="w-4 h-4" /> Sign-in codes
              </button>
            )}
            <button onClick={refresh} disabled={loading}
              className="flex items-center gap-2 text-gray-500 hover:text-gray-700 border border-gray-200 px-3 py-2 rounded-xl text-sm hover:bg-white transition-all">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <Link href="/admin/vendors/new"
              className="flex items-center gap-2 bg-gradient-to-r from-amber-500 to-rose-500 text-white font-semibold px-4 py-2 rounded-xl text-sm hover:opacity-90 transition-all shadow-sm">
              <Plus className="w-4 h-4" /> Add Vendor
            </Link>
          </div>
        </div>

        {isFounder && showSignIns && <VendorSignInList />}

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-6">
          <div className="bg-white rounded-2xl border border-gray-100 p-4">
            <p className="text-xs text-gray-400 uppercase tracking-wide">Total</p>
            <p className="text-2xl font-bold text-gray-900 mt-0.5">{total}</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 p-4">
            <p className="text-xs text-emerald-500 uppercase tracking-wide">Published</p>
            <p className="text-2xl font-bold text-emerald-600 mt-0.5">{published}</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 p-4">
            <p className="text-xs text-gray-400 uppercase tracking-wide">Draft</p>
            <p className="text-2xl font-bold text-gray-600 mt-0.5">{draft}</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 p-4">
            <p className="text-xs text-amber-500 uppercase tracking-wide">Pending Verification</p>
            <p className="text-2xl font-bold text-amber-600 mt-0.5">{pending}</p>
          </div>
          <button type="button" onClick={() => setStatusFilter('ARCHIVED')} className="bg-white rounded-2xl border border-gray-100 p-4 text-left hover:border-slate-300">
            <p className="text-xs text-slate-500 uppercase tracking-wide">Archived</p>
            <p className="text-2xl font-bold text-slate-600 mt-0.5">{archivedCount}</p>
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-2 mb-4">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search vendors..."
              className="w-full border border-gray-200 rounded-xl pl-9 pr-3 py-2.5 text-sm bg-white" />
          </div>
          <select value={cityFilter} onChange={(e) => setCityFilter(e.target.value)}
            className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white">
            <option value="">All Cities</option>
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}
            className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white">
            <option value="">All Categories</option>
            {categories.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}
            className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white">
            <option value="">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="PENDING_VERIFICATION">Pending Verification</option>
            <option value="PUBLISHED">Published</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        </div>

        {/* Archive / restore: what is ticked, then an inline confirmation */}
        {(selected.size > 0 || asking || note) && (
          <div className="mb-4 space-y-2">
            {selected.size > 0 && !asking && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm">
                <span className="font-medium text-gray-800">{selected.size} ticked</span>
                <button type="button" onClick={() => setAsking({ action: bulkAction, ids: [...selected] })}
                  className="inline-flex items-center gap-1.5 rounded-full bg-gray-900 px-3.5 py-1.5 font-medium text-white">
                  {bulkAction === 'archive' ? <Archive className="w-4 h-4" /> : <ArchiveRestore className="w-4 h-4" />}
                  {bulkAction === 'archive' ? `Archive ${selected.size}` : `Restore ${selected.size}`}
                </button>
                <button type="button" onClick={() => setSelected(new Set())} className="text-gray-500 hover:text-gray-800">Clear</button>
              </div>
            )}
            {asking && (
              <div role="alertdialog" aria-label="Confirm" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm">
                <p className="text-gray-800">
                  {asking.action === 'archive'
                    ? `Archive ${asking.ids.length} vendor${asking.ids.length === 1 ? '' : 's'}? They leave the website and every vendor picker. Their bookings and logins stay. You can restore them any time from Archived.`
                    : `Restore ${asking.ids.length} vendor${asking.ids.length === 1 ? '' : 's'}? They come back as Draft — publish each one from its Edit page when it is ready.`}
                </p>
                <div className="mt-2 flex gap-2">
                  <button type="button" disabled={working} onClick={() => runArchive(asking.action, asking.ids)}
                    className="rounded-full bg-gray-900 px-3.5 py-1.5 font-medium text-white disabled:opacity-50">
                    {working ? 'Saving…' : asking.action === 'archive' ? 'Archive' : 'Restore'}
                  </button>
                  <button type="button" disabled={working} onClick={() => setAsking(null)}
                    className="rounded-full border border-gray-300 bg-white px-3.5 py-1.5 font-medium text-gray-700 disabled:opacity-50">Cancel</button>
                </div>
              </div>
            )}
            {note && (
              <div role="status" className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-700">
                <p>{note.text}</p>
                {note.skipped.length > 0 && (
                  <ul className="mt-1 list-disc pl-5 text-amber-800">
                    {note.skipped.map((s) => <li key={s.id}>Not archived: {s.name} — {s.reason}</li>)}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {/* Table */}
        {/* Scrolls sideways on a phone, so each row's actions stay reachable (they were cut off before 7 Dec 2026). */}
        <div className="bg-white rounded-2xl border border-gray-100 overflow-x-auto shadow-sm">
          {loading ? (
            <div className="p-8 text-center">
              <RefreshCw className="w-6 h-6 animate-spin text-amber-500 mx-auto mb-2" />
              <p className="text-gray-400 text-sm">Loading vendors...</p>
            </div>
          ) : vendors.length === 0 ? (
            <div className="p-16 text-center">
              <Store className="w-12 h-12 text-gray-200 mx-auto mb-4" />
              <p className="text-gray-500 font-medium mb-2">No vendors match these filters</p>
              <Link href="/admin/vendors/new"
                className="inline-flex items-center gap-2 bg-amber-500 text-white font-semibold px-5 py-2.5 rounded-xl text-sm hover:bg-amber-600 transition-colors">
                <Plus className="w-4 h-4" /> Add your first vendor
              </Link>
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50/50">
                  <th className="w-10 pl-5 py-3">
                    <input type="checkbox" aria-label="Tick every vendor shown" checked={allTicked}
                      onChange={() => setSelected(allTicked ? new Set() : new Set(vendors.map((v) => v.id)))} className="h-4 w-4 accent-gray-900" />
                  </th>
                  <th className="text-left px-3 py-3 font-semibold text-gray-600">Vendor</th>
                  <th className="text-left px-4 py-3 font-semibold text-gray-600 hidden sm:table-cell">City</th>
                  <th className="text-left px-4 py-3 font-semibold text-gray-600 hidden md:table-cell">Category</th>
                  <th className="text-left px-4 py-3 font-semibold text-gray-600 hidden md:table-cell">Price</th>
                  <th className="text-left px-4 py-3 font-semibold text-gray-600">Status</th>
                  <th className="text-right px-5 py-3 font-semibold text-gray-600">Actions</th>
                </tr>
              </thead>
              <tbody>
                {vendors.map((vendor) => (
                  <tr key={vendor.id} className="border-b border-gray-50 hover:bg-gray-50/50 transition-colors">
                    <td className="pl-5 py-4 align-top">
                      <input type="checkbox" aria-label={`Tick ${vendor.name}`} checked={selected.has(vendor.id)} onChange={() => tick(vendor.id)} className="mt-1 h-4 w-4 accent-gray-900" />
                    </td>
                    <td className="px-3 py-4">
                      <p className="font-medium text-gray-900 line-clamp-1 flex items-center gap-1.5">
                        {vendor.name}
                        {vendor.isFeatured && <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />}
                      </p>
                      <p className="text-xs text-gray-400 mt-0.5">/vendors/{vendor.slug}</p>
                    </td>
                    <td className="px-4 py-4 hidden sm:table-cell text-gray-600">{vendor.city}</td>
                    <td className="px-4 py-4 hidden md:table-cell">
                      <span className="text-xs bg-amber-50 text-amber-700 px-2 py-0.5 rounded-full font-medium capitalize">{vendor.category}</span>
                    </td>
                    <td className="px-4 py-4 hidden md:table-cell text-gray-500">
                      ₹{(vendor.priceMin || 0).toLocaleString('en-IN')}–{(vendor.priceMax || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-4">
                      <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${STATUS_STYLE[vendor.status]}`}>
                        {STATUS_LABEL[vendor.status]}
                      </span>
                      {vendor.status === 'PUBLISHED' && listingGaps(vendor).length > 0 && (
                        <p className="mt-1.5 max-w-44 text-xs text-amber-700">Hidden from families and Google. Add {listingGaps(vendor).join(' and ')}.</p>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2 justify-end">
                        <a href={`/vendors/${vendor.slug}`} target="_blank" rel="noopener noreferrer"
                          className="p-1.5 text-gray-400 hover:text-blue-500 hover:bg-blue-50 rounded-lg transition-colors" title="Preview">
                          <Eye className="w-4 h-4" />
                        </a>
                        <Link href={`/admin/vendors/${vendor.id}`}
                          className="p-1.5 text-gray-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors" title="Edit">
                          <Edit className="w-4 h-4" />
                        </Link>
                        <button type="button" onClick={() => setAsking({ action: vendor.status === 'ARCHIVED' ? 'restore' : 'archive', ids: [vendor.id] })}
                          className="p-1.5 text-gray-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors" title={vendor.status === 'ARCHIVED' ? 'Restore' : 'Archive'}
                          aria-label={`${vendor.status === 'ARCHIVED' ? 'Restore' : 'Archive'} ${vendor.name}`}>
                          {vendor.status === 'ARCHIVED' ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                        </button>
                        <button onClick={() => deleteVendor(vendor)} disabled={deleting === vendor.id}
                          className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-50" title="Delete">
                          {deleting === vendor.id ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <p className="text-center text-xs text-gray-400 mt-6">
          <Link href="/admin/dashboard" className="hover:text-amber-600 transition-colors">← Back to Admin Dashboard</Link>
        </p>
      </div>
    </div>
  );
}
