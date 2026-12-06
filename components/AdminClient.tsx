'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import VendorLoginCode from '@/components/admin/VendorLoginCode';
import ProfileMediaReview from '@/components/admin/ProfileMediaReview';
import { useRouter, useSearchParams } from 'next/navigation';
import { SS_PLANNING } from '@/lib/planning/ssPlanning';
import { adminSend, failureMessage } from '@/lib/adminSend';
import { isInvoiceLocked } from '@/lib/invoice/lifecycle';
import { Briefcase, MessageSquare, Phone, Plus, Trash2, Edit, RefreshCw, CheckCircle, Star, ChevronRight, Database, Tag, BookOpen, Upload, X, Eye, Search, Sparkles, Users, AtSign, Globe, Link2, Receipt, Printer, Mail, TrendingUp, AlertTriangle, Send, Lock } from 'lucide-react';

// ── Cloudinary image uploader ─────────────────────────────────────────────────
function ImageUploadField({
  value,
  onChange,
  required = false,
  placeholder = 'Upload image',
}: {
  value: string;
  onChange: (url: string) => void;
  required?: boolean;
  placeholder?: string;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    setError('');
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (data.success) {
        onChange(data.url);
      } else {
        setError(data.error || 'Upload failed');
      }
    } catch {
      setError('Upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2">
      {value ? (
        <div className="relative inline-block">
          <Image src={value} alt="preview" width={120} height={80} className="rounded-lg object-cover border border-gray-200" style={{ height: 80, width: 120, objectFit: 'cover' }} unoptimized />
          <button
            type="button"
            onClick={() => onChange('')}
            className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-rose-500 text-white rounded-full flex items-center justify-center hover:bg-rose-600 transition-colors"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="flex items-center gap-2 border-2 border-dashed border-gray-200 rounded-xl px-4 py-3 text-sm text-gray-500 hover:border-amber-300 hover:text-amber-600 hover:bg-amber-50 transition-all disabled:opacity-50 w-full"
        >
          {uploading ? (
            <><RefreshCw className="w-4 h-4 animate-spin" /> Uploading...</>
          ) : (
            <><Upload className="w-4 h-4" /> {placeholder}</>
          )}
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        required={required && !value}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ''; }}
      />
      {error && <p className="text-xs text-rose-500">{error}</p>}
    </div>
  );
}

// The sidebar now lives in components/admin/AdminShell.tsx (app/admin/layout.tsx); it links here with /admin?tab=<id>.
// These screens are the pre-Vivah-OS admin views — reachable from the shell's "More" menu until they are retired.
const TAB_IDS = ['dashboard', 'vendors', 'categories', 'special-services', 'special-vendors', 'enquiries', 'consultations', 'bookings', 'outside-vendors', 'leads', 'invoices'] as const;
type Tab = (typeof TAB_IDS)[number];
const isTab = (value: string | null): value is Tab => TAB_IDS.some((id) => id === value);

interface Stats { vendors: number; categories: number; enquiries: number; consultations: number; newEnquiries: number; newConsultations: number; bookings: number; newBookings: number; outsideVendors: number; newOutsideVendors: number; leads: number; revenue: number | null; }

// Explicit discriminated union for GET /api/stats — replaces the earlier
// two-variable (stats + statsError) representation, which let "loading",
// "failed with no prior data", and "failed but we have stale data" all be
// inferred from combinations of a nullable value and a boolean rather than
// stated directly. `error`'s `lastGood` carries forward whatever the most
// recent successful load was (or stays null if there's never been one),
// independent of how many times a subsequent refresh has failed in a row.
export type StatsState =
  | { status: 'loading' }
  | { status: 'error'; lastGood: Stats | null }
  | { status: 'success'; data: Stats };

// The dashboard's six /api/stats-derived summary cards resolve to exactly
// one of three renderable outcomes: a loading skeleton, a "—" placeholder
// (only when the fetch has failed AND there is no prior successful load to
// fall back on — never indistinguishable from a real, verified-empty
// count), or a real number (from a fresh success OR from the last
// known-good data if only a *later* refresh failed — real, if slightly
// stale, data rather than a fake 0). Extracted as a pure function so this
// decision has direct unit coverage without component-test tooling this
// codebase doesn't otherwise use.
export type DashboardStatDisplay = { kind: 'loading' } | { kind: 'unavailable' } | { kind: 'value'; value: number };

export function dashboardStatValue(statsState: StatsState, field: keyof Stats): DashboardStatDisplay {
  if (statsState.status === 'loading') return { kind: 'loading' };
  // A null value is a figure this person may not see (revenue without company-financials access) — shown as unavailable.
  const value = statsState.status === 'success' ? statsState.data[field] : statsState.lastGood ? statsState.lastGood[field] : null;
  return value === null ? { kind: 'unavailable' } : { kind: 'value', value };
}
interface InvoiceItemForm {
  description: string;
  customDescription: string;
  vendorName: string;
  amount: string;
  quantity: string;
  isFood: boolean;
  foodType: 'veg' | 'non-veg' | 'both';
  vegGuests: string;
  vegPrice: string;
  nonVegGuests: string;
  nonVegPrice: string;
}
const SERVICE_OPTIONS = ['Venue', 'Food / Catering', 'Photography', 'Videography', 'Decoration', 'Mehendi', 'Makeup', 'Band / Music', 'DJ', 'Transport', 'Invitation Cards', 'Pandit Ji', 'Custom'];
const EMPTY_INVOICE_ITEM: InvoiceItemForm = { description: '', customDescription: '', vendorName: '', amount: '', quantity: '1', isFood: false, foodType: 'veg', vegGuests: '', vegPrice: '', nonVegGuests: '', nonVegPrice: '' };
const EMPTY_INVOICE_FORM = { clientName: '', clientPhone: '', clientEmail: '', clientCity: '', eventDate: '', eventType: '', notes: '', gstEnabled: true, discountEnabled: false, discount: '', amountPaid: '' };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

interface PackageForm { name: string; price: string; description: string; features: string; isPopular: boolean; isPerPlate: boolean; image: string; }

const EMPTY_PACKAGE: PackageForm = { name: '', price: '', description: '', features: '', isPopular: false, isPerPlate: false, image: '' };

const STATUS_COLORS = {
  new: 'bg-blue-100 text-blue-700',
  contacted: 'bg-amber-100 text-amber-700',
  confirmed: 'bg-emerald-100 text-emerald-700',
  closed: 'bg-gray-100 text-gray-500',
};

const CATEGORY_EMOJI: Record<string, string> = {
  venue: '🏛️',
  photography: '📸',
  'wedding-photography': '📸',
  videography: '🎬',
  catering: '🍽️',
  decoration: '🌸',
  'floral-decoration': '🌸',
  'bridal-wear': '👗',
  'bridal-lehenga': '👗',
  mehendi: '🖐️',
  makeup: '💄',
  'bridal-makeup': '💄',
  music: '🎵',
  'band-baja': '🎺',
  transport: '🚗',
  invitation: '📨',
  jewellery: '💍',
  cake: '🎂',
  pandit: '🙏',
};

const EMPTY_VENDOR = { name: '', ownerName: '', ownerPhone: '', ownerEmail: '', category: 'venue', city: 'Patna', priceMin: '', priceMax: '', rating: '4.5', reviewCount: '', description: '', features: '', isFeatured: false, mapEmbedUrl: '' };
const EMPTY_CATEGORY = { id: '', name: '', icon: '🏛️', description: '', image: '' };
// weddingDate is a plain 'YYYY-MM-DD' string — matches bookingCreateSchema's
// strict format exactly, and is what an <input type="date"> both displays
// and produces, so no client-side date parsing is needed anywhere in this form.
const EMPTY_BOOKING_CREATE_FORM = { name: '', phone: '', city: '', weddingDate: '', weddingType: '', guestCount: '' };
const ENQUIRY_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Pure decision logic behind the Enquiry -> Booking "Create Booking" form,
// extracted (same reasoning as dashboardStatValue above) so it has direct
// unit coverage without component-test tooling this codebase doesn't
// otherwise use.
//
// Real Enquiry.eventDate data includes free-text-shaped, typo'd values like
// "20 October 20202" — JS's Date constructor parses that into a *valid*
// Date 18000 years in the future rather than failing, so it's rejected here
// by strict shape (not by trying to parse-and-check) before it ever reaches
// the form as a pre-filled value. bookingCreateSchema enforces the same
// strict shape server-side independently — this is a UX/flagging layer on
// top of that, not the only guard.
export function resolveEnquiryWeddingDate(eventDate: unknown): { weddingDate: string; warning: string } {
  const raw = typeof eventDate === 'string' ? eventDate : '';
  const valid = ENQUIRY_DATE_RE.test(raw);
  return {
    weddingDate: valid ? raw : '',
    warning: raw && !valid ? `This enquiry's event date ("${raw}") isn't valid — pick a date below.` : '',
  };
}

export interface BookingCreatePackageRow {
  packageId: string;
  quantity: number;
}
export interface BookingCreateVendorContext {
  slug: string;
  name: string;
  category: string;
  packages: { id: string; name: string; price: number; description?: string }[];
}
export interface BookingCreateItem {
  vendorId: string;
  vendorName: string;
  vendorCategory: string;
  packageName: string;
  price: number;
  quantity: number;
}

// Requires at least one selected package; builds the exact items[]/total
// shape bookingCreateSchema expects. Uses vendor.slug (never a vendor UUID)
// for every item's vendorId, matching bookingService.create()'s
// vendorRepository.findBySlug() resolution. price here is only used to
// construct a plausible payload/total estimate for the request body — the
// server independently re-resolves the authoritative price from the real
// VendorPackage regardless of what's sent (the existing price-trust
// protection, unchanged by this form).
export function buildBookingCreateItems(
  vendor: BookingCreateVendorContext,
  rows: BookingCreatePackageRow[]
): { items: BookingCreateItem[]; total: number } | { error: string } {
  const validRows = rows.filter((row) => row.packageId);
  if (validRows.length === 0) return { error: 'Select at least one package.' };

  const items = validRows.map((row) => {
    const pkg = vendor.packages.find((p) => p.id === row.packageId);
    return {
      vendorId: vendor.slug,
      vendorName: vendor.name,
      vendorCategory: vendor.category,
      packageName: pkg?.name || '',
      price: pkg?.price || 0,
      quantity: Math.max(1, row.quantity || 1),
    };
  });
  const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  return { items, total };
}

export interface BookingCreateFormFields {
  name: string;
  phone: string;
  city: string;
  weddingDate: string;
  weddingType: string;
  guestCount: string;
}

// Production-integrity fix: this form's whole purpose is letting
// services/weddingConversion.service.ts's duplicate-Wedding cross-path
// guard see the Booking's originating Enquiry — a prior version of this
// form built the POST /api/bookings body inline and never included
// enquiryId at all, so the guard had nothing to check against for any
// Booking created here (found in a production-readiness audit, after the
// guard itself had already shipped). Extracted so that omission is a
// directly testable regression, not just a visual read of the submit
// handler.
export function buildBookingCreateRequestBody(
  form: BookingCreateFormFields,
  enquiryId: string | null,
  items: BookingCreateItem[],
  total: number
) {
  return {
    name: form.name,
    phone: form.phone,
    city: form.city,
    weddingDate: form.weddingDate || undefined,
    weddingType: form.weddingType || undefined,
    guestCount: form.guestCount || undefined,
    enquiryId: enquiryId || undefined,
    items,
    total,
  };
}

export interface EnquiryCreateFormFields {
  name: string;
  phone: string;
  email: string;
  city: string;
  eventDate: string;
  guestCount: string;
  eventType: string;
  message: string;
}

const EMPTY_ENQUIRY_CREATE_FORM: EnquiryCreateFormFields = {
  name: '', phone: '', email: '', city: '', eventDate: '', guestCount: '', eventType: 'wedding', message: '',
};

export interface EnquiryCreateVendorContext {
  slug: string;
  name: string;
  category: string;
}

// Consultation -> Enquiry bridge — maps whatever fields a Consultation
// happens to have onto the existing Enquiry form shape. Deliberately doesn't
// invent values for fields Consultation has no equivalent of: vendorId/
// vendorName/vendorCategory (Consultation has no vendor of its own — the
// coordinator picks one, see EnquiryCreateVendorContext) and city (optional
// on Consultation, required on Enquiry) are left for the coordinator to
// fill in the reused form. Consultation has no `services` field on the
// Enquiry side to carry them into, so they're folded into the free-text
// message instead, alongside Consultation's own message, rather than
// dropped silently.
export function prefillEnquiryFromConsultation(consultation: AnyRecord): EnquiryCreateFormFields {
  const services: string[] = Array.isArray(consultation.services) ? consultation.services : [];
  const messageParts = [
    services.length > 0 ? `Services requested: ${services.join(', ')}` : '',
    consultation.message || '',
  ].filter(Boolean);

  return {
    name: consultation.name || '',
    phone: consultation.phone || '',
    email: consultation.email || '',
    city: consultation.city || '',
    eventDate: consultation.weddingDate || '',
    guestCount: consultation.guestCount != null ? String(consultation.guestCount) : '',
    eventType: consultation.eventType || 'wedding',
    message: messageParts.join('\n\n'),
  };
}

// Mirrors buildBookingCreateRequestBody's shape/reasoning: builds the exact
// POST /api/enquiries body so the consultationId wiring is directly
// testable rather than only visible inline in the submit handler. vendor
// comes from EnquiryCreateVendorContext — .slug (never a vendor UUID),
// matching enquiryService.create()'s vendorRepository.findBySlug()
// resolution, same as buildBookingCreateItems above.
export function buildEnquiryCreateRequestBody(
  form: EnquiryCreateFormFields,
  vendor: EnquiryCreateVendorContext,
  consultationId: string | null
) {
  return {
    vendorId: vendor.slug,
    vendorName: vendor.name,
    vendorCategory: vendor.category,
    name: form.name,
    phone: form.phone,
    email: form.email || undefined,
    city: form.city,
    eventDate: form.eventDate,
    guestCount: form.guestCount || undefined,
    eventType: form.eventType,
    message: form.message || undefined,
    consultationId: consultationId || undefined,
  };
}

export default function AdminClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // The URL is the source of truth for which screen shows, so the shell's sidebar highlights the right entry and links
  // are shareable. (/admin?tab=<id>; the sidebar lives in components/admin/AdminShell.tsx.)
  const requestedTab = searchParams.get('tab');
  const tab: Tab = isTab(requestedTab) ? requestedTab : 'dashboard';
  const setTab = useCallback((next: Tab) => router.replace(`/admin?tab=${next}`, { scroll: false }), [router]);
  // GET /api/stats's state (production integrity finding: intermittent
  // Postgres connection-pool contention under fetchAll()'s 9-way
  // simultaneous request burst, see stats.service.ts's 12-query Promise.all)
  // — see the StatsState/dashboardStatValue definitions above. This only
  // changes what's displayed when a fetch fails or is in flight — it does
  // not touch the connection pool or query pattern.
  const [statsState, setStatsState] = useState<StatsState>({ status: 'loading' });
  // Convenience accessor for every other use of stats data on this page
  // (sidebar nav badges, the pending-applications banner, the revenue
  // banner) — none of those need to distinguish loading from error, they
  // just want the best data currently available, if any. Preserves the
  // exact prior `stats: Stats | null` behavior for those call sites.
  const stats = statsState.status === 'success' ? statsState.data : statsState.status === 'error' ? statsState.lastGood : null;
  const [vendors, setVendors] = useState<AnyRecord[]>([]);
  const [categories, setCategories] = useState<AnyRecord[]>([]);
  const [enquiries, setEnquiries] = useState<AnyRecord[]>([]);
  const [consultations, setConsultations] = useState<AnyRecord[]>([]);
  const [bookings, setBookings] = useState<AnyRecord[]>([]);
  const [vendorApplications, setVendorApplications] = useState<AnyRecord[]>([]);
  const [leads, setLeads] = useState<AnyRecord[]>([]);
  const [appFilter, setAppFilter] = useState<'all' | 'new' | 'approved' | 'rejected'>('all');
  // Login codes just issued by approving a registration, by application id — each is readable only until this page is left.
  const [freshCodes, setFreshCodes] = useState<Record<string, string>>({});
  // The application whose status is being saved (approving also makes the listing and the login code, which can take a moment):
  // its buttons say "Saving…" and cannot be pressed twice.
  const [statusSaving, setStatusSaving] = useState<string | null>(null);
  // Registrations just approved whose mobile number already had a sign-in of its own — no code was issued; theirs is unchanged.
  const [existingLogins, setExistingLogins] = useState<Set<string>>(new Set());
  const [selectedLeads, setSelectedLeads] = useState<Set<string>>(new Set());
  const [enquiryFilter, setEnquiryFilter] = useState<'all' | 'new' | 'contacted' | 'closed'>('all');
  const [consultationFilter, setConsultationFilter] = useState<'all' | 'new' | 'contacted' | 'closed'>('all');
  const [bookingFilter, setBookingFilter] = useState<'all' | 'new' | 'contacted' | 'confirmed' | 'closed'>('all');
  const [loading, setLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [seedMsg, setSeedMsg] = useState('');
  const [role, setRole] = useState<'admin' | 'super_admin' | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Invoice state
  const [invoices, setInvoices] = useState<AnyRecord[]>([]);
  const [showInvoiceForm, setShowInvoiceForm] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<AnyRecord | null>(null);
  // Recording money received on an issued (locked) invoice — the only thing that may still change on it.
  const [paidEdit, setPaidEdit] = useState<{ id: string; value: string } | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<AnyRecord | null>(null);
  const [invoiceForm, setInvoiceForm] = useState(EMPTY_INVOICE_FORM);
  const [invoiceItems, setInvoiceItems] = useState<InvoiceItemForm[]>([{ ...EMPTY_INVOICE_ITEM }]);

  // "Create Booking" (from an Enquiry) state — reuses the existing public
  // POST /api/bookings, bookingCreateSchema, and bookingService.create()
  // unchanged (see security note on handleBookingCreateSubmit below).
  // Booking starts at its schema default (NEW); confirming it into a
  // Wedding is the existing, separate confirm action on the Bookings tab —
  // this form only ever creates the booking, never confirms it.
  const [showBookingCreateForm, setShowBookingCreateForm] = useState(false);
  const [bookingCreateForm, setBookingCreateForm] = useState(EMPTY_BOOKING_CREATE_FORM);
  // Captured once, at the moment the form opens, from data already loaded
  // by fetchAll() (vendors[], which already includes packages — no new
  // fetch). `slug` is the field bookingService.create() actually resolves
  // by (vendorRepository.findBySlug) — never the vendor's UUID `id`.
  const [bookingCreateVendor, setBookingCreateVendor] = useState<BookingCreateVendorContext | null>(null);
  // Production-integrity fix: captured so handleBookingCreateSubmit can send
  // it as Booking.enquiryId — without this, the duplicate-Wedding cross-path
  // guard (services/weddingConversion.service.ts) has no real link to check
  // against, and is a silent no-op for every Booking this form creates.
  const [bookingCreateEnquiryId, setBookingCreateEnquiryId] = useState<string | null>(null);
  const [bookingCreatePackages, setBookingCreatePackages] = useState<{ packageId: string; quantity: number }[]>([]);
  const [bookingCreateDateWarning, setBookingCreateDateWarning] = useState('');
  const [bookingCreateError, setBookingCreateError] = useState('');
  const [bookingCreateSubmitting, setBookingCreateSubmitting] = useState(false);
  // A save, delete or status change that failed: shown in the red banner at the top instead of vanishing (lib/adminSend.ts).
  const [actionError, setActionError] = useState('');
  // Runs one save / delete. On failure the reason goes in the banner and it returns null, so the caller keeps the form open
  // with what was typed.
  const send = async (url: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown) => {
    setActionError('');
    const result = await adminSend(url, method, body);
    if (!result.ok) {
      setActionError(result.message);
      return null;
    }
    return result;
  };

  // "Start Enquiry" (from a Consultation) state — reuses the existing public
  // POST /api/enquiries, enquiryCreateSchema, and enquiryService.create()
  // unchanged. Unlike "Create Booking" above (which reads its vendor off
  // the source Enquiry's own vendorId), a Consultation has no vendor of its
  // own, so the coordinator picks one here via enquiryCreateVendorSearch —
  // see prefillEnquiryFromConsultation's comment for why.
  const [showEnquiryCreateForm, setShowEnquiryCreateForm] = useState(false);
  const [enquiryCreateForm, setEnquiryCreateForm] = useState<EnquiryCreateFormFields>(EMPTY_ENQUIRY_CREATE_FORM);
  const [enquiryCreateConsultationId, setEnquiryCreateConsultationId] = useState<string | null>(null);
  const [enquiryCreateVendor, setEnquiryCreateVendor] = useState<EnquiryCreateVendorContext | null>(null);
  const [enquiryCreateVendorSearch, setEnquiryCreateVendorSearch] = useState('');
  const [enquiryCreateError, setEnquiryCreateError] = useState('');
  const [enquiryCreateSubmitting, setEnquiryCreateSubmitting] = useState(false);

  const copyPortfolioLink = (vendorId: string) => {
    const url = `${window.location.origin}/portfolio/${vendorId}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedId(vendorId);
      setTimeout(() => setCopiedId(null), 2000);
    });
  };

  // Vendor form
  const [showAddVendor, setShowAddVendor] = useState(false);
  const [editingVendor, setEditingVendor] = useState<AnyRecord | null>(null);
  const [vendorForm, setVendorForm] = useState(EMPTY_VENDOR);
  const [vendorImages, setVendorImages] = useState<string[]>(['']);
  const [packages, setPackages] = useState<PackageForm[]>([{ ...EMPTY_PACKAGE }]);
  const vendorFormRef = useRef<HTMLDivElement>(null);
  const [vendorSearch, setVendorSearch] = useState('');

  // Scroll to form whenever it opens (add or edit)
  useEffect(() => {
    if (showAddVendor && vendorFormRef.current) {
      vendorFormRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [showAddVendor, editingVendor]);

  // Category form
  const [showAddCategory, setShowAddCategory] = useState(false);
  const [editingCategory, setEditingCategory] = useState<AnyRecord | null>(null);
  const [categoryForm, setCategoryForm] = useState(EMPTY_CATEGORY);

  // Special services form (same shape as category, but isSpecial=true)
  const [showAddSpecialCategory, setShowAddSpecialCategory] = useState(false);
  const [editingSpecialCategory, setEditingSpecialCategory] = useState<AnyRecord | null>(null);
  const [specialCategoryForm, setSpecialCategoryForm] = useState(EMPTY_CATEGORY);
  // Special vendor form (reuses vendor form, category limited to special service ids)
  const [showAddSpecialVendor, setShowAddSpecialVendor] = useState(false);
  const [editingSpecialVendor, setEditingSpecialVendor] = useState<AnyRecord | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, vRes, cRes, eRes, conRes, bRes, appRes, lRes, invRes] = await Promise.all([
        fetch('/api/stats'),
        fetch('/api/vendors?limit=100'),
        fetch('/api/categories'),
        fetch('/api/enquiries'),
        fetch('/api/consultations'),
        fetch('/api/bookings'),
        fetch('/api/vendor-applications'),
        fetch('/api/leads'),
        fetch('/api/invoices'),
      ]);
      const [s, v, c, e, con, b, app, l, inv] = await Promise.all([sRes.json(), vRes.json(), cRes.json(), eRes.json(), conRes.json(), bRes.json(), appRes.json(), lRes.json(), invRes.json()]);
      // Stats gets its own explicit success/failure branch (the other 8
      // requests already only update their own state on success, leaving
      // prior data in place on failure — stats needs the same, plus a
      // visible signal). On failure, carries forward whatever the most
      // recent successful load was (from either a prior 'success' or a
      // prior 'error's own lastGood) rather than losing it on a second
      // consecutive failure.
      if (s.success) {
        setStatsState({ status: 'success', data: s.data });
      } else {
        setStatsState((prev) => ({
          status: 'error',
          lastGood: prev.status === 'success' ? prev.data : prev.status === 'error' ? prev.lastGood : null,
        }));
      }
      if (v.success) setVendors(v.data);
      if (c.success) setCategories(c.data);
      if (e.success) setEnquiries(e.data);
      if (con.success) setConsultations(con.data);
      if (b.success) setBookings(b.data);
      if (app.success) setVendorApplications(app.data);
      if (l.success) setLeads(l.data);
      if (inv.success) setInvoices(inv.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  useEffect(() => {
    fetch('/api/admin/me').then(r => r.json()).then(d => setRole(d.role));
  }, []);

  const handleSeed = async () => {
    setSeeding(true); setSeedMsg('');
    try {
      const res = await fetch('/api/seed', { method: 'POST' });
      const data = await res.json();
      setSeedMsg(data.message || 'Seeded!');
      fetchAll();
    } finally { setSeeding(false); }
  };

  // ── Vendor handlers ────────────────────────────────────────────────────────
  const handleDeleteVendor = async (id: string) => {
    if (!confirm('Delete this vendor?')) return;
    await send(`/api/vendors/${id}`, 'DELETE');
    fetchAll();
  };

  const isVendorFormValid = Boolean(
    vendorForm.name.trim() &&
    vendorForm.description.trim() &&
    vendorForm.priceMin &&
    vendorForm.priceMax &&
    vendorImages[0]?.trim()
  );

  const addPackageRow = () => setPackages((p) => [...p, { ...EMPTY_PACKAGE }]);
  const removePackageRow = (i: number) => setPackages((p) => p.filter((_, idx) => idx !== i));
  const updatePackage = (i: number, key: keyof PackageForm, value: string | boolean) =>
    setPackages((p) => p.map((pkg, idx) => idx === i ? { ...pkg, [key]: value } : pkg));

  const openEditVendor = (v: AnyRecord) => {
    setEditingVendor(v);
    setVendorForm({
      name: v.name, ownerName: v.ownerName || '', ownerPhone: v.ownerPhone || '', ownerEmail: v.ownerEmail || '',
      category: v.category, city: v.city,
      priceMin: v.priceMin, priceMax: v.priceMax, rating: v.rating,
      reviewCount: v.reviewCount, description: v.description,
      features: (v.features || []).join(', '), isFeatured: v.isFeatured,
      mapEmbedUrl: v.mapEmbedUrl || '',
    });
    const imgs = v.images?.length ? v.images : v.image ? [v.image] : [''];
    setVendorImages(imgs);
    setPackages(
      v.packages?.length
        ? v.packages.map((p: AnyRecord) => ({
            name: p.name || '', price: String(p.price || ''),
            description: p.description || '',
            features: (p.features || []).join(', '),
            isPopular: p.isPopular || false,
            isPerPlate: p.isPerPlate || false,
            image: p.image || '',
          }))
        : [{ ...EMPTY_PACKAGE }]
    );
    setShowAddVendor(true);
  };

  const handleVendorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const builtPackages = packages
      .filter((p) => p.name && p.price)
      .map((p, i) => ({
        id: `pkg-${i + 1}`,
        name: p.name,
        price: Number(p.price),
        description: p.description,
        features: p.features.split(',').map((f) => f.trim()).filter(Boolean),
        isPopular: p.isPopular,
        isPerPlate: p.isPerPlate,
        ...(p.image ? { image: p.image } : {}),
      }));

    const cleanImages = vendorImages.map((u) => u.trim()).filter(Boolean);
    const payload = {
      ...vendorForm,
      ownerName: vendorForm.ownerName.trim(),
      ownerPhone: vendorForm.ownerPhone.trim(),
      ownerEmail: vendorForm.ownerEmail.trim(),
      id: editingVendor ? editingVendor.id : `${vendorForm.category}-${Date.now()}`,
      image: cleanImages[0] || '',
      images: cleanImages,
      priceMin: Number(vendorForm.priceMin),
      priceMax: Number(vendorForm.priceMax),
      rating: Number(vendorForm.rating),
      reviewCount: Number(vendorForm.reviewCount),
      features: vendorForm.features.split(',').map((f) => f.trim()).filter(Boolean),
      packages: builtPackages,
    };

    const saved = editingVendor
      ? await send(`/api/vendors/${editingVendor.id}`, 'PUT', payload)
      : await send('/api/vendors', 'POST', payload);
    if (!saved) return;
    setShowAddVendor(false);
    setEditingVendor(null);
    setVendorForm(EMPTY_VENDOR);
    setVendorImages(['']);
    setPackages([{ ...EMPTY_PACKAGE }]);
    fetchAll();
  };

  // ── Category handlers ──────────────────────────────────────────────────────
  const handleDeleteCategory = async (id: string) => {
    if (!confirm('Delete this category?')) return;
    await send(`/api/categories/${id}`, 'DELETE');
    fetchAll();
  };

  const openAddCategory = () => {
    setEditingCategory(null);
    setCategoryForm(EMPTY_CATEGORY);
    setShowAddCategory(true);
  };

  const openEditCategory = (c: AnyRecord) => {
    setEditingCategory(c);
    setCategoryForm({ id: c.id, name: c.name, icon: c.icon, description: c.description, image: c.image || '' });
    setShowAddCategory(true);
  };

  const handleCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const saved = editingCategory
      ? await send(`/api/categories/${editingCategory.id}`, 'PUT', categoryForm)
      : await send('/api/categories', 'POST', { ...categoryForm, vendorCount: 0 });
    if (!saved) return;
    setShowAddCategory(false);
    setEditingCategory(null);
    setCategoryForm(EMPTY_CATEGORY);
    fetchAll();
  };

  // ── Special service category handlers ─────────────────────────────────────
  const specialCategories = categories.filter((c) => c.isSpecial);
  const regularCategories = categories.filter((c) => !c.isSpecial);
  const regularVendors = vendors.filter((v) => !specialCategories.some((sc) => sc.id === v.category));
  const specialVendors = vendors.filter((v) => specialCategories.some((sc) => sc.id === v.category));

  const openAddSpecialCategory = () => {
    setEditingSpecialCategory(null);
    setSpecialCategoryForm(EMPTY_CATEGORY);
    setShowAddSpecialCategory(true);
  };

  const openEditSpecialCategory = (c: AnyRecord) => {
    setEditingSpecialCategory(c);
    setSpecialCategoryForm({ id: c.id, name: c.name, icon: c.icon, description: c.description, image: c.image || '' });
    setShowAddSpecialCategory(true);
  };

  const handleSpecialCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const saved = editingSpecialCategory
      ? await send(`/api/categories/${editingSpecialCategory.id}`, 'PUT', { ...specialCategoryForm, isSpecial: true })
      : await send('/api/categories', 'POST', { ...specialCategoryForm, isSpecial: true, vendorCount: 0 });
    if (!saved) return;
    setShowAddSpecialCategory(false);
    setEditingSpecialCategory(null);
    setSpecialCategoryForm(EMPTY_CATEGORY);
    fetchAll();
  };

  const handleDeleteSpecialCategory = async (id: string) => {
    if (!confirm('Delete this special service category?')) return;
    await send(`/api/categories/${id}`, 'DELETE');
    fetchAll();
  };

  const openEditSpecialVendor = (v: AnyRecord) => {
    setEditingSpecialVendor(v);
    setEditingVendor(v);
    setVendorForm({
      name: v.name, ownerName: v.ownerName || '', ownerPhone: v.ownerPhone || '', ownerEmail: v.ownerEmail || '',
      category: v.category, city: v.city,
      priceMin: v.priceMin, priceMax: v.priceMax, rating: v.rating,
      reviewCount: v.reviewCount, description: v.description,
      features: (v.features || []).join(', '), isFeatured: v.isFeatured,
      mapEmbedUrl: v.mapEmbedUrl || '',
    });
    const imgs = v.images?.length ? v.images : v.image ? [v.image] : [''];
    setVendorImages(imgs);
    setPackages(
      v.packages?.length
        ? v.packages.map((p: AnyRecord) => ({
            name: p.name || '', price: String(p.price || ''),
            description: p.description || '',
            features: (p.features || []).join(', '),
            isPopular: p.isPopular || false,
            isPerPlate: p.isPerPlate || false,
            image: p.image || '',
          }))
        : [{ ...EMPTY_PACKAGE }]
    );
    setShowAddSpecialVendor(true);
  };

  const handleSpecialVendorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const builtPackages = packages
      .filter((p) => p.name && p.price)
      .map((p, i) => ({
        id: `pkg-${i + 1}`, name: p.name, price: Number(p.price),
        description: p.description,
        features: p.features.split(',').map((f) => f.trim()).filter(Boolean),
        isPopular: p.isPopular,
        isPerPlate: p.isPerPlate,
        ...(p.image ? { image: p.image } : {}),
      }));
    const cleanImages = vendorImages.map((u) => u.trim()).filter(Boolean);
    const payload = {
      ...vendorForm,
      ownerName: vendorForm.ownerName.trim(),
      ownerPhone: vendorForm.ownerPhone.trim(),
      ownerEmail: vendorForm.ownerEmail.trim(),
      id: editingSpecialVendor ? editingSpecialVendor.id : `${vendorForm.category}-${Date.now()}`,
      image: cleanImages[0] || '',
      images: cleanImages,
      priceMin: Number(vendorForm.priceMin),
      priceMax: Number(vendorForm.priceMax),
      rating: Number(vendorForm.rating),
      reviewCount: Number(vendorForm.reviewCount),
      features: vendorForm.features.split(',').map((f) => f.trim()).filter(Boolean),
      packages: builtPackages,
    };
    const saved = editingSpecialVendor
      ? await send(`/api/vendors/${editingSpecialVendor.id}`, 'PUT', payload)
      : await send('/api/vendors', 'POST', payload);
    if (!saved) return;
    setShowAddSpecialVendor(false);
    setEditingSpecialVendor(null);
    setEditingVendor(null);
    setVendorForm(EMPTY_VENDOR);
    setVendorImages(['']);
    setPackages([{ ...EMPTY_PACKAGE }]);
    fetchAll();
  };

  const handleDeleteLead = async (id: string) => {
    if (!confirm('Delete this lead?')) return;
    if (!(await send(`/api/leads/${id}`, 'DELETE'))) return;
    setSelectedLeads((prev) => { const next = new Set(prev); next.delete(id); return next; });
    fetchAll();
  };

  const handleDeleteSelectedLeads = async () => {
    if (selectedLeads.size === 0) return;
    if (!confirm(`Delete ${selectedLeads.size} selected lead${selectedLeads.size > 1 ? 's' : ''}?`)) return;
    setActionError('');
    const ids = [...selectedLeads];
    const results = await Promise.all(ids.map((id) => adminSend(`/api/leads/${id}`, 'DELETE')));
    const failed = ids.filter((_, i) => !results[i].ok);
    const firstFailure = results.find((r) => !r.ok);
    if (firstFailure && !firstFailure.ok) {
      setActionError(`${failed.length} of ${ids.length} leads were not deleted — ${firstFailure.message}`);
    }
    // Only the ones that failed stay ticked, so pressing Delete again retries just those.
    setSelectedLeads(new Set(failed));
    fetchAll();
  };

  const handleStatusChange = async (type: 'enquiries' | 'consultations', id: string, status: string) => {
    await send(`/api/${type}/${id}`, 'PUT', { status });
    fetchAll();
  };

  // Invoice computations (computed from state, used in invoice form JSX)
  const calcItemAmount = (item: InvoiceItemForm): number => {
    if (item.isFood) {
      const vg = parseInt(item.vegGuests) || 0;
      const vp = parseFloat(item.vegPrice) || 0;
      const ng = parseInt(item.nonVegGuests) || 0;
      const np = parseFloat(item.nonVegPrice) || 0;
      if (item.foodType === 'veg') return vg * vp;
      if (item.foodType === 'non-veg') return ng * np;
      return vg * vp + ng * np;
    }
    return (parseFloat(item.amount) || 0) * (parseInt(item.quantity) || 1);
  };
  const invoiceSubtotal = invoiceItems.reduce((sum, item) => sum + calcItemAmount(item), 0);
  const invoiceDiscountAmt = invoiceForm.discountEnabled ? (parseFloat(invoiceForm.discount) || 0) : 0;
  const invoiceGstAmt = invoiceForm.gstEnabled ? Math.round((invoiceSubtotal - invoiceDiscountAmt) * 0.18) : 0;
  const invoiceTotal = invoiceSubtotal - invoiceDiscountAmt + invoiceGstAmt;
  const invoiceAmountPaid = parseFloat(invoiceForm.amountPaid) || 0;
  const invoiceBalanceDue = invoiceTotal - invoiceAmountPaid;

  // Preview invoice computed strings (safe — only used when previewInvoice is non-null)
  const prevInv = previewInvoice;
  const prevDocLabel = Number(prevInv?.amountPaid) > 0 ? 'INVOICE' : 'QUOTATION';
  const prevDocTitle = Number(prevInv?.amountPaid) > 0 ? 'Invoice' : 'Quotation';
  const prevPhone = prevInv?.clientPhone?.replace(/\D/g, '') || '';
  const prevWaPhone = prevPhone.startsWith('91') ? prevPhone : `91${prevPhone}`;
  const prevWaText = prevInv ? encodeURIComponent(
    `*ShaadiShopping ${prevDocTitle}*\n` +
    `${prevDocTitle} No: ${prevInv.invoiceNumber}\n` +
    `Date: ${new Date(prevInv.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}\n\n` +
    `*Client:* ${prevInv.clientName}\n` +
    (prevInv.eventDate ? `*Event Date:* ${new Date(prevInv.eventDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}\n` : '') +
    (prevInv.eventType ? `*Event:* ${prevInv.eventType}\n` : '') +
    `\n*Services:*\n` +
    (prevInv.items || []).map((it: AnyRecord) => `• ${it.description}${it.vendorName ? ` (${it.vendorName})` : ''} × ${it.quantity} — ₹${(it.amount * it.quantity).toLocaleString('en-IN')}`).join('\n') +
    `\n\nSubtotal: ₹${prevInv.subtotal?.toLocaleString('en-IN')}` +
    ((prevInv.discount ?? 0) > 0 ? `\nDiscount: -₹${prevInv.discount?.toLocaleString('en-IN')}` : '') +
    (prevInv.gstAmount > 0 ? `\nGST (18%): ₹${prevInv.gstAmount?.toLocaleString('en-IN')}` : '') +
    `\n*Total: ₹${prevInv.total?.toLocaleString('en-IN')}*` +
    ((prevInv.amountPaid ?? 0) > 0 ? `\nAmount Paid: ₹${prevInv.amountPaid?.toLocaleString('en-IN')}\n*Balance Due: ₹${(prevInv.total - prevInv.amountPaid).toLocaleString('en-IN')}*` : '') +
    (prevInv.notes ? `\n\n${prevInv.notes}` : '') +
    `\n\nThank you for choosing ShaadiShopping! 🎊`
  ) : '';
  const prevMailSubject = prevInv ? encodeURIComponent(`${prevDocTitle} ${prevInv.invoiceNumber} from ShaadiShopping`) : '';
  const prevMailBody = prevInv ? encodeURIComponent(
    `Dear ${prevInv.clientName},\n\nPlease find your ${prevDocTitle.toLowerCase()} details below:\n\n${prevDocTitle} No: ${prevInv.invoiceNumber}\nDate: ${new Date(prevInv.createdAt).toLocaleDateString('en-IN')}\n\nServices:\n` +
    (prevInv.items || []).map((it: AnyRecord) => `- ${it.description}${it.vendorName ? ` (${it.vendorName})` : ''}: ₹${(it.amount * it.quantity).toLocaleString('en-IN')}`).join('\n') +
    `\n\nSubtotal: ₹${prevInv.subtotal?.toLocaleString('en-IN')}` +
    ((prevInv.discount ?? 0) > 0 ? `\nDiscount: -₹${prevInv.discount?.toLocaleString('en-IN')}` : '') +
    (prevInv.gstAmount > 0 ? `\nGST (18%): ₹${prevInv.gstAmount?.toLocaleString('en-IN')}` : '') +
    `\nTotal: ₹${prevInv.total?.toLocaleString('en-IN')}` +
    ((prevInv.amountPaid ?? 0) > 0 ? `\nAmount Paid: ₹${prevInv.amountPaid?.toLocaleString('en-IN')}\nBalance Due: ₹${(prevInv.total - prevInv.amountPaid).toLocaleString('en-IN')}` : '') +
    (prevInv.notes ? `\n\n${prevInv.notes}` : '') +
    `\n\nThank you!\nTeam ShaadiShopping`
  ) : '';

  const handlePrint = () => {
    const overlay = document.getElementById('invoice-modal-overlay');
    if (!overlay) { window.print(); return; }

    const hiddenEls: Array<{ el: HTMLElement; was: string }> = [];

    // Walk up from overlay all the way to <body>, hiding every sibling at each level.
    // This catches the admin sidebar, topbar, and any intermediate wrappers regardless
    // of how deep the Next.js DOM nests them.
    let cursor: HTMLElement = overlay;
    while (cursor.parentElement && cursor.parentElement !== document.documentElement) {
      const parent = cursor.parentElement;
      Array.from(parent.children).forEach(child => {
        const el = child as HTMLElement;
        if (el !== cursor) {
          hiddenEls.push({ el, was: el.style.display });
          el.style.setProperty('display', 'none', 'important');
        }
      });
      cursor = parent;
    }

    // Flatten the overlay: remove fixed position + dark backdrop so it prints inline
    const prevOverlay = { position: overlay.style.position, background: overlay.style.background, padding: overlay.style.padding };
    overlay.style.setProperty('position', 'static', 'important');
    overlay.style.setProperty('background', 'transparent', 'important');
    overlay.style.setProperty('padding', '0', 'important');

    const inner = overlay.firstElementChild as HTMLElement | null;
    const prevInner = { maxHeight: inner?.style.maxHeight ?? '', overflow: inner?.style.overflow ?? '' };
    if (inner) {
      inner.style.setProperty('max-height', 'none', 'important');
      inner.style.setProperty('overflow', 'visible', 'important');
      inner.style.setProperty('box-shadow', 'none', 'important');
      inner.style.setProperty('border-radius', '0', 'important');
      inner.style.setProperty('max-width', '100%', 'important');
    }

    const restore = () => {
      hiddenEls.forEach(({ el, was }) => { el.style.display = was; });
      overlay.style.position = prevOverlay.position;
      overlay.style.background = prevOverlay.background;
      overlay.style.padding = prevOverlay.padding;
      if (inner) {
        inner.style.maxHeight = prevInner.maxHeight;
        inner.style.overflow = prevInner.overflow;
        inner.style.removeProperty('box-shadow');
        inner.style.removeProperty('border-radius');
        inner.style.removeProperty('max-width');
      }
      window.removeEventListener('afterprint', restore);
    };

    window.addEventListener('afterprint', restore);
    window.print();
  };

  const handleInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const items = invoiceItems
      .filter((i) => {
        const desc = i.description === 'Custom' ? i.customDescription : i.description;
        if (i.isFood) return desc && calcItemAmount(i) > 0;
        return desc && i.amount;
      })
      .map((i) => {
        const desc = i.description === 'Custom' ? i.customDescription : i.description;
        if (i.isFood) {
          const parts: string[] = [];
          if (i.foodType === 'veg' || i.foodType === 'both') parts.push(`${i.vegGuests} Veg × ₹${i.vegPrice}/plate`);
          if (i.foodType === 'non-veg' || i.foodType === 'both') parts.push(`${i.nonVegGuests} Non-Veg × ₹${i.nonVegPrice}/plate`);
          return { description: `${desc}${parts.length ? ' (' + parts.join(' + ') + ')' : ''}`, vendorName: i.vendorName || undefined, amount: calcItemAmount(i), quantity: 1 };
        }
        return { description: desc, vendorName: i.vendorName || undefined, amount: parseFloat(i.amount), quantity: parseInt(i.quantity) || 1 };
      });
    const payload = { ...invoiceForm, items, subtotal: invoiceSubtotal, discount: invoiceDiscountAmt, gstAmount: invoiceGstAmt, total: invoiceTotal, amountPaid: invoiceAmountPaid };
    if (editingInvoice) {
      if (!(await send(`/api/invoices/${editingInvoice._id}`, 'PUT', payload))) return;
    } else {
      setActionError('');
      let res: Response;
      let data: AnyRecord | null;
      try {
        res = await fetch('/api/invoices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        data = await res.json().catch(() => null);
      } catch {
        setActionError(failureMessage(0, null));
        return;
      }
      // This customer already has a wedding: its invoices are managed inside the wedding (Money), not here. Creating a separate
      // standalone invoice is still possible, but only on purpose.
      if (res.status === 409 && data?.code === 'HAS_WEDDING') {
        if (!window.confirm(`${data?.error}

Create a separate standalone invoice anyway?`)) return;
        const retry = await send('/api/invoices', 'POST', { ...payload, confirmStandalone: true });
        if (!retry) return;
        data = retry.data as AnyRecord;
      } else if (!res.ok || !data?.success) {
        setActionError(failureMessage(res.status, data));
        return;
      }
      if (data?.success) setPreviewInvoice(data.data);
    }
    setShowInvoiceForm(false);
    setEditingInvoice(null);
    setInvoiceForm(EMPTY_INVOICE_FORM);
    setInvoiceItems([{ ...EMPTY_INVOICE_ITEM }]);
    fetchAll();
  };

  // Opens the "Create Booking" form from an Enquiry card, pre-filled from
  // the enquiry and its already-loaded vendor (vendors[] already includes
  // packages via fetchAll() — no new fetch). eventDate is only carried
  // forward when it's a real YYYY-MM-DD value; real Enquiry data has
  // included free-text-shaped, typo'd dates (e.g. "20 October 20202") that
  // JS's Date constructor would otherwise silently parse into a valid but
  // nonsensical date — those are flagged instead of carried forward.
  const openBookingCreateForm = (enquiry: AnyRecord, vendor: AnyRecord) => {
    const { weddingDate, warning } = resolveEnquiryWeddingDate(enquiry.eventDate);
    setBookingCreateForm({
      name: enquiry.name || '',
      phone: enquiry.phone || '',
      city: enquiry.city || '',
      weddingDate,
      weddingType: enquiry.eventType || '',
      guestCount: enquiry.guestCount ? String(enquiry.guestCount) : '',
    });
    setBookingCreateEnquiryId(enquiry._id);
    setBookingCreateDateWarning(warning);
    // vendor comes from vendors[] (AnyRecord, loosely typed) — its packages
    // are real VendorPackage rows (id/name/price always present), narrowed
    // here to BookingCreateVendorContext's stricter shape.
    setBookingCreateVendor({
      slug: vendor.slug,
      name: vendor.name,
      category: enquiry.vendorCategory,
      packages: (vendor.packages || []) as BookingCreateVendorContext['packages'],
    });
    setBookingCreatePackages([]);
    setBookingCreateError('');
    setTab('bookings');
    setShowBookingCreateForm(true);
  };

  // Reuses POST /api/bookings, bookingCreateSchema, and bookingService
  // .create() completely unchanged — the same public, unauthenticated
  // endpoint the /cart checkout already uses. Reviewed before building this:
  // calling it from an authenticated admin session doesn't grant the public
  // anything new (the route's own exposure is identical either way), price
  // stays server-resolved from the real VendorPackage regardless of who
  // calls it (the existing price-trust protection), and an admin already
  // holds far broader capabilities than "create one NEW-status Booking" —
  // so this isn't a new privilege-escalation path. The endpoint's known,
  // already-triaged gap (no rate limiting, same class as /api/enquiries and
  // /api/leads) is unaffected by this new caller and isn't a concrete
  // blocker for this change; it stays exactly as already assessed
  // (post-launch hardening), not something this PR takes on.
  //
  // Booking is created at its schema default status (NEW) — this form never
  // confirms it. The existing confirm action on the Bookings tab (PR #84)
  // is what drives NEW -> CONFIRMED -> Wedding -> Workspace.
  const handleBookingCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingCreateVendor) return;

    const result = buildBookingCreateItems(bookingCreateVendor, bookingCreatePackages);
    if ('error' in result) {
      setBookingCreateError(result.error);
      return;
    }
    const { items, total } = result;

    setBookingCreateSubmitting(true);
    setBookingCreateError('');
    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildBookingCreateRequestBody(bookingCreateForm, bookingCreateEnquiryId, items, total)),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setBookingCreateError(data.error || 'Failed to create booking.');
        return;
      }
      // Only close/reset on a confirmed successful response.
      setShowBookingCreateForm(false);
      setBookingCreateForm(EMPTY_BOOKING_CREATE_FORM);
      setBookingCreateVendor(null);
      setBookingCreateEnquiryId(null);
      setBookingCreatePackages([]);
      setBookingCreateDateWarning('');
      setBookingCreateError('');
      fetchAll();
    } catch {
      setBookingCreateError('Network error. Please try again.');
    } finally {
      setBookingCreateSubmitting(false);
    }
  };

  // Opens the "Start Enquiry" form from a Consultation card, prefilled with
  // whatever fields prefillEnquiryFromConsultation can map — no new fetch,
  // vendors[] is already loaded by fetchAll() for the vendor picker below.
  const openEnquiryCreateForm = (consultation: AnyRecord) => {
    setEnquiryCreateForm(prefillEnquiryFromConsultation(consultation));
    setEnquiryCreateConsultationId(consultation._id);
    setEnquiryCreateVendor(null);
    setEnquiryCreateVendorSearch('');
    setEnquiryCreateError('');
    setTab('enquiries');
    setShowEnquiryCreateForm(true);
  };

  // Reuses POST /api/enquiries, enquiryCreateSchema, and enquiryService
  // .create() completely unchanged — the same public, unauthenticated
  // endpoint the /vendors/[id] enquiry widget already uses. Same reasoning
  // as handleBookingCreateSubmit above for why calling it from an
  // authenticated admin session isn't a new privilege-escalation path.
  const handleEnquiryCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enquiryCreateVendor) {
      setEnquiryCreateError('Select a vendor for this enquiry.');
      return;
    }

    setEnquiryCreateSubmitting(true);
    setEnquiryCreateError('');
    try {
      const res = await fetch('/api/enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildEnquiryCreateRequestBody(enquiryCreateForm, enquiryCreateVendor, enquiryCreateConsultationId)),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setEnquiryCreateError(data.error || 'Failed to create enquiry.');
        return;
      }
      // Only close/reset on a confirmed successful response.
      setShowEnquiryCreateForm(false);
      setEnquiryCreateForm(EMPTY_ENQUIRY_CREATE_FORM);
      setEnquiryCreateConsultationId(null);
      setEnquiryCreateVendor(null);
      setEnquiryCreateVendorSearch('');
      setEnquiryCreateError('');
      fetchAll();
    } catch {
      setEnquiryCreateError('Network error. Please try again.');
    } finally {
      setEnquiryCreateSubmitting(false);
    }
  };

  return (
    <div>
      {actionError && (
        <div role="alert" className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-2rem)] max-w-xl flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3 shadow-lg">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span className="flex-1">{actionError}</span>
          <button type="button" onClick={() => setActionError('')} aria-label="Close message" className="-m-1 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-red-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {/* Main */}
      <main>
        <div className="p-6 max-w-6xl">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="text-2xl font-bold text-gray-900 font-playfair capitalize">{tab}</h1>
              {tab === 'dashboard' ? (
                <div className="mt-0.5">
                  <p className="text-gray-700 text-sm font-semibold">Vivah OS</p>
                  <p className="text-gray-400 text-xs">Powered by ShaadiShopping</p>
                </div>
              ) : (
                <p className="text-gray-500 text-sm mt-0.5">ShaadiShopping Admin Panel</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button onClick={fetchAll} disabled={loading} className="flex items-center gap-2 text-gray-500 hover:text-gray-700 text-sm border border-gray-200 px-3 py-2 rounded-xl hover:bg-white transition-all">
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
          </div>

          {/* DASHBOARD */}
          {tab === 'dashboard' && (
            <div>
              {/* Stats failed to load this refresh. With no prior successful
                  load, the summary cards below show a "—" placeholder —
                  never a bare 0, so a failed fetch can never be misread as a
                  verified-empty count. With a prior successful load, they
                  keep showing those last real numbers instead of blanking
                  them — real, if possibly stale, data rather than a fake 0. */}
              {statsState.status === 'error' && (
                <div className="w-full mb-5 flex items-center gap-3 bg-red-50 border border-red-200 rounded-2xl px-5 py-4">
                  <AlertTriangle className="w-5 h-5 text-red-500 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-red-800 text-sm">Dashboard stats failed to load</p>
                    <p className="text-red-600 text-xs mt-0.5">
                      {statsState.lastGood
                        ? 'Showing the last successfully loaded numbers — they may be out of date.'
                        : 'The counts below are not real data — this is a failed refresh, not a verified 0.'}
                    </p>
                  </div>
                  <button
                    onClick={fetchAll}
                    className="text-xs font-semibold text-red-700 border border-red-300 rounded-lg px-3 py-1.5 hover:bg-red-100 flex-shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Notification banner for pending vendor applications */}
              {(stats?.newOutsideVendors ?? 0) > 0 && (
                <button
                  onClick={() => setTab('outside-vendors')}
                  className="w-full mb-5 flex items-center gap-4 bg-indigo-50 border border-indigo-200 rounded-2xl px-5 py-4 text-left hover:bg-indigo-100 transition-all group"
                >
                  <div className="w-10 h-10 bg-indigo-500 rounded-xl flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                    <Users className="w-5 h-5 text-white" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-indigo-800 text-sm">
                      {stats!.newOutsideVendors} new vendor application{stats!.newOutsideVendors > 1 ? 's' : ''} pending review
                    </p>
                    <p className="text-indigo-500 text-xs mt-0.5">Click to review and approve — approved vendors are automatically listed on the site.</p>
                  </div>
                  <ChevronRight className="w-5 h-5 text-indigo-400 flex-shrink-0" />
                </button>
              )}

              {/* Revenue highlight */}
              {(stats?.revenue ?? 0) > 0 && (
                <div className="w-full mb-5 bg-gradient-to-r from-amber-500 to-rose-500 rounded-2xl px-6 py-5 flex items-center justify-between">
                  <div>
                    <p className="text-white/80 text-xs font-semibold uppercase tracking-widest mb-1">Confirmed Revenue</p>
                    <p className="text-white text-3xl font-bold">₹{(stats!.revenue ?? 0).toLocaleString('en-IN')}</p>
                    <p className="text-white/70 text-xs mt-1">From confirmed &amp; closed bookings</p>
                  </div>
                  <TrendingUp className="w-12 h-12 text-white/30" />
                </div>
              )}

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
                {[
                  { label: 'Total Vendors',  display: dashboardStatValue(statsState, 'vendors'),       icon: Briefcase,    color: 'bg-blue-500',   tab: 'vendors' as Tab },
                  { label: 'Categories',     display: dashboardStatValue(statsState, 'categories'),    icon: Tag,          color: 'bg-purple-500', tab: 'categories' as Tab },
                  { label: 'Enquiries',      display: dashboardStatValue(statsState, 'enquiries'),     icon: MessageSquare,color: 'bg-amber-500',  tab: 'enquiries' as Tab,     sub: stats?.newEnquiries ? `${stats.newEnquiries} new` : undefined },
                  { label: 'Consultations',  display: dashboardStatValue(statsState, 'consultations'), icon: Phone,        color: 'bg-rose-500',   tab: 'consultations' as Tab, sub: stats?.newConsultations ? `${stats.newConsultations} new` : undefined },
                  { label: 'Bookings',       display: dashboardStatValue(statsState, 'bookings'),      icon: BookOpen,     color: 'bg-teal-500',   tab: 'bookings' as Tab,      sub: stats?.newBookings ? `${stats.newBookings} new` : undefined },
                  { label: 'Outside Vendors', display: dashboardStatValue(statsState, 'outsideVendors'), icon: Users,      color: 'bg-indigo-500', tab: 'outside-vendors' as Tab, sub: stats?.newOutsideVendors ? `${stats.newOutsideVendors} new` : undefined },
                  { label: 'Leads Captured', display: dashboardStatValue(statsState, 'leads'),         icon: Phone,        color: 'bg-green-500',  tab: 'leads' as Tab },
                  // Invoices is intentionally left out of the stats loading/error
                  // treatment — different data source (its own fetchAll() request,
                  // not /api/stats), out of scope for this change. Wrapped in the
                  // same { kind: 'value' } shape purely so this one array/.map()
                  // stays uniformly typed; renders byte-identical to before.
                  { label: 'Invoices',       display: { kind: 'value', value: invoices.length } as DashboardStatDisplay, icon: Receipt, color: 'bg-orange-500', tab: 'invoices' as Tab },
                ].map(({ label, display, icon: Icon, color, tab: targetTab, sub }) => (
                  <button
                    key={label}
                    onClick={() => setTab(targetTab)}
                    className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm text-left hover:shadow-md hover:border-amber-200 transition-all group"
                  >
                    <div className="flex items-center gap-3 mb-3">
                      <div className={`${color} w-10 h-10 rounded-xl flex items-center justify-center group-hover:scale-110 transition-transform`}>
                        <Icon className="w-5 h-5 text-white" />
                      </div>
                      <span className="text-gray-600 text-sm font-medium">{label}</span>
                    </div>
                    {display.kind === 'loading' ? (
                      <div className="h-9 w-16 rounded bg-gray-200 animate-pulse" aria-label={`${label} loading`} />
                    ) : display.kind === 'unavailable' ? (
                      <p className="text-3xl font-bold text-gray-400" aria-label={`${label} unavailable`}>—</p>
                    ) : (
                      <p className="text-3xl font-bold text-gray-900">{display.value}</p>
                    )}
                    {sub && <p className="text-xs text-amber-600 font-medium mt-1">{sub}</p>}
                  </button>
                ))}
              </div>
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <h3 className="font-bold text-gray-900 mb-4">Quick Actions</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button onClick={() => router.push('/admin/vendors/new')} className="flex items-center gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 hover:bg-amber-100 transition-all">
                    <Plus className="w-5 h-5" />
                    <div className="text-left">
                      <p className="font-semibold text-sm">Add New Vendor</p>
                      <p className="text-xs opacity-70">Add a wedding vendor</p>
                    </div>
                    <ChevronRight className="w-4 h-4 ml-auto" />
                  </button>
                  <button onClick={() => { setTab('categories'); openAddCategory(); }} className="flex items-center gap-3 p-4 rounded-xl bg-purple-50 border border-purple-200 text-purple-700 hover:bg-purple-100 transition-all">
                    <Tag className="w-5 h-5" />
                    <div className="text-left">
                      <p className="font-semibold text-sm">Add Category</p>
                      <p className="text-xs opacity-70">Create a new category</p>
                    </div>
                    <ChevronRight className="w-4 h-4 ml-auto" />
                  </button>
                  {role === 'super_admin' && (
                    <button onClick={handleSeed} disabled={seeding} className="flex items-center gap-3 p-4 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 transition-all">
                      <Database className="w-5 h-5" />
                      <div className="text-left">
                        <p className="font-semibold text-sm">Seed Database</p>
                        <p className="text-xs opacity-70">Load sample data</p>
                      </div>
                      <ChevronRight className="w-4 h-4 ml-auto" />
                    </button>
                  )}
                </div>
                {seedMsg && <p className="mt-3 text-xs font-medium text-emerald-600">{seedMsg}</p>}
              </div>
            </div>
          )}

          {/* VENDORS */}
          {tab === 'vendors' && (
            <div>
              <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between mb-5">
                <div className="flex items-center gap-3">
                  <p className="text-gray-500 text-sm">{regularVendors.length} vendors total</p>
                </div>
                <div className="flex items-center gap-3 w-full sm:w-auto">
                  <div className="relative flex-1 sm:w-64">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                    <input
                      value={vendorSearch}
                      onChange={(e) => setVendorSearch(e.target.value)}
                      placeholder="Search vendors..."
                      className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                    />
                  </div>
                  <button onClick={() => router.push('/admin/vendors/new')} className="flex items-center gap-2 bg-gradient-to-r from-amber-500 to-rose-500 text-white px-4 py-2 rounded-xl text-sm font-semibold hover:opacity-90 transition-all whitespace-nowrap">
                    <Plus className="w-4 h-4" /> Add Vendor
                  </button>
                </div>
              </div>

              {showAddVendor && (
                <div ref={vendorFormRef} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 mb-5 animate-fade-in">
                  <h3 className="font-bold text-gray-900 mb-4 text-lg">{editingVendor ? 'Edit Vendor' : 'Add New Vendor'}</h3>
                  <form onSubmit={handleVendorSubmit} className="space-y-6">
                    {/* Basic info */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Business Name *</label>
                        <input required value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="e.g. Sharma Photography Studio" />
                      </div>

                      {/* Owner details — admin only */}
                      <div className="sm:col-span-2">
                        <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 space-y-3">
                          <p className="text-xs font-bold text-blue-600 uppercase tracking-widest flex items-center gap-1.5">
                            🔒 Owner Details <span className="font-normal normal-case text-blue-400">(admin only — not shown publicly)</span>
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-gray-500 mb-1">Owner Name *</label>
                              <input required value={vendorForm.ownerName} onChange={(e) => setVendorForm({ ...vendorForm, ownerName: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white" placeholder="Ramesh Sharma" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-500 mb-1">Contact Number *</label>
                              <input required type="tel" value={vendorForm.ownerPhone} onChange={(e) => setVendorForm({ ...vendorForm, ownerPhone: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white" placeholder="+91 98765 43210" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-500 mb-1">Email <span className="text-gray-400 font-normal">(optional)</span></label>
                              <input type="email" value={vendorForm.ownerEmail} onChange={(e) => setVendorForm({ ...vendorForm, ownerEmail: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white" placeholder="ramesh@example.com" />
                            </div>
                          </div>
                          {/* A vendor that has a login signs in with its mobile number + this code (lib/auth/vendorCode.ts). */}
                          {editingVendor && <VendorLoginCode key={editingVendor.id} vendorId={editingVendor.id} mobile={vendorForm.ownerPhone || 'the number on its login'} />}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Category</label>
                        <select value={vendorForm.category} onChange={(e) => setVendorForm({ ...vendorForm, category: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm">
                          {regularCategories.length > 0
                            ? regularCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)
                            : ['venue', 'makeup', 'mehndi', 'decorator', 'band', 'dj', 'catering', 'photo-video'].map((c) => <option key={c} value={c}>{c}</option>)
                          }
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">City</label>
                        <select value={vendorForm.city} onChange={(e) => setVendorForm({ ...vendorForm, city: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm">
                          {['Patna', 'Delhi', 'Mumbai', 'Jaipur', 'Bangalore', 'Chennai', 'Hyderabad', 'Kolkata', 'Udaipur', 'Goa'].map((c) => <option key={c}>{c}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Rating</label>
                        <input type="number" step="0.1" min="1" max="5" value={vendorForm.rating} onChange={(e) => setVendorForm({ ...vendorForm, rating: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Min Price (₹) <span className="text-rose-500">*</span></label>
                        <input required type="number" value={vendorForm.priceMin} onChange={(e) => setVendorForm({ ...vendorForm, priceMin: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="50000" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Max Price (₹) <span className="text-rose-500">*</span></label>
                        <input required type="number" value={vendorForm.priceMax} onChange={(e) => setVendorForm({ ...vendorForm, priceMax: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="200000" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Review Count</label>
                        <input type="number" value={vendorForm.reviewCount} onChange={(e) => setVendorForm({ ...vendorForm, reviewCount: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="100" />
                      </div>
                      <div className="sm:col-span-2">
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-xs font-semibold text-gray-500">Image Gallery <span className="text-rose-500">*</span> <span className="text-gray-400 font-normal">(first image = cover)</span></label>
                          <button type="button" onClick={() => setVendorImages((imgs) => [...imgs, ''])} className="flex items-center gap-1 text-xs text-amber-600 border border-amber-300 px-2 py-1 rounded-lg hover:bg-amber-50 transition-all">
                            <Plus className="w-3 h-3" /> Add Slot
                          </button>
                        </div>
                        <div className="space-y-2">
                          {vendorImages.map((url, i) => (
                            <div key={i} className="flex gap-2 items-start">
                              <div className="flex-1">
                                <ImageUploadField
                                  value={url}
                                  onChange={(u) => setVendorImages((imgs) => imgs.map((v, idx) => idx === i ? u : v))}
                                  required={i === 0}
                                  placeholder={i === 0 ? 'Upload cover image (required)' : `Upload gallery image ${i + 1} (optional)`}
                                />
                              </div>
                              {vendorImages.length > 1 && (
                                <button type="button" onClick={() => setVendorImages((imgs) => imgs.filter((_, idx) => idx !== i))} className="text-rose-400 hover:text-rose-600 transition-colors flex-shrink-0 mt-3">
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Description <span className="text-rose-500">*</span></label>
                        <textarea required rows={3} value={vendorForm.description} onChange={(e) => setVendorForm({ ...vendorForm, description: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm resize-none" placeholder="Vendor description..." />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Features (comma-separated)</label>
                        <input value={vendorForm.features} onChange={(e) => setVendorForm({ ...vendorForm, features: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="AC Hall, Parking, Catering" />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Google Maps Embed URL <span className="text-gray-400 font-normal">(optional — Google Maps → Share → Embed a map → copy iframe src)</span></label>
                        <input value={vendorForm.mapEmbedUrl} onChange={(e) => setVendorForm({ ...vendorForm, mapEmbedUrl: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="https://www.google.com/maps/embed?pb=..." />
                      </div>
                      <div className="flex items-center gap-2">
                        <input type="checkbox" id="featured" checked={vendorForm.isFeatured} onChange={(e) => setVendorForm({ ...vendorForm, isFeatured: e.target.checked })} className="w-4 h-4" />
                        <label htmlFor="featured" className="text-sm text-gray-700">Mark as Featured</label>
                      </div>
                    </div>

                    {/* Packages */}
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="font-bold text-gray-800 text-sm">Packages</h4>
                        <button type="button" onClick={addPackageRow} className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 border border-amber-300 px-3 py-1.5 rounded-lg hover:bg-amber-50 transition-all">
                          <Plus className="w-3.5 h-3.5" /> Add Package
                        </button>
                      </div>
                      <div className="space-y-3">
                        {packages.map((pkg, i) => (
                          <div key={i} className="bg-gray-50 border border-gray-200 rounded-xl p-4">
                            <div className="flex items-center justify-between mb-3">
                              <span className="text-xs font-bold text-gray-600 uppercase tracking-wide">Package {i + 1}</span>
                              {packages.length > 1 && (
                                <button type="button" onClick={() => removePackageRow(i)} className="text-rose-400 hover:text-rose-600 transition-colors">
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Package Name *</label>
                                <input value={pkg.name} onChange={(e) => updatePackage(i, 'name', e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="e.g. Basic, Premium, Deluxe" />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Price (₹) *</label>
                                <input type="number" value={pkg.price} onChange={(e) => updatePackage(i, 'price', e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="75000" />
                              </div>
                              <div className="sm:col-span-2">
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Description</label>
                                <input value={pkg.description} onChange={(e) => updatePackage(i, 'description', e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="What's included..." />
                              </div>
                              <div className="sm:col-span-2">
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Features (comma-separated)</label>
                                <input value={pkg.features} onChange={(e) => updatePackage(i, 'features', e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="5 Hours, 2 Photographers, Drone" />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Package Image <span className="text-gray-400 font-normal">(optional)</span></label>
                                <ImageUploadField
                                  value={pkg.image}
                                  onChange={(u) => updatePackage(i, 'image', u)}
                                  placeholder="Upload package image (optional)"
                                />
                              </div>
                              <div className="flex items-center gap-4">
                                <div className="flex items-center gap-2">
                                  <input type="checkbox" id={`popular-${i}`} checked={pkg.isPopular} onChange={(e) => updatePackage(i, 'isPopular', e.target.checked)} className="w-4 h-4" />
                                  <label htmlFor={`popular-${i}`} className="text-xs text-gray-600 font-medium">Mark as Popular</label>
                                </div>
                                <div className="flex items-center gap-2">
                                  <input type="checkbox" id={`perplate-${i}`} checked={pkg.isPerPlate} onChange={(e) => updatePackage(i, 'isPerPlate', e.target.checked)} className="w-4 h-4 accent-amber-500" />
                                  <label htmlFor={`perplate-${i}`} className="text-xs text-amber-700 font-semibold">Per-Plate Pricing 🍽️</label>
                                </div>
                              </div>
                              {pkg.isPerPlate && (
                                <p className="sm:col-span-2 text-[11px] text-amber-600 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                                  Price = per-plate rate. Rental &amp; Decoration cost is taken from the vendor&apos;s <strong>Max Price</strong> field. Cart will calculate: Rental + (Rate × Guests) + 18% GST.
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex gap-3 items-center">
                      <button
                        type="submit"
                        disabled={!isVendorFormValid}
                        className="bg-gradient-to-r from-amber-500 to-rose-500 text-white px-6 py-2.5 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:opacity-40 transition-opacity"
                      >
                        {editingVendor ? 'Update' : 'Add'} Vendor
                      </button>
                      <button type="button" onClick={() => { setShowAddVendor(false); setEditingVendor(null); }} className="bg-gray-100 text-gray-700 px-6 py-2.5 rounded-xl text-sm font-semibold hover:bg-gray-200">
                        Cancel
                      </button>
                      {!isVendorFormValid && (
                        <p className="text-xs text-rose-500">Fill all required <span className="text-rose-500 font-bold">*</span> fields to continue</p>
                      )}
                    </div>
                  </form>
                </div>
              )}

              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-gray-50 border-b border-gray-100">
                      <tr>
                        {['Business', 'Owner / Contact', 'Category', 'City', 'Price Range', 'Rating', 'Pkgs', 'Actions'].map((h) => (
                          <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {regularVendors
                        .filter((v) => {
                          const q = vendorSearch.toLowerCase();
                          return !q || v.name?.toLowerCase().includes(q) || v.category?.toLowerCase().includes(q) || v.city?.toLowerCase().includes(q) || v.ownerName?.toLowerCase().includes(q);
                        })
                        .map((v) => (
                        <tr key={v.id ?? v._id} className="hover:bg-gray-50 transition-colors">
                          <td className="px-4 py-3">
                            <p className="text-sm font-semibold text-gray-900">{v.name}</p>
                            {v.isFeatured && <span className="text-[10px] text-emerald-600 font-bold">★ Featured</span>}
                          </td>
                          <td className="px-4 py-3">
                            {v.ownerName ? (
                              <div className="space-y-0.5">
                                <p className="text-xs font-semibold text-gray-800">{v.ownerName}</p>
                                {v.ownerPhone && (
                                  <a href={`tel:${v.ownerPhone}`} className="text-xs text-blue-600 hover:underline block">{v.ownerPhone}</a>
                                )}
                                {v.ownerEmail && (
                                  <a href={`mailto:${v.ownerEmail}`} className="text-xs text-gray-400 hover:underline block truncate max-w-[140px]">{v.ownerEmail}</a>
                                )}
                              </div>
                            ) : <span className="text-xs text-gray-300">—</span>}
                          </td>
                          <td className="px-4 py-3"><span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full capitalize">{v.category}</span></td>
                          <td className="px-4 py-3 text-sm text-gray-600">{v.city}</td>
                          <td className="px-4 py-3 text-sm text-gray-600">₹{(v.priceMin || 0).toLocaleString('en-IN')} – ₹{(v.priceMax || 0).toLocaleString('en-IN')}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1 text-sm">
                              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> {v.rating}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-semibold">
                              {(v.packages || []).length}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <Link href={`/admin/vendors/${v.id}`} className="p-1.5 text-emerald-500 hover:bg-emerald-50 rounded-lg transition-colors" title="View">
                                <Eye className="w-4 h-4" />
                              </Link>
                              <button onClick={() => openEditVendor(v)} className="p-1.5 text-blue-500 hover:bg-blue-50 rounded-lg transition-colors" title="Edit">
                                <Edit className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => copyPortfolioLink(v.id)}
                                className={`p-1.5 rounded-lg transition-colors flex items-center gap-1 text-xs font-semibold ${copiedId === v.id ? 'text-emerald-600 bg-emerald-50' : 'text-violet-500 hover:bg-violet-50'}`}
                                title="Copy Portfolio Link"
                              >
                                {copiedId === v.id ? <CheckCircle className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
                              </button>
                              <button onClick={() => handleDeleteVendor(v.id)} className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors" title="Delete">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {regularVendors.length === 0 && (
                    <div className="text-center py-12 text-gray-400">
                      <Briefcase className="w-12 h-12 mx-auto mb-3 opacity-30" />
                      <p className="text-sm">No vendors yet. Seed the database or add vendors manually.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* CATEGORIES */}
          {tab === 'categories' && (
            <div>
              <div className="flex justify-between items-center mb-5">
                <p className="text-gray-500 text-sm">{regularCategories.length} categories total</p>
                <button onClick={openAddCategory} className="flex items-center gap-2 bg-gradient-to-r from-amber-500 to-rose-500 text-white px-4 py-2 rounded-xl text-sm font-semibold hover:opacity-90 transition-all">
                  <Plus className="w-4 h-4" /> Add Category
                </button>
              </div>

              {showAddCategory && (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 mb-5 animate-fade-in">
                  <h3 className="font-bold text-gray-900 mb-4 text-lg">{editingCategory ? 'Edit Category' : 'Add New Category'}</h3>
                  <form onSubmit={handleCategorySubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">Category ID * <span className="text-gray-400 font-normal">(slug, e.g. &ldquo;venue&rdquo;)</span></label>
                      <input required value={categoryForm.id} onChange={(e) => setCategoryForm({ ...categoryForm, id: e.target.value.toLowerCase().replace(/\s+/g, '-') })} disabled={!!editingCategory} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm disabled:bg-gray-50 disabled:text-gray-400 font-mono" placeholder="photo-video" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">Display Name *</label>
                      <input required value={categoryForm.name} onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="Photography & Videography" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">Icon (emoji) *</label>
                      <input required value={categoryForm.icon} onChange={(e) => setCategoryForm({ ...categoryForm, icon: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="📸" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">Cover Image <span className="text-rose-500">*</span></label>
                      <ImageUploadField
                        value={categoryForm.image}
                        onChange={(u) => setCategoryForm({ ...categoryForm, image: u })}
                        required
                        placeholder="Upload cover image (required)"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-gray-500 mb-1">Description *</label>
                      <textarea required rows={2} value={categoryForm.description} onChange={(e) => setCategoryForm({ ...categoryForm, description: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm resize-none" placeholder="Short description of this category..." />
                    </div>
                    <div className="sm:col-span-2 flex gap-3">
                      <button type="submit" className="bg-gradient-to-r from-amber-500 to-rose-500 text-white px-6 py-2.5 rounded-xl text-sm font-semibold hover:opacity-90">
                        {editingCategory ? 'Update' : 'Add'} Category
                      </button>
                      <button type="button" onClick={() => { setShowAddCategory(false); setEditingCategory(null); }} className="bg-gray-100 text-gray-700 px-6 py-2.5 rounded-xl text-sm font-semibold hover:bg-gray-200">
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              )}

              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-gray-50 border-b border-gray-100">
                      <tr>
                        {['Name', 'ID', 'Description', 'Vendors', 'Image', 'Actions'].map((h) => (
                          <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {regularCategories.map((c) => (
                        <tr key={c.id ?? c._id} className="hover:bg-gray-50 transition-colors">
                          <td className="px-4 py-3 text-sm font-semibold text-gray-900">{c.name}</td>
                          <td className="px-4 py-3"><span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full font-mono">{c.id}</span></td>
                          <td className="px-4 py-3 text-sm text-gray-500 max-w-xs line-clamp-1">{c.description}</td>
                          <td className="px-4 py-3 text-sm font-bold text-amber-600">{c.vendorCount}</td>
                          <td className="px-4 py-3">
                            {c.image ? (
                              <div className="relative w-12 h-8 rounded-lg overflow-hidden border border-gray-200">
                                <Image src={c.image} alt={c.name} fill className="object-cover" unoptimized />
                              </div>
                            ) : <span className="text-xs text-gray-300">—</span>}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <Link href={`/admin/categories/${c.id}`} className="p-1.5 text-emerald-500 hover:bg-emerald-50 rounded-lg transition-colors" title="View">
                                <Eye className="w-4 h-4" />
                              </Link>
                              <button onClick={() => openEditCategory(c)} className="p-1.5 text-blue-500 hover:bg-blue-50 rounded-lg transition-colors" title="Edit">
                                <Edit className="w-4 h-4" />
                              </button>
                              <button onClick={() => handleDeleteCategory(c.id)} className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors" title="Delete">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {regularCategories.length === 0 && (
                    <div className="text-center py-12 text-gray-400">
                      <Tag className="w-12 h-12 mx-auto mb-3 opacity-30" />
                      <p className="text-sm">No categories yet. Seed the database or add categories manually.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* SPECIAL SERVICES — categories only */}
          {tab === 'special-services' && (
            <div>
              {/* ── Special Service Categories ── */}
              <div>
                <div className="flex justify-between items-center mb-4">
                  <div>
                    <h2 className="text-lg font-bold text-gray-900">Special Service Categories</h2>
                    <p className="text-gray-400 text-xs mt-0.5">{specialCategories.length} special categories</p>
                  </div>
                  <button onClick={openAddSpecialCategory} className="flex items-center gap-2 bg-gradient-to-r from-amber-500 to-rose-500 text-white px-4 py-2 rounded-xl text-sm font-semibold hover:opacity-90 transition-all">
                    <Plus className="w-4 h-4" /> Add Special Category
                  </button>
                </div>

                {showAddSpecialCategory && (
                  <div className="bg-white rounded-2xl border border-amber-200 shadow-sm p-6 mb-5 animate-fade-in">
                    <h3 className="font-bold text-gray-900 mb-4 text-lg flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-amber-500" />
                      {editingSpecialCategory ? 'Edit Special Service' : 'Add Special Service'}
                    </h3>
                    <form onSubmit={handleSpecialCategorySubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Category ID * <span className="text-gray-400 font-normal">(slug, e.g. &ldquo;trousseau&rdquo;)</span></label>
                        <input required value={specialCategoryForm.id} onChange={(e) => setSpecialCategoryForm({ ...specialCategoryForm, id: e.target.value.toLowerCase().replace(/\s+/g, '-') })} disabled={!!editingSpecialCategory} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm disabled:bg-gray-50 disabled:text-gray-400 font-mono" placeholder="bridal-lehenga" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Display Name *</label>
                        <input required value={specialCategoryForm.name} onChange={(e) => setSpecialCategoryForm({ ...specialCategoryForm, name: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="Bridal Lehenga" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Icon (emoji) *</label>
                        <input required value={specialCategoryForm.icon} onChange={(e) => setSpecialCategoryForm({ ...specialCategoryForm, icon: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="👗" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Cover Image <span className="text-rose-500">*</span></label>
                        <ImageUploadField value={specialCategoryForm.image} onChange={(u) => setSpecialCategoryForm({ ...specialCategoryForm, image: u })} required placeholder="Upload cover image (required)" />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Description *</label>
                        <textarea required rows={2} value={specialCategoryForm.description} onChange={(e) => setSpecialCategoryForm({ ...specialCategoryForm, description: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm resize-none" placeholder="What this special service offers..." />
                      </div>
                      <div className="sm:col-span-2 flex gap-3">
                        <button type="submit" className="bg-gradient-to-r from-amber-500 to-rose-500 text-white px-6 py-2.5 rounded-xl text-sm font-semibold hover:opacity-90">
                          {editingSpecialCategory ? 'Update' : 'Add'} Special Service
                        </button>
                        <button type="button" onClick={() => { setShowAddSpecialCategory(false); setEditingSpecialCategory(null); }} className="bg-gray-100 text-gray-700 px-6 py-2.5 rounded-xl text-sm font-semibold hover:bg-gray-200">
                          Cancel
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead className="bg-gray-50 border-b border-gray-100">
                        <tr>
                          {['Name', 'ID', 'Description', 'Vendors', 'Image', 'Actions'].map((h) => (
                            <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {specialCategories.map((c) => (
                          <tr key={c.id ?? c._id} className="hover:bg-gray-50 transition-colors">
                            <td className="px-4 py-3 text-sm font-semibold text-gray-900">{c.name}</td>
                            <td className="px-4 py-3"><span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-mono">{c.id}</span></td>
                            <td className="px-4 py-3 text-sm text-gray-500 max-w-xs line-clamp-1">{c.description}</td>
                            <td className="px-4 py-3 text-sm font-bold text-amber-600">{specialVendors.filter((v) => v.category === c.id).length}</td>
                            <td className="px-4 py-3">
                              {c.image ? (
                                <div className="relative w-12 h-8 rounded-lg overflow-hidden border border-gray-200">
                                  <Image src={c.image} alt={c.name} fill className="object-cover" unoptimized />
                                </div>
                              ) : <span className="text-xs text-gray-300">—</span>}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <Link href={`/admin/categories/${c.id}`} className="p-1.5 text-emerald-500 hover:bg-emerald-50 rounded-lg transition-colors" title="View">
                                  <Eye className="w-4 h-4" />
                                </Link>
                                <button onClick={() => openEditSpecialCategory(c)} className="p-1.5 text-blue-500 hover:bg-blue-50 rounded-lg transition-colors" title="Edit">
                                  <Edit className="w-4 h-4" />
                                </button>
                                <button onClick={() => handleDeleteSpecialCategory(c.id)} className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors" title="Delete">
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {specialCategories.length === 0 && (
                      <div className="text-center py-12 text-gray-400">
                        <Sparkles className="w-12 h-12 mx-auto mb-3 opacity-30" />
                        <p className="text-sm">No special services yet. Add your first special service category above.</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* ── hint ── */}
              <div className="mt-6 bg-violet-50 border border-violet-100 rounded-2xl px-5 py-4 flex items-center gap-3">
                <Sparkles className="w-5 h-5 text-violet-400 flex-shrink-0" />
                <p className="text-sm text-violet-700">To add or manage vendors for these special services, go to the <button onClick={() => setTab('special-vendors')} className="font-bold underline hover:text-violet-900">Special Vendors</button> tab.</p>
              </div>
            </div>
          )}

          {/* SPECIAL VENDORS — vendors in special services */}
          {tab === 'special-vendors' && (
            <div>
              <div className="flex justify-between items-center mb-4">
                <div>
                  <h2 className="text-lg font-bold text-gray-900">Special Service Vendors</h2>
                  <p className="text-gray-400 text-xs mt-0.5">{specialVendors.length} vendors across {specialCategories.length} special services</p>
                </div>
                <button onClick={() => router.push('/admin/vendors/new')} disabled={specialCategories.length === 0} className="flex items-center gap-2 bg-gradient-to-r from-amber-500 to-rose-500 text-white px-4 py-2 rounded-xl text-sm font-semibold hover:opacity-90 transition-all disabled:opacity-40 disabled:cursor-not-allowed">
                  <Plus className="w-4 h-4" /> Add Vendor
                </button>
              </div>
              {specialCategories.length === 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-4 mb-5 flex items-center gap-3">
                  <Sparkles className="w-5 h-5 text-amber-400 flex-shrink-0" />
                  <p className="text-sm text-amber-700">Add at least one special service category first from the <button onClick={() => setTab('special-services')} className="font-bold underline hover:text-amber-900">Special Services</button> tab.</p>
                </div>
              )}
              <div>

                {showAddSpecialVendor && (
                  <div className="bg-white rounded-2xl border border-amber-200 shadow-sm p-6 mb-5 animate-fade-in">
                    <h3 className="font-bold text-gray-900 mb-4 text-lg">{editingSpecialVendor ? 'Edit Vendor' : 'Add Special Service Vendor'}</h3>
                    <form onSubmit={handleSpecialVendorSubmit} className="space-y-6">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Business Name *</label>
                          <input required value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="e.g. Rani Bridal Studio" />
                        </div>
                        <div className="sm:col-span-2">
                          <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 space-y-3">
                            <p className="text-xs font-bold text-blue-600 uppercase tracking-widest">🔒 Owner Details <span className="font-normal normal-case text-blue-400">(admin only)</span></p>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div>
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Owner Name</label>
                                <input value={vendorForm.ownerName} onChange={(e) => setVendorForm({ ...vendorForm, ownerName: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white" placeholder="Sunita Devi" />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Contact Number</label>
                                <input type="tel" value={vendorForm.ownerPhone} onChange={(e) => setVendorForm({ ...vendorForm, ownerPhone: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white" placeholder="+91 98765 43210" />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-gray-500 mb-1">Email</label>
                                <input type="email" value={vendorForm.ownerEmail} onChange={(e) => setVendorForm({ ...vendorForm, ownerEmail: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white" placeholder="sunita@example.com" />
                              </div>
                            </div>
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Special Service Category *</label>
                          <select required value={vendorForm.category} onChange={(e) => setVendorForm({ ...vendorForm, category: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm">
                            {specialCategories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">City</label>
                          <select value={vendorForm.city} onChange={(e) => setVendorForm({ ...vendorForm, city: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm">
                            {['Patna', 'Delhi', 'Mumbai', 'Jaipur', 'Bangalore', 'Chennai', 'Hyderabad', 'Kolkata', 'Udaipur', 'Goa'].map((c) => <option key={c}>{c}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Min Price (₹) *</label>
                          <input required type="number" value={vendorForm.priceMin} onChange={(e) => setVendorForm({ ...vendorForm, priceMin: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="5000" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Max Price (₹) *</label>
                          <input required type="number" value={vendorForm.priceMax} onChange={(e) => setVendorForm({ ...vendorForm, priceMax: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="50000" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Rating</label>
                          <input type="number" step="0.1" min="1" max="5" value={vendorForm.rating} onChange={(e) => setVendorForm({ ...vendorForm, rating: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Review Count</label>
                          <input type="number" value={vendorForm.reviewCount} onChange={(e) => setVendorForm({ ...vendorForm, reviewCount: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="20" />
                        </div>
                        <div className="sm:col-span-2">
                          <div className="flex items-center justify-between mb-1">
                            <label className="block text-xs font-semibold text-gray-500">Image Gallery <span className="text-rose-500">*</span> <span className="text-gray-400 font-normal">(first = cover)</span></label>
                            <button type="button" onClick={() => setVendorImages((imgs) => [...imgs, ''])} className="flex items-center gap-1 text-xs text-amber-600 border border-amber-300 px-2 py-1 rounded-lg hover:bg-amber-50">
                              <Plus className="w-3 h-3" /> Add Slot
                            </button>
                          </div>
                          <div className="space-y-2">
                            {vendorImages.map((url, i) => (
                              <div key={i} className="flex gap-2 items-start">
                                <div className="flex-1">
                                  <ImageUploadField value={url} onChange={(u) => setVendorImages((imgs) => imgs.map((v, idx) => idx === i ? u : v))} required={i === 0} placeholder={i === 0 ? 'Upload cover image (required)' : `Gallery image ${i + 1} (optional)`} />
                                </div>
                                {vendorImages.length > 1 && (
                                  <button type="button" onClick={() => setVendorImages((imgs) => imgs.filter((_, idx) => idx !== i))} className="text-rose-400 hover:text-rose-600 mt-3 flex-shrink-0"><Trash2 className="w-4 h-4" /></button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Description *</label>
                          <textarea required rows={3} value={vendorForm.description} onChange={(e) => setVendorForm({ ...vendorForm, description: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm resize-none" placeholder="Vendor description..." />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Features <span className="text-gray-400 font-normal">(comma-separated)</span></label>
                          <input value={vendorForm.features} onChange={(e) => setVendorForm({ ...vendorForm, features: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="Home delivery, Trial session, Pan India" />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Google Maps Embed URL <span className="text-gray-400 font-normal">(optional — Google Maps → Share → Embed a map → copy iframe src)</span></label>
                          <input value={vendorForm.mapEmbedUrl} onChange={(e) => setVendorForm({ ...vendorForm, mapEmbedUrl: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="https://www.google.com/maps/embed?pb=..." />
                        </div>
                        <div className="flex items-center gap-2">
                          <input type="checkbox" id="special-vendor-featured" checked={vendorForm.isFeatured} onChange={(e) => setVendorForm({ ...vendorForm, isFeatured: e.target.checked })} className="w-4 h-4" />
                          <label htmlFor="special-vendor-featured" className="text-sm text-gray-700">Mark as Featured</label>
                        </div>
                      </div>
                      {/* Packages */}
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="font-bold text-gray-800 text-sm flex items-center gap-1.5"><Tag className="w-4 h-4 text-amber-500" /> Packages</h4>
                          <button type="button" onClick={addPackageRow} className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 border border-amber-300 px-3 py-1.5 rounded-lg hover:bg-amber-50">
                            <Plus className="w-3.5 h-3.5" /> Add Package
                          </button>
                        </div>
                        <div className="space-y-3">
                          {packages.map((pkg, i) => (
                            <div key={i} className="bg-gray-50 border border-gray-200 rounded-xl p-4">
                              <div className="flex items-center justify-between mb-3">
                                <span className="text-xs font-bold text-gray-600 uppercase tracking-wide">Package {i + 1}</span>
                                {packages.length > 1 && <button type="button" onClick={() => removePackageRow(i)} className="text-rose-400 hover:text-rose-600"><Trash2 className="w-4 h-4" /></button>}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-xs font-semibold text-gray-500 mb-1">Name *</label>
                                  <input value={pkg.name} onChange={(e) => updatePackage(i, 'name', e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="Basic, Standard, Premium" />
                                </div>
                                <div>
                                  <label className="block text-xs font-semibold text-gray-500 mb-1">Price (₹) *</label>
                                  <input type="number" value={pkg.price} onChange={(e) => updatePackage(i, 'price', e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="10000" />
                                </div>
                                <div className="sm:col-span-2">
                                  <label className="block text-xs font-semibold text-gray-500 mb-1">Description</label>
                                  <input value={pkg.description} onChange={(e) => updatePackage(i, 'description', e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="What's included..." />
                                </div>
                                <div className="sm:col-span-2">
                                  <label className="block text-xs font-semibold text-gray-500 mb-1">Features (comma-separated)</label>
                                  <input value={pkg.features} onChange={(e) => updatePackage(i, 'features', e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="Home delivery, Customisation" />
                                </div>
                                <div>
                                  <label className="block text-xs font-semibold text-gray-500 mb-1">Package Image <span className="text-gray-400 font-normal">(optional)</span></label>
                                  <ImageUploadField value={pkg.image} onChange={(u) => updatePackage(i, 'image', u)} placeholder="Upload package image (optional)" />
                                </div>
                                <div className="flex items-center gap-4">
                                  <div className="flex items-center gap-2">
                                    <input type="checkbox" id={`spl-popular-${i}`} checked={pkg.isPopular} onChange={(e) => updatePackage(i, 'isPopular', e.target.checked)} className="w-4 h-4" />
                                    <label htmlFor={`spl-popular-${i}`} className="text-xs text-gray-600 font-medium">Mark as Popular</label>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <input type="checkbox" id={`spl-perplate-${i}`} checked={pkg.isPerPlate} onChange={(e) => updatePackage(i, 'isPerPlate', e.target.checked)} className="w-4 h-4 accent-amber-500" />
                                    <label htmlFor={`spl-perplate-${i}`} className="text-xs text-amber-700 font-semibold">Per-Plate Pricing 🍽️</label>
                                  </div>
                                </div>
                                {pkg.isPerPlate && (
                                  <p className="sm:col-span-2 text-[11px] text-amber-600 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                                    Price = per-plate rate. Rental &amp; Decoration cost is taken from the vendor&apos;s <strong>Max Price</strong> field. Cart will calculate: Rental + (Rate × Guests) + 18% GST.
                                  </p>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="flex gap-3 items-center">
                        <button type="submit" disabled={!isVendorFormValid} className="bg-gradient-to-r from-amber-500 to-rose-500 text-white px-6 py-2.5 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity">
                          {editingSpecialVendor ? 'Update' : 'Add'} Vendor
                        </button>
                        <button type="button" onClick={() => { setShowAddSpecialVendor(false); setEditingSpecialVendor(null); }} className="bg-gray-100 text-gray-700 px-6 py-2.5 rounded-xl text-sm font-semibold hover:bg-gray-200">
                          Cancel
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead className="bg-gray-50 border-b border-gray-100">
                        <tr>
                          {['Business', 'Service', 'City', 'Price Range', 'Rating', 'Pkgs', 'Actions'].map((h) => (
                            <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {specialVendors.map((v) => (
                          <tr key={v.id ?? v._id} className="hover:bg-gray-50 transition-colors">
                            <td className="px-4 py-3">
                              <p className="text-sm font-semibold text-gray-900">{v.name}</p>
                              {v.isFeatured && <span className="text-[10px] text-emerald-600 font-bold">★ Featured</span>}
                            </td>
                            <td className="px-4 py-3">
                              <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full capitalize">
                                {specialCategories.find((sc) => sc.id === v.category)?.icon} {specialCategories.find((sc) => sc.id === v.category)?.name || v.category}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-sm text-gray-600">{v.city}</td>
                            <td className="px-4 py-3 text-sm text-gray-600">₹{(v.priceMin || 0).toLocaleString('en-IN')} – ₹{(v.priceMax || 0).toLocaleString('en-IN')}</td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1 text-sm">
                                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> {v.rating}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-semibold">{(v.packages || []).length}</span>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <Link href={`/admin/vendors/${v.id}`} className="p-1.5 text-emerald-500 hover:bg-emerald-50 rounded-lg transition-colors" title="View">
                                  <Eye className="w-4 h-4" />
                                </Link>
                                <button onClick={() => openEditSpecialVendor(v)} className="p-1.5 text-blue-500 hover:bg-blue-50 rounded-lg transition-colors" title="Edit">
                                  <Edit className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => copyPortfolioLink(v.id)}
                                  className={`p-1.5 rounded-lg transition-colors ${copiedId === v.id ? 'text-emerald-600 bg-emerald-50' : 'text-violet-500 hover:bg-violet-50'}`}
                                  title="Copy Portfolio Link"
                                >
                                  {copiedId === v.id ? <CheckCircle className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
                                </button>
                                <button onClick={() => handleDeleteVendor(v.id)} className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors" title="Delete">
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {specialVendors.length === 0 && (
                      <div className="text-center py-12 text-gray-400">
                        <Briefcase className="w-12 h-12 mx-auto mb-3 opacity-30" />
                        <p className="text-sm">{specialCategories.length === 0 ? 'Add a special service category first, then add vendors.' : 'No vendors yet. Click "Add Vendor" to get started.'}</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ENQUIRIES */}
          {tab === 'enquiries' && (
            <div className="space-y-4">
              {/* Filter bar */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Filter:</span>
                {(['all', 'new', 'contacted', 'closed'] as const).map((f) => {
                  const count = f === 'all' ? enquiries.length : enquiries.filter((e) => e.status === f).length;
                  return (
                    <button key={f} onClick={() => setEnquiryFilter(f)}
                      className={`text-xs px-3 py-1.5 rounded-full font-medium border transition-all capitalize ${
                        enquiryFilter === f ? 'bg-amber-500 text-white border-amber-500' : 'border-gray-200 text-gray-600 hover:border-amber-300 bg-white'
                      }`}
                    >{f} ({count})</button>
                  );
                })}
              </div>

              {/* "Start Enquiry" form — opened from a Consultation card via openEnquiryCreateForm() */}
              {showEnquiryCreateForm && (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 animate-fade-in">
                  <h3 className="font-bold text-gray-900 mb-1 text-lg flex items-center gap-2">
                    <Send className="w-5 h-5 text-indigo-500" /> Start Enquiry
                  </h3>
                  <p className="text-xs text-gray-500 mb-5">
                    Prefilled from the Consultation — pick a vendor and fill in anything it didn&apos;t have.
                  </p>
                  <form onSubmit={handleEnquiryCreateSubmit} className="space-y-5">
                    {enquiryCreateError && (
                      <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3">
                        <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {enquiryCreateError}
                      </div>
                    )}

                    <div>
                      <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3">Vendor *</p>
                      {enquiryCreateVendor ? (
                        <div className="flex items-center justify-between bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-2.5">
                          <span className="text-sm font-semibold text-gray-800">{enquiryCreateVendor.name}</span>
                          <button type="button" onClick={() => setEnquiryCreateVendor(null)} className="text-xs font-semibold text-indigo-600 hover:text-indigo-800">Change</button>
                        </div>
                      ) : (
                        <>
                          <div className="relative mb-2">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                            <input
                              value={enquiryCreateVendorSearch}
                              onChange={(ev) => setEnquiryCreateVendorSearch(ev.target.value)}
                              placeholder="Search vendors by name or city..."
                              className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                            />
                          </div>
                          <div className="max-h-56 overflow-y-auto border border-gray-200 rounded-xl divide-y divide-gray-100">
                            {vendors
                              .filter((v) => {
                                const q = enquiryCreateVendorSearch.trim().toLowerCase();
                                if (!q) return true;
                                return v.name?.toLowerCase().includes(q) || v.city?.toLowerCase().includes(q);
                              })
                              .slice(0, 20)
                              .map((v) => (
                                <button
                                  key={v.id}
                                  type="button"
                                  onClick={() => setEnquiryCreateVendor({ slug: v.slug, name: v.name, category: categories.find((c) => c.id === v.categoryId)?.name ?? '' })}
                                  className="w-full text-left px-4 py-2.5 text-sm hover:bg-indigo-50 transition-colors flex items-center justify-between gap-2"
                                >
                                  <span className="font-medium text-gray-800">{v.name}</span>
                                  <span className="text-xs text-gray-400">
                                    {categories.find((c) => c.id === v.categoryId)?.name || ''}{v.city ? ` · ${v.city}` : ''}
                                  </span>
                                </button>
                              ))}
                            {vendors.filter((v) => {
                              const q = enquiryCreateVendorSearch.trim().toLowerCase();
                              return !q || v.name?.toLowerCase().includes(q) || v.city?.toLowerCase().includes(q);
                            }).length === 0 && (
                              <p className="text-sm text-gray-400 px-4 py-3">No vendors match.</p>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    <div>
                      <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3">Enquiry Details</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Name *</label>
                          <input required value={enquiryCreateForm.name} onChange={(ev) => setEnquiryCreateForm({ ...enquiryCreateForm, name: ev.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Phone *</label>
                          <input required type="tel" value={enquiryCreateForm.phone} onChange={(ev) => setEnquiryCreateForm({ ...enquiryCreateForm, phone: ev.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Email <span className="text-gray-400 font-normal">(optional)</span></label>
                          <input type="email" value={enquiryCreateForm.email} onChange={(ev) => setEnquiryCreateForm({ ...enquiryCreateForm, email: ev.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">City *</label>
                          <input required value={enquiryCreateForm.city} onChange={(ev) => setEnquiryCreateForm({ ...enquiryCreateForm, city: ev.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Event Date *</label>
                          <input required type="date" value={enquiryCreateForm.eventDate} onChange={(ev) => setEnquiryCreateForm({ ...enquiryCreateForm, eventDate: ev.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Guest Count <span className="text-gray-400 font-normal">(optional)</span></label>
                          <input type="text" inputMode="numeric" value={enquiryCreateForm.guestCount} onChange={(ev) => setEnquiryCreateForm({ ...enquiryCreateForm, guestCount: ev.target.value.replace(/\D/g, '') })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Event Type *</label>
                          <input required value={enquiryCreateForm.eventType} onChange={(ev) => setEnquiryCreateForm({ ...enquiryCreateForm, eventType: ev.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Message <span className="text-gray-400 font-normal">(optional)</span></label>
                          <textarea rows={3} value={enquiryCreateForm.message} onChange={(ev) => setEnquiryCreateForm({ ...enquiryCreateForm, message: ev.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm resize-none" />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 pt-2">
                      <button type="submit" disabled={enquiryCreateSubmitting}
                        className="bg-gradient-to-r from-amber-500 to-rose-500 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:opacity-90 transition-all disabled:opacity-60">
                        {enquiryCreateSubmitting ? 'Creating…' : 'Create Enquiry'}
                      </button>
                      <button type="button" onClick={() => { setShowEnquiryCreateForm(false); setEnquiryCreateForm(EMPTY_ENQUIRY_CREATE_FORM); setEnquiryCreateConsultationId(null); setEnquiryCreateVendor(null); setEnquiryCreateVendorSearch(''); setEnquiryCreateError(''); }}
                        className="text-gray-500 hover:text-gray-700 text-sm font-semibold px-4 py-2.5">
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {(enquiryFilter === 'all' ? enquiries : enquiries.filter((e) => e.status === enquiryFilter)).length === 0 && (
                <div className="text-center py-12 text-gray-400"><p>No {enquiryFilter === 'all' ? '' : enquiryFilter} enquiries.</p></div>
              )}
              {(enquiryFilter === 'all' ? enquiries : enquiries.filter((e) => e.status === enquiryFilter)).map((e) => {
                const vendorData = vendors.find((v) => v.id === e.vendorId);
                const categoryData = categories.find((c) => c.id === e.vendorCategory);
                const isSpecialVendor = categoryData?.isSpecial;
                return (
                  <div key={e._id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                    {/* Header */}
                    <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${STATUS_COLORS[e.status as keyof typeof STATUS_COLORS]}`}>{e.status}</span>
                        {isSpecialVendor && <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-violet-100 text-violet-700">Special Service</span>}
                        <span className="text-xs text-gray-400">
                          {new Date(e.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                          {' · '}
                          <span className="font-semibold text-amber-600">{new Date(e.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}</span>
                        </span>
                      </div>
                      <div className="flex gap-1.5">
                        {['new', 'contacted', 'closed'].map((s) => (
                          <button key={s} onClick={() => handleStatusChange('enquiries', e._id, s)}
                            className={`text-xs px-3 py-1.5 rounded-full font-medium border transition-all capitalize ${
                              e.status === s ? 'border-amber-400 bg-amber-50 text-amber-700' : 'border-gray-200 text-gray-500 hover:border-amber-300'
                            }`}
                          >{s}</button>
                        ))}
                      </div>
                    </div>

                    {/* Quick actions */}
                    <div className="flex items-center gap-2 mb-3 flex-wrap">
                      {(() => {
                        const ePhone = e.phone?.replace(/\D/g, '') || '';
                        const waPhone = ePhone.startsWith('91') ? ePhone : `91${ePhone}`;
                        return (
                          <>
                            <a href={`https://wa.me/${waPhone}`} target="_blank" rel="noopener noreferrer"
                              className="flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg hover:bg-emerald-100 transition-colors">
                              💬 WhatsApp
                            </a>
                            <a href={`tel:${e.phone}`}
                              className="flex items-center gap-1 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg hover:bg-blue-100 transition-colors">
                              📞 Call
                            </a>
                            <button onClick={() => { setInvoiceForm({ ...EMPTY_INVOICE_FORM, clientName: e.name, clientPhone: e.phone, clientEmail: e.email || '', clientCity: e.city || '', eventDate: e.eventDate || '', eventType: e.eventType || '' }); setInvoiceItems([{ ...EMPTY_INVOICE_ITEM }]); setEditingInvoice(null); setShowInvoiceForm(true); setTab('invoices'); }}
                              className="flex items-center gap-1 text-xs font-semibold text-orange-700 bg-orange-50 border border-orange-200 px-2.5 py-1 rounded-lg hover:bg-orange-100 transition-colors">
                              <Receipt className="w-3 h-3" /> Create Invoice
                            </button>
                            {vendorData?.slug && (
                              <button onClick={() => openBookingCreateForm(e, vendorData)}
                                className="flex items-center gap-1 text-xs font-semibold text-teal-700 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-lg hover:bg-teal-100 transition-colors">
                                <BookOpen className="w-3 h-3" /> Create Booking
                              </button>
                            )}
                          </>
                        );
                      })()}
                    </div>

                    {/* Client & Vendor cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                      {/* Client */}
                      <div className="bg-blue-50 rounded-xl p-3.5">
                        <p className="text-[10px] font-bold text-blue-600 uppercase tracking-wider mb-2">Client</p>
                        <p className="font-semibold text-gray-900 text-sm">{e.name}</p>
                        <p className="text-gray-700 text-xs mt-1">📞 {e.phone}</p>
                        {e.city && <p className="text-gray-700 text-xs mt-0.5">📍 {e.city}</p>}
                        {e.email && <p className="text-gray-600 text-xs mt-0.5">✉️ {e.email}</p>}
                      </div>
                      {/* Vendor */}
                      <div className="bg-amber-50 rounded-xl p-3.5">
                        <p className="text-[10px] font-bold text-amber-600 uppercase tracking-wider mb-2">
                          Vendor {isSpecialVendor && <span className="text-violet-600">(Special)</span>}
                        </p>
                        <p className="font-semibold text-gray-900 text-sm">{e.vendorName}</p>
                        <p className="text-gray-600 text-xs mt-0.5 capitalize">{e.vendorCategory.replace(/-/g, ' ')}</p>
                        {vendorData?.ownerPhone && <p className="text-gray-700 text-xs mt-1">📞 {vendorData.ownerPhone}</p>}
                        {vendorData?.ownerName && <p className="text-gray-600 text-xs mt-0.5">👤 {vendorData.ownerName}</p>}
                      </div>
                    </div>

                    {/* Event details */}
                    <div className="flex flex-wrap gap-3 text-xs text-gray-600 pt-2 border-t border-gray-100">
                      <span>📅 {e.eventDate}</span>
                      {e.guestCount && <span>👥 {e.guestCount} guests</span>}
                      <span className="capitalize">🎊 {e.eventType}</span>
                    </div>
                    {e.message && <p className="mt-2 text-sm text-gray-600 bg-gray-50 rounded-lg px-3 py-2">{e.message}</p>}
                  </div>
                );
              })}
            </div>
          )}

          {/* BOOKINGS */}
          {tab === 'bookings' && (
            <div className="space-y-4">
              {/* Filter bar */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Filter:</span>
                {(['all', 'new', 'contacted', 'confirmed', 'closed'] as const).map((f) => {
                  const count = f === 'all' ? bookings.length : bookings.filter((b) => b.status === f).length;
                  return (
                    <button key={f} onClick={() => setBookingFilter(f)}
                      className={`text-xs px-3 py-1.5 rounded-full font-medium border transition-all capitalize ${
                        bookingFilter === f ? 'bg-amber-500 text-white border-amber-500' : 'border-gray-200 text-gray-600 hover:border-amber-300 bg-white'
                      }`}
                    >{f} ({count})</button>
                  );
                })}
              </div>

              {/* "Create Booking" form — opened from an Enquiry card via openBookingCreateForm() */}
              {showBookingCreateForm && bookingCreateVendor && (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 animate-fade-in">
                  <h3 className="font-bold text-gray-900 mb-1 text-lg flex items-center gap-2">
                    <BookOpen className="w-5 h-5 text-teal-500" /> Create Booking
                  </h3>
                  <p className="text-xs text-gray-500 mb-5">
                    For <span className="font-semibold text-gray-700">{bookingCreateVendor.name}</span> — created as a new booking; confirming it (below, once created) is what starts the Wedding Workspace.
                  </p>
                  <form onSubmit={handleBookingCreateSubmit} className="space-y-5">
                    {bookingCreateError && (
                      <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3">
                        <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {bookingCreateError}
                      </div>
                    )}

                    <div>
                      <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3">Client Details</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Name *</label>
                          <input required value={bookingCreateForm.name} onChange={(ev) => setBookingCreateForm({ ...bookingCreateForm, name: ev.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Phone *</label>
                          <input required type="tel" value={bookingCreateForm.phone} onChange={(ev) => setBookingCreateForm({ ...bookingCreateForm, phone: ev.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">City *</label>
                          <input required value={bookingCreateForm.city} onChange={(ev) => setBookingCreateForm({ ...bookingCreateForm, city: ev.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Wedding Date <span className="text-gray-400 font-normal">(optional)</span></label>
                          <input type="date" value={bookingCreateForm.weddingDate} onChange={(ev) => { setBookingCreateForm({ ...bookingCreateForm, weddingDate: ev.target.value }); setBookingCreateDateWarning(''); }} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                          {bookingCreateDateWarning && (
                            <p className="text-amber-600 text-xs mt-1">{bookingCreateDateWarning}</p>
                          )}
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Wedding Type <span className="text-gray-400 font-normal">(optional)</span></label>
                          <input value={bookingCreateForm.weddingType} onChange={(ev) => setBookingCreateForm({ ...bookingCreateForm, weddingType: ev.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="Wedding, Engagement, Reception..." />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-500 mb-1">Guest Count <span className="text-gray-400 font-normal">(optional)</span></label>
                          <input type="number" min={1} value={bookingCreateForm.guestCount} onChange={(ev) => setBookingCreateForm({ ...bookingCreateForm, guestCount: ev.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <p className="text-xs font-bold text-gray-500 uppercase tracking-widest">Packages ({bookingCreateVendor.name}) *</p>
                        <button type="button" onClick={() => setBookingCreatePackages((prev) => [...prev, { packageId: '', quantity: 1 }])}
                          className="flex items-center gap-1.5 text-xs font-semibold text-teal-600 border border-teal-300 px-3 py-1.5 rounded-lg hover:bg-teal-50 transition-all">
                          <Plus className="w-3.5 h-3.5" /> Add Package
                        </button>
                      </div>
                      {bookingCreateVendor.packages.length === 0 && (
                        <p className="text-sm text-gray-400">This vendor has no packages configured.</p>
                      )}
                      <div className="space-y-3">
                        {bookingCreatePackages.map((row, i) => {
                          const updateRow = (patch: Partial<{ packageId: string; quantity: number }>) =>
                            setBookingCreatePackages((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
                          const pkg = bookingCreateVendor.packages.find((p) => p.id === row.packageId);
                          return (
                            <div key={i} className="bg-gray-50 border border-gray-200 rounded-xl p-4 grid grid-cols-12 gap-2 items-end">
                              <div className="col-span-12 sm:col-span-7">
                                <label className="block text-[10px] font-semibold text-gray-400 mb-1">Package *</label>
                                <select required value={row.packageId} onChange={(ev) => updateRow({ packageId: ev.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white">
                                  <option value="">Select package...</option>
                                  {bookingCreateVendor.packages.map((p) => (
                                    <option key={p.id} value={p.id}>{p.name} — ₹{p.price?.toLocaleString('en-IN')}</option>
                                  ))}
                                </select>
                              </div>
                              <div className="col-span-6 sm:col-span-3">
                                <label className="block text-[10px] font-semibold text-gray-400 mb-1">Quantity</label>
                                <input type="number" min={1} value={row.quantity} onChange={(ev) => updateRow({ quantity: Math.max(1, parseInt(ev.target.value) || 1) })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" />
                              </div>
                              <div className="col-span-6 sm:col-span-2 flex justify-end">
                                <button type="button" onClick={() => setBookingCreatePackages((prev) => prev.filter((_, idx) => idx !== i))}
                                  className="text-red-500 hover:text-red-700 text-xs font-semibold px-2 py-2">✕ Remove</button>
                              </div>
                              {pkg && <p className="col-span-12 text-xs text-gray-500">{pkg.description}</p>}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 pt-2">
                      <button type="submit" disabled={bookingCreateSubmitting}
                        className="bg-gradient-to-r from-amber-500 to-rose-500 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:opacity-90 transition-all disabled:opacity-60">
                        {bookingCreateSubmitting ? 'Creating…' : 'Create Booking'}
                      </button>
                      <button type="button" onClick={() => { setShowBookingCreateForm(false); setBookingCreateVendor(null); setBookingCreateEnquiryId(null); setBookingCreateForm(EMPTY_BOOKING_CREATE_FORM); setBookingCreatePackages([]); setBookingCreateError(''); setBookingCreateDateWarning(''); }}
                        className="text-gray-500 hover:text-gray-700 text-sm font-semibold px-4 py-2.5">
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {(bookingFilter === 'all' ? bookings : bookings.filter((b) => b.status === bookingFilter)).length === 0 && (
                <div className="text-center py-12 text-gray-400"><p>No {bookingFilter === 'all' ? '' : bookingFilter} bookings.</p></div>
              )}
              {(bookingFilter === 'all' ? bookings : bookings.filter((b) => b.status === bookingFilter)).map((b) => {
                const guestPhone = b.phone?.replace(/\D/g, '') || '';
                const waPhone = guestPhone.startsWith('91') ? guestPhone : `91${guestPhone}`;
                return (
                  <div key={b._id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                    {/* Header row */}
                    <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <h4 className="font-bold text-gray-900">{b.name}</h4>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_COLORS[b.status as keyof typeof STATUS_COLORS] || 'bg-gray-100 text-gray-500'}`}>
                            {b.status}
                          </span>
                          <span className="text-[10px] font-mono text-gray-400 bg-gray-50 px-1.5 py-0.5 rounded">
                            #{b._id?.toString().slice(-6).toUpperCase()}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 flex-wrap text-xs text-gray-500">
                          <a href={`tel:${b.phone}`} className="hover:text-amber-600 transition-colors">📞 {b.phone}</a>
                          {b.city && <span>📍 {b.city}</span>}
                          <span className="text-gray-400">{b.items?.length ?? 0} service{(b.items?.length ?? 0) !== 1 ? 's' : ''}</span>
                        </div>
                        {b.email && <p className="text-gray-500 text-xs mt-0.5">✉️ {b.email}</p>}
                      </div>
                      {/* Right: date + quick-action buttons */}
                      <div className="flex flex-col items-end gap-2">
                        <div className="text-right">
                          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Booked at</p>
                          <p className="text-xs font-semibold text-gray-700">
                            {new Date(b.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </p>
                          <p className="text-sm font-bold text-amber-600">
                            {new Date(b.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <a
                            href={`https://wa.me/${waPhone}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg hover:bg-emerald-100 transition-colors"
                          >
                            💬 WhatsApp
                          </a>
                          <a
                            href={`tel:${b.phone}`}
                            className="flex items-center gap-1 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg hover:bg-blue-100 transition-colors"
                          >
                            📞 Call
                          </a>
                        </div>
                      </div>
                    </div>

                    {/* Booked items with vendor details */}
                    <div className="space-y-3 mb-4">
                      {b.items?.map((item: AnyRecord, i: number) => {
                        const vendorData = vendors.find((v) => v.id === item.vendorId)
                          || vendors.find((v) => v.name === item.vendorName && v.category === item.vendorCategory)
                          || vendors.find((v) => v.name === item.vendorName);
                        const catEmoji = CATEGORY_EMOJI[item.vendorCategory] || '🏷️';
                        return (
                          <div key={i} className="rounded-xl border border-gray-100 overflow-hidden">
                            {/* Item header */}
                            <div className="flex items-center justify-between px-3 py-2 bg-gray-50">
                              <div className="flex items-center gap-2">
                                <span className="text-base leading-none">{catEmoji}</span>
                                <div>
                                  <span className="text-sm font-semibold text-gray-900">{item.vendorName}</span>
                                  <span className="text-xs text-gray-400 capitalize ml-2">({item.vendorCategory?.replace(/-/g, ' ')})</span>
                                </div>
                              </div>
                              {/* Prices are null for anyone without company-financials access (app/api/bookings) — hidden, never ₹0. */}
                              {item.price != null && <span className="text-xs font-bold text-amber-600">₹{(item.price * item.quantity).toLocaleString('en-IN')}</span>}
                            </div>
                            <div className="px-3 py-2 text-xs text-gray-500 flex flex-wrap gap-x-3 gap-y-0.5">
                              <span>Package: <span className="font-medium text-gray-700">{item.packageName}</span></span>
                              {item.quantity > 1 && <span>Qty: <span className="font-medium text-gray-700">{item.quantity}</span></span>}
                              {item.guestCount && <span>👥 <span className="font-medium text-gray-700">{item.guestCount} guests</span></span>}
                              {item.price != null && <span>Rate: <span className="font-medium text-gray-700">₹{item.price.toLocaleString('en-IN')}</span></span>}
                            </div>
                            {/* Vendor contact — only if found */}
                            {vendorData && (
                              <div className="bg-amber-50 border-t border-amber-100 px-3 py-2 flex flex-wrap gap-3">
                                <p className="text-[10px] font-bold text-amber-600 uppercase tracking-wider w-full">Vendor Contact</p>
                                {vendorData.ownerName && (
                                  <span className="text-xs text-gray-700 flex items-center gap-1">👤 {vendorData.ownerName}</span>
                                )}
                                {vendorData.ownerPhone && (
                                  <a href={`tel:${vendorData.ownerPhone}`} className="text-xs font-semibold text-amber-700 hover:underline flex items-center gap-1">
                                    📞 {vendorData.ownerPhone}
                                  </a>
                                )}
                                {vendorData.ownerEmail && (
                                  <a href={`mailto:${vendorData.ownerEmail}`} className="text-xs text-gray-600 hover:underline flex items-center gap-1">
                                    ✉️ {vendorData.ownerEmail}
                                  </a>
                                )}
                                {vendorData.city && (
                                  <span className="text-xs text-gray-500">📍 {vendorData.city}</span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Total + status controls */}
                    <div className="flex items-center justify-between flex-wrap gap-3 pt-3 border-t border-gray-100">
                      {b.total != null ? <p className="text-amber-600 font-bold text-base">Total: ₹{b.total.toLocaleString('en-IN')}</p> : <p className="text-xs text-gray-400">Amounts: founder only</p>}
                      <div className="flex gap-1.5 flex-wrap">
                        {(['new', 'contacted', 'confirmed', 'closed'] as const).map((s) => (
                          <button
                            key={s}
                            onClick={async () => {
                              const res = await fetch(`/api/bookings/${b._id}`, {
                                method: 'PUT',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ status: s }),
                              });
                              const data = await res.json();
                              // A CONFIRMED that fails Wedding conversion still updates the
                              // booking's own status (see app/api/bookings/[id]/route.ts) —
                              // fetchAll() below stays unconditional so the list reflects that
                              // real status either way, but the admin must be told explicitly
                              // when conversion itself didn't complete, not left to assume the
                              // button click fully succeeded.
                              if (!res.ok || !data.success) {
                                alert(data.error || 'Failed to update booking status.');
                              }
                              fetchAll();
                            }}
                            className={`text-xs px-3 py-1.5 rounded-full font-medium border transition-all capitalize flex items-center gap-1 ${
                              b.status === s ? 'border-amber-400 bg-amber-50 text-amber-700' : 'border-gray-200 text-gray-500 hover:border-amber-300'
                            }`}
                            title={s === 'contacted' ? 'Mark contacted & send WhatsApp to guest' : undefined}
                          >
                            {s === 'contacted' && <span className="text-[10px]">💬</span>}
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                    {b.wedding?.id && (
                      <a
                        href={`/admin/weddings/${b.wedding.id}`}
                        className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:underline"
                      >
                        Open Wedding Workspace →
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* CONSULTATIONS */}
          {tab === 'consultations' && (
            <div className="space-y-3">
              {/* Filter bar */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Filter:</span>
                {(['all', 'new', 'contacted', 'closed'] as const).map((f) => {
                  const count = f === 'all' ? consultations.length : consultations.filter((c) => c.status === f).length;
                  return (
                    <button key={f} onClick={() => setConsultationFilter(f)}
                      className={`text-xs px-3 py-1.5 rounded-full font-medium border transition-all capitalize ${
                        consultationFilter === f ? 'bg-amber-500 text-white border-amber-500' : 'border-gray-200 text-gray-600 hover:border-amber-300 bg-white'
                      }`}
                    >{f} ({count})</button>
                  );
                })}
              </div>
              {(consultationFilter === 'all' ? consultations : consultations.filter((c) => c.status === consultationFilter)).length === 0 && (
                <div className="text-center py-12 text-gray-400"><p>No {consultationFilter === 'all' ? '' : consultationFilter} consultations.</p></div>
              )}
              {(consultationFilter === 'all' ? consultations : consultations.filter((c) => c.status === consultationFilter)).map((c) => (
                <div key={c._id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <h4 className="font-semibold text-gray-900 text-sm">{c.name}</h4>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_COLORS[c.status as keyof typeof STATUS_COLORS]}`}>{c.status}</span>
                        {c.createdAt && (
                          <span className="text-xs text-gray-400">
                            {new Date(c.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                            {' · '}
                            <span className="font-semibold text-amber-600">{new Date(c.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}</span>
                          </span>
                        )}
                      </div>
                      <p className="text-gray-500 text-xs">{c.phone} · {c.email}{c.city ? ` · 📍 ${c.city}` : ''}</p>
                      <p className="text-gray-500 text-xs mt-0.5">Wedding: {c.weddingDate} · {c.guestCount} guests · {c.days} day(s)</p>
                      <p className="text-gray-500 text-xs">Preferred call time: <strong>{c.preferredTime}</strong></p>
                      {c.totalBudget > 0 && <p className="text-amber-600 text-xs font-semibold mt-1">Budget: ₹{c.totalBudget?.toLocaleString('en-IN')}</p>}
                      {c.services?.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-2">
                          {c.services.map((s: string) => (
                            <span key={s} className="text-[10px] bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full capitalize">{s}</span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2 flex-wrap justify-end">
                      <button onClick={() => openEnquiryCreateForm(c)}
                        className="flex items-center gap-1 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1.5 rounded-full hover:bg-indigo-100 transition-colors">
                        <Send className="w-3 h-3" /> Start Enquiry
                      </button>
                      {['new', 'contacted', 'closed'].map((s) => (
                        <button key={s} onClick={() => handleStatusChange('consultations', c._id, s)}
                          className={`text-xs px-3 py-1.5 rounded-full font-medium border transition-all capitalize ${
                            c.status === s ? 'border-amber-400 bg-amber-50 text-amber-700' : 'border-gray-200 text-gray-500 hover:border-amber-300'
                          }`}
                        >{s}</button>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* OUTSIDE VENDORS */}
          {tab === 'outside-vendors' && (
            <div className="space-y-3">
              {/* Vendors' own profile photos and videos waiting for approval before they show on the public listing. */}
              <ProfileMediaReview />
              {/* Filter bar */}
              <div className="flex items-center gap-2 flex-wrap mb-2">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Filter:</span>
                {(['all', 'new', 'approved', 'rejected'] as const).map((f) => {
                  const count = f === 'all' ? vendorApplications.length : vendorApplications.filter((a) => a.status === f).length;
                  return (
                    <button key={f} onClick={() => setAppFilter(f)}
                      className={`text-xs px-3 py-1.5 rounded-full font-medium border transition-all capitalize ${
                        appFilter === f ? 'bg-indigo-500 text-white border-indigo-500' : 'border-gray-200 text-gray-600 hover:border-indigo-300 bg-white'
                      }`}
                    >{f} ({count})</button>
                  );
                })}
              </div>

              {(appFilter === 'all' ? vendorApplications : vendorApplications.filter((a) => a.status === appFilter)).length === 0 && (
                <div className="text-center py-12 text-gray-400">
                  <Users className="w-10 h-10 mx-auto mb-3 opacity-30" />
                  <p>No {appFilter === 'all' ? '' : appFilter} vendor applications.</p>
                </div>
              )}

              {(appFilter === 'all' ? vendorApplications : vendorApplications.filter((a) => a.status === appFilter)).map((a) => (
                <div key={a._id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <h4 className="font-semibold text-gray-900 text-sm">{a.businessName}</h4>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full capitalize ${
                          a.status === 'new' ? 'bg-blue-100 text-blue-700'
                          : a.status === 'approved' ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-red-100 text-red-600'
                        }`}>{a.status}</span>
                        {a.status === 'approved' && a.vendorId && (
                          <Link
                            href={`/vendors/${a.vendorId}`}
                            target="_blank"
                            className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 hover:bg-amber-200 transition-colors flex items-center gap-1"
                          >
                            <Eye className="w-2.5 h-2.5" /> Listed on site
                          </Link>
                        )}
                        {a.createdAt && (
                          <span className="text-xs text-gray-400">
                            {new Date(a.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </span>
                        )}
                      </div>

                      <p className="text-gray-500 text-xs mb-0.5">
                        <span className="capitalize font-medium text-indigo-600">{a.category}</span>
                        {a.city ? ` · 📍 ${a.city}` : ''}
                        {a.experience ? ` · ${a.experience}` : ''}
                      </p>

                      <p className="text-gray-600 text-xs font-medium">{a.ownerName}</p>
                      <p className="text-gray-400 text-xs">
                        {a.ownerPhone && <span>{a.ownerPhone}</span>}
                        {a.ownerEmail && <span> · {a.ownerEmail}</span>}
                      </p>

                      {(a.priceMin > 0 || a.priceMax > 0) && (
                        <p className="text-amber-600 text-xs font-semibold mt-1">
                          ₹{a.priceMin?.toLocaleString('en-IN')} – ₹{a.priceMax?.toLocaleString('en-IN')}
                        </p>
                      )}

                      {a.description && (
                        <p className="text-gray-500 text-xs mt-1.5 line-clamp-2 max-w-xl">{a.description}</p>
                      )}

                      <div className="flex items-center gap-3 mt-2 flex-wrap">
                        {a.instagram && (
                          <a href={`https://instagram.com/${a.instagram.replace('@', '')}`} target="_blank" rel="noopener noreferrer"
                            className="flex items-center gap-1 text-xs text-pink-500 hover:underline">
                            <AtSign className="w-3 h-3" /> {a.instagram}
                          </a>
                        )}
                        {a.website && (
                          <a href={a.website} target="_blank" rel="noopener noreferrer"
                            className="flex items-center gap-1 text-xs text-blue-500 hover:underline">
                            <Globe className="w-3 h-3" /> Website
                          </a>
                        )}
                      </div>

                      {/* What the vendor uploaded: menu card, photos, tour video — checked before approving */}
                      {(a.foodMenuImages?.length > 0 || a.portfolioImages?.length > 0 || a.tourVideo) && (
                        <div className="mt-3 flex flex-wrap items-start gap-2">
                          {[...(a.foodMenuImages ?? []), ...(a.portfolioImages ?? [])].map((url: string, i: number) => (
                            <a key={url + i} href={url} target="_blank" rel="noopener noreferrer" className="block h-16 w-16 overflow-hidden rounded-lg border border-gray-200">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={url} alt={i < (a.foodMenuImages?.length ?? 0) ? 'Menu card' : 'Photo'} className="h-full w-full object-cover" />
                            </a>
                          ))}
                          {a.tourVideo && (
                            <video src={a.tourVideo} controls preload="metadata" className="h-32 rounded-lg border border-gray-200 bg-black" aria-label="Tour video" />
                          )}
                        </div>
                      )}

                      {a.status === 'approved' && a.vendorId && (
                        <VendorLoginCode key={freshCodes[a._id] ?? 'none'} vendorId={a.vendorId} mobile={a.ownerPhone} firstCode={freshCodes[a._id]} existingLogin={existingLogins.has(a._id)} />
                      )}
                    </div>

                    {/* Status actions */}
                    <div className="flex flex-col gap-1.5 flex-shrink-0">
                      {(['new', 'approved', 'rejected'] as const).map((s) => (
                        <button key={s}
                          disabled={a.status === s || statusSaving?.startsWith(`${a._id}:`)}
                          onClick={async () => {
                            setStatusSaving(`${a._id}:${s}`);
                            try {
                              const res = await fetch(`/api/vendor-applications/${a._id}`, {
                                method: 'PUT',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ status: s }),
                              });
                              const body = await res.json().catch(() => ({}));
                              if (body.loginCode) setFreshCodes((cur) => ({ ...cur, [a._id]: body.loginCode }));
                              if (body.existingLogin) setExistingLogins((cur) => new Set(cur).add(a._id));
                              await fetchAll();
                            } finally {
                              setStatusSaving(null);
                            }
                          }}
                          className={`text-xs px-3 py-1.5 rounded-full font-medium border transition-all capitalize disabled:opacity-60 disabled:cursor-default ${
                            a.status === s
                              ? s === 'approved' ? 'border-emerald-400 bg-emerald-50 text-emerald-700'
                                : s === 'rejected' ? 'border-red-300 bg-red-50 text-red-600'
                                : 'border-blue-300 bg-blue-50 text-blue-700'
                              : s === 'approved' ? 'border-gray-200 text-gray-500 hover:border-emerald-400 hover:text-emerald-600 hover:bg-emerald-50'
                              : s === 'rejected' ? 'border-gray-200 text-gray-500 hover:border-red-300 hover:text-red-500 hover:bg-red-50'
                              : 'border-gray-200 text-gray-500 hover:border-indigo-300'
                          }`}
                        >
                          {statusSaving === `${a._id}:${s}` ? 'Saving…' : s === 'approved' && a.status !== 'approved' ? '✓ Approve & List' : s === 'rejected' ? '✗ Reject' : s}
                        </button>
                      ))}
                      <button
                        onClick={async () => {
                          if (!confirm('Delete this application?')) return;
                          await send(`/api/vendor-applications/${a._id}`, 'DELETE');
                          fetchAll();
                        }}
                        className="text-xs px-3 py-1.5 rounded-full font-medium border border-gray-200 text-rose-500 hover:border-rose-300 hover:bg-rose-50 transition-all mt-1"
                      >
                        <Trash2 className="w-3 h-3 inline mr-1" />Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {/* LEADS */}
          {tab === 'leads' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    className="w-4 h-4 accent-rose-500 cursor-pointer"
                    checked={leads.length > 0 && selectedLeads.size === leads.length}
                    ref={(el) => { if (el) el.indeterminate = selectedLeads.size > 0 && selectedLeads.size < leads.length; }}
                    onChange={(e) => setSelectedLeads(e.target.checked ? new Set(leads.map((l: AnyRecord) => l._id)) : new Set())}
                  />
                  <p className="text-xs text-gray-400">{leads.length} lead{leads.length !== 1 ? 's' : ''} captured via popup</p>
                </div>
                {selectedLeads.size > 0 && (
                  <button
                    onClick={handleDeleteSelectedLeads}
                    className="flex items-center gap-1.5 text-xs font-semibold bg-rose-500 text-white px-3 py-1.5 rounded-lg hover:bg-rose-600 transition-all"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete {selectedLeads.size} selected
                  </button>
                )}
              </div>
              {leads.length === 0 && (
                <div className="text-center py-12 text-gray-400">
                  <Phone className="w-10 h-10 mx-auto mb-3 opacity-30" />
                  <p>No leads yet.</p>
                </div>
              )}
              {leads.map((lead: AnyRecord) => (
                <div key={lead._id} className={`bg-white rounded-2xl border shadow-sm px-5 py-4 flex items-center justify-between gap-4 flex-wrap transition-colors ${selectedLeads.has(lead._id) ? 'border-rose-200 bg-rose-50/40' : 'border-gray-100'}`}>
                  <div className="flex items-center gap-4">
                    <input
                      type="checkbox"
                      className="w-4 h-4 accent-rose-500 cursor-pointer flex-shrink-0"
                      checked={selectedLeads.has(lead._id)}
                      onChange={(e) => setSelectedLeads((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) { next.add(lead._id); } else { next.delete(lead._id); }
                        return next;
                      })}
                    />
                    <div className="w-9 h-9 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0">
                      <Phone className="w-4 h-4 text-green-600" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-800">{lead.phone}</p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {lead.whatsapp ? '✅ WhatsApp opt-in' : 'No WhatsApp'} · {lead.source ?? 'popup'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {lead.whatsapp && (
                      <a
                        href={`https://wa.me/${lead.phone.replace('+', '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 text-xs font-semibold bg-[#25D366] text-white px-3 py-1.5 rounded-lg hover:opacity-90 transition-all"
                      >
                        WhatsApp
                      </a>
                    )}
                    <a
                      href={`tel:${lead.phone}`}
                      className="flex items-center gap-1.5 text-xs font-semibold border border-gray-200 text-gray-600 px-3 py-1.5 rounded-lg hover:bg-gray-50 transition-all"
                    >
                      Call
                    </a>
                    {lead.createdAt && (
                      <span className="text-xs text-gray-400">
                        {new Date(lead.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </span>
                    )}
                    <button
                      onClick={() => handleDeleteLead(lead._id)}
                      className="p-1.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                      title="Delete lead"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* INVOICES */}
          {tab === 'invoices' && (
            <div>
              <div className="flex items-center justify-between mb-5">
                <p className="text-gray-500 text-sm">{invoices.length} invoice{invoices.length !== 1 ? 's' : ''} total</p>
                <button
                  onClick={() => { setEditingInvoice(null); setInvoiceForm(EMPTY_INVOICE_FORM); setInvoiceItems([{ ...EMPTY_INVOICE_ITEM }]); setShowInvoiceForm(true); }}
                  className="flex items-center gap-2 bg-gradient-to-r from-amber-500 to-rose-500 text-white px-4 py-2 rounded-xl text-sm font-semibold hover:opacity-90 transition-all"
                >
                  <Plus className="w-4 h-4" /> New Invoice
                </button>
              </div>

              {/* Invoice form */}
              {showInvoiceForm && (
                  <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 mb-5 animate-fade-in">
                    <h3 className="font-bold text-gray-900 mb-5 text-lg flex items-center gap-2">
                      <Receipt className="w-5 h-5 text-amber-500" />
                      {editingInvoice ? 'Edit Invoice' : 'Create Invoice'}
                    </h3>
                    <form onSubmit={handleInvoiceSubmit} className="space-y-5">
                      {/* Client details */}
                      <div>
                        <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3">Client Details</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-gray-500 mb-1">Client Name *</label>
                            <input required value={invoiceForm.clientName} onChange={e => setInvoiceForm({ ...invoiceForm, clientName: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="Rahul Sharma" />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-500 mb-1">Phone *</label>
                            <input required type="tel" value={invoiceForm.clientPhone} onChange={e => setInvoiceForm({ ...invoiceForm, clientPhone: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="+91 98765 43210" />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-500 mb-1">Email <span className="text-gray-400 font-normal">(optional)</span></label>
                            <input type="email" value={invoiceForm.clientEmail} onChange={e => setInvoiceForm({ ...invoiceForm, clientEmail: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="rahul@example.com" />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-500 mb-1">City <span className="text-gray-400 font-normal">(optional)</span></label>
                            <input value={invoiceForm.clientCity} onChange={e => setInvoiceForm({ ...invoiceForm, clientCity: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="Patna" />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-500 mb-1">Event Date <span className="text-gray-400 font-normal">(optional)</span></label>
                            <input type="date" value={invoiceForm.eventDate} onChange={e => setInvoiceForm({ ...invoiceForm, eventDate: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-500 mb-1">Event Type <span className="text-gray-400 font-normal">(optional)</span></label>
                            <input value={invoiceForm.eventType} onChange={e => setInvoiceForm({ ...invoiceForm, eventType: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="Wedding, Engagement, Reception..." />
                          </div>
                        </div>
                      </div>

                      {/* Line items */}
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <p className="text-xs font-bold text-gray-500 uppercase tracking-widest">Services / Items</p>
                          <button type="button" onClick={() => setInvoiceItems(prev => [...prev, { ...EMPTY_INVOICE_ITEM }])}
                            className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 border border-amber-300 px-3 py-1.5 rounded-lg hover:bg-amber-50 transition-all">
                            <Plus className="w-3.5 h-3.5" /> Add Item
                          </button>
                        </div>
                        <div className="space-y-3">
                          {invoiceItems.map((item, i) => {
                            const updateItem = (patch: Partial<InvoiceItemForm>) =>
                              setInvoiceItems(prev => prev.map((it, idx) => idx === i ? { ...it, ...patch } : it));
                            const foodTotal = calcItemAmount(item);
                            return (
                              <div key={i} className="bg-gray-50 border border-gray-200 rounded-xl p-4 space-y-3">
                                {/* Row 1: Service dropdown + Vendor + Remove */}
                                <div className="grid grid-cols-12 gap-2 items-start">
                                  <div className="col-span-12 sm:col-span-5">
                                    <label className="block text-[10px] font-semibold text-gray-400 mb-1">Service *</label>
                                    <select
                                      value={item.description}
                                      onChange={e => {
                                        const val = e.target.value;
                                        updateItem({ description: val, isFood: val === 'Food / Catering', ...(val !== 'Food / Catering' && { foodType: 'veg', vegGuests: '', vegPrice: '', nonVegGuests: '', nonVegPrice: '' }) });
                                      }}
                                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white"
                                    >
                                      <option value="">Select service...</option>
                                      {SERVICE_OPTIONS.map(opt => <option key={opt} value={opt}>{opt === 'Food / Catering' ? '🍽️ ' + opt : opt}</option>)}
                                    </select>
                                    {item.description === 'Custom' && (
                                      <input
                                        required
                                        value={item.customDescription}
                                        onChange={e => updateItem({ customDescription: e.target.value })}
                                        className="mt-2 w-full border border-amber-200 rounded-lg px-3 py-2 text-sm bg-white"
                                        placeholder="Describe the service..."
                                      />
                                    )}
                                  </div>
                                  <div className="col-span-10 sm:col-span-6">
                                    <label className="block text-[10px] font-semibold text-gray-400 mb-1">Vendor <span className="font-normal">(optional)</span></label>
                                    <input value={item.vendorName} onChange={e => updateItem({ vendorName: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="Vendor name" />
                                  </div>
                                  <div className="col-span-2 sm:col-span-1 flex items-end justify-end pb-1">
                                    {invoiceItems.length > 1 && (
                                      <button type="button" onClick={() => setInvoiceItems(prev => prev.filter((_, idx) => idx !== i))} className="text-rose-400 hover:text-rose-600 mt-5">
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* Row 2: Amount + Qty for non-food items */}
                                {!item.isFood && item.description && (
                                  <div className="grid grid-cols-12 gap-2 items-end">
                                    <div className="col-span-6 sm:col-span-3">
                                      <label className="block text-[10px] font-semibold text-gray-400 mb-1">Amount (₹) *</label>
                                      <input required={!item.isFood} type="number" min="0" value={item.amount} onChange={e => updateItem({ amount: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="50000" />
                                    </div>
                                    <div className="col-span-4 sm:col-span-2">
                                      <label className="block text-[10px] font-semibold text-gray-400 mb-1">Qty</label>
                                      <input type="number" min="1" value={item.quantity} onChange={e => updateItem({ quantity: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" />
                                    </div>
                                    {(parseFloat(item.amount) || 0) > 0 && (
                                      <div className="col-span-12 sm:col-span-4 pb-2">
                                        <p className="text-xs text-gray-500">= <span className="font-semibold text-gray-800">₹{((parseFloat(item.amount) || 0) * (parseInt(item.quantity) || 1)).toLocaleString('en-IN')}</span></p>
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* Food sub-form */}
                                {item.isFood && (
                                  <div className="bg-green-50 border border-green-200 rounded-xl p-4 space-y-4">
                                    {/* Food type selector */}
                                    <div>
                                      <p className="text-[10px] font-bold text-green-700 uppercase tracking-wider mb-2">Food Type</p>
                                      <div className="flex gap-2">
                                        {(['veg', 'non-veg', 'both'] as const).map(ft => (
                                          <button
                                            key={ft}
                                            type="button"
                                            onClick={() => updateItem({ foodType: ft })}
                                            className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold border transition-all ${item.foodType === ft ? (ft === 'veg' ? 'bg-green-500 text-white border-green-500' : ft === 'non-veg' ? 'bg-rose-500 text-white border-rose-500' : 'bg-amber-500 text-white border-amber-500') : 'border-gray-200 text-gray-600 hover:border-gray-300 bg-white'}`}
                                          >
                                            {ft === 'veg' ? '🥗 Veg' : ft === 'non-veg' ? '🍖 Non-Veg' : '🍽️ Both'}
                                          </button>
                                        ))}
                                      </div>
                                    </div>

                                    {/* Veg fields */}
                                    {(item.foodType === 'veg' || item.foodType === 'both') && (
                                      <div>
                                        <p className="text-[10px] font-bold text-green-600 uppercase tracking-wider mb-2">🥗 Veg</p>
                                        <div className="grid grid-cols-3 gap-3 items-end">
                                          <div>
                                            <label className="block text-[10px] font-semibold text-gray-500 mb-1">No. of Guests</label>
                                            <input type="number" min="0" value={item.vegGuests} onChange={e => updateItem({ vegGuests: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="100" />
                                          </div>
                                          <div>
                                            <label className="block text-[10px] font-semibold text-gray-500 mb-1">Per Plate (₹)</label>
                                            <input type="number" min="0" value={item.vegPrice} onChange={e => updateItem({ vegPrice: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="500" />
                                          </div>
                                          <div className="pb-2">
                                            <p className="text-xs text-gray-500">= <span className="font-semibold text-green-700">₹{((parseInt(item.vegGuests) || 0) * (parseFloat(item.vegPrice) || 0)).toLocaleString('en-IN')}</span></p>
                                          </div>
                                        </div>
                                      </div>
                                    )}

                                    {/* Non-veg fields */}
                                    {(item.foodType === 'non-veg' || item.foodType === 'both') && (
                                      <div>
                                        <p className="text-[10px] font-bold text-rose-600 uppercase tracking-wider mb-2">🍖 Non-Veg</p>
                                        <div className="grid grid-cols-3 gap-3 items-end">
                                          <div>
                                            <label className="block text-[10px] font-semibold text-gray-500 mb-1">No. of Guests</label>
                                            <input type="number" min="0" value={item.nonVegGuests} onChange={e => updateItem({ nonVegGuests: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="50" />
                                          </div>
                                          <div>
                                            <label className="block text-[10px] font-semibold text-gray-500 mb-1">Per Plate (₹)</label>
                                            <input type="number" min="0" value={item.nonVegPrice} onChange={e => updateItem({ nonVegPrice: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" placeholder="700" />
                                          </div>
                                          <div className="pb-2">
                                            <p className="text-xs text-gray-500">= <span className="font-semibold text-rose-600">₹{((parseInt(item.nonVegGuests) || 0) * (parseFloat(item.nonVegPrice) || 0)).toLocaleString('en-IN')}</span></p>
                                          </div>
                                        </div>
                                      </div>
                                    )}

                                    {/* Food total */}
                                    {foodTotal > 0 && (
                                      <div className="flex items-center justify-between pt-2 border-t border-green-200">
                                        <span className="text-xs font-bold text-green-800 uppercase tracking-wider">Food Total</span>
                                        <span className="font-bold text-green-700 text-base">₹{foodTotal.toLocaleString('en-IN')}</span>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Totals preview */}
                      <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 space-y-2">
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-gray-600">Subtotal</span>
                          <span className="font-semibold">₹{invoiceSubtotal.toLocaleString('en-IN')}</span>
                        </div>
                        {/* Discount row */}
                        <div className="flex items-center justify-between gap-3">
                          <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer shrink-0">
                            <input type="checkbox" checked={invoiceForm.discountEnabled} onChange={e => setInvoiceForm({ ...invoiceForm, discountEnabled: e.target.checked, discount: e.target.checked ? invoiceForm.discount : '' })} className="w-4 h-4 accent-green-500" />
                            Discount (₹)
                          </label>
                          {invoiceForm.discountEnabled && (
                            <input
                              type="number"
                              min="0"
                              max={invoiceSubtotal}
                              value={invoiceForm.discount}
                              onChange={e => setInvoiceForm({ ...invoiceForm, discount: e.target.value })}
                              className="w-28 border border-gray-200 rounded-lg px-2 py-1 text-sm bg-white text-right"
                              placeholder="0"
                            />
                          )}
                          {invoiceDiscountAmt > 0 && (
                            <span className="text-sm font-semibold text-green-600 ml-auto">-₹{invoiceDiscountAmt.toLocaleString('en-IN')}</span>
                          )}
                        </div>
                        <div className="flex items-center justify-between">
                          <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
                            <input type="checkbox" checked={invoiceForm.gstEnabled} onChange={e => setInvoiceForm({ ...invoiceForm, gstEnabled: e.target.checked })} className="w-4 h-4 accent-amber-500" />
                            GST (18%)
                          </label>
                          <span className="text-sm font-semibold">₹{invoiceGstAmt.toLocaleString('en-IN')}</span>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-amber-200">
                          <span className="font-bold text-gray-900">Total</span>
                          <span className="font-bold text-amber-600 text-lg">₹{invoiceTotal.toLocaleString('en-IN')}</span>
                        </div>
                        {/* Amount Paid + Balance Due */}
                        <div className="mt-3 pt-3 border-t border-dashed border-amber-300 space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <label className="text-sm font-semibold text-gray-700 shrink-0">Amount Paid (₹)</label>
                            <input
                              type="number"
                              min="0"
                              max={invoiceTotal}
                              value={invoiceForm.amountPaid}
                              onChange={e => setInvoiceForm({ ...invoiceForm, amountPaid: e.target.value })}
                              className="w-32 border border-gray-200 rounded-lg px-2 py-1 text-sm bg-white text-right"
                              placeholder="0"
                            />
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            <span className="font-bold text-gray-900">Balance Due</span>
                            <span className={`font-bold text-lg ${invoiceBalanceDue <= 0 ? 'text-green-600' : 'text-rose-600'}`}>
                              ₹{Math.max(0, invoiceBalanceDue).toLocaleString('en-IN')}
                            </span>
                          </div>
                          {invoiceBalanceDue <= 0 && invoiceAmountPaid > 0 && (
                            <p className="text-xs text-green-600 font-semibold text-right">✓ Fully Paid</p>
                          )}
                        </div>
                      </div>

                      {/* Notes */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Notes <span className="text-gray-400 font-normal">(optional — shown on invoice)</span></label>
                        <textarea rows={2} value={invoiceForm.notes} onChange={e => setInvoiceForm({ ...invoiceForm, notes: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm resize-none" placeholder="Payment terms, thank you note, etc." />
                      </div>

                      <div className="flex gap-3">
                        <button type="submit" className="bg-gradient-to-r from-amber-500 to-rose-500 text-white px-6 py-2.5 rounded-xl text-sm font-semibold hover:opacity-90 transition-opacity">
                          {editingInvoice ? 'Update Invoice' : 'Create & Preview'}
                        </button>
                        <button type="button" onClick={() => { setShowInvoiceForm(false); setEditingInvoice(null); }} className="bg-gray-100 text-gray-700 px-6 py-2.5 rounded-xl text-sm font-semibold hover:bg-gray-200">
                          Cancel
                        </button>
                      </div>
                    </form>
                  </div>
              )}

              {/* Invoice list */}
              {invoices.length === 0 && !showInvoiceForm ? (
                <div className="text-center py-16 text-gray-400">
                  <Receipt className="w-12 h-12 mx-auto mb-3 opacity-30" />
                  <p className="text-sm">No invoices yet. Click &ldquo;New Invoice&rdquo; to create your first one.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {invoices.map((inv) => {
                    // Issued (or made from a quotation): final for ever — no edit, no delete, never back to draft (§12).
                    const locked = isInvoiceLocked({ status: String(inv.status), issuedAt: inv.issuedAt ?? null, quotationId: inv.quotationId ?? null, confirmationId: inv.confirmationId ?? null });
                    const statusColors: Record<string, string> = {
                      draft: 'bg-gray-100 text-gray-600',
                      sent: 'bg-blue-100 text-blue-700',
                      paid: 'bg-emerald-100 text-emerald-700',
                    };
                    return (
                      <div key={inv._id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                        <div className="flex items-start justify-between gap-3 flex-wrap">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap mb-1">
                              <span className="font-mono text-xs font-bold text-gray-500 bg-gray-100 px-2 py-0.5 rounded">{inv.invoiceNumber}</span>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${Number(inv.amountPaid) > 0 ? 'bg-amber-100 text-amber-700' : 'bg-violet-100 text-violet-700'}`}>{Number(inv.amountPaid) > 0 ? 'Invoice' : 'Quotation'}</span>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full capitalize ${statusColors[inv.status] || 'bg-gray-100 text-gray-500'}`}>{inv.status}</span>
                              <span className="text-xs text-gray-400">{new Date(inv.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                            </div>
                            <p className="font-semibold text-gray-900 text-sm">{inv.clientName}</p>
                            <p className="text-xs text-gray-500 mt-0.5">📞 {inv.clientPhone}{inv.clientCity ? ` · 📍 ${inv.clientCity}` : ''}</p>
                            {inv.eventDate && <p className="text-xs text-gray-500 mt-0.5">📅 {new Date(inv.eventDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}{inv.eventType ? ` — ${inv.eventType}` : ''}</p>}
                            <p className="text-xs text-gray-400 mt-1">{inv.items?.length} item{inv.items?.length !== 1 ? 's' : ''}</p>
                          </div>
                          <div className="flex flex-col items-end gap-2">
                            <p className="text-amber-600 font-bold text-lg">₹{inv.total?.toLocaleString('en-IN')}</p>
                            {(inv.amountPaid ?? 0) > 0 && (
                              <div className="text-right">
                                <p className="text-xs text-green-600 font-semibold">Paid: ₹{inv.amountPaid?.toLocaleString('en-IN')}</p>
                                {(inv.total - inv.amountPaid) > 0
                                  ? <p className="text-xs text-rose-600 font-bold">Due: ₹{(inv.total - inv.amountPaid).toLocaleString('en-IN')}</p>
                                  : <p className="text-xs text-green-600 font-bold">✓ Fully Paid</p>
                                }
                              </div>
                            )}
                            <div className="flex items-center gap-2">
                              <button onClick={() => setPreviewInvoice(inv)}
                                className="flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg hover:bg-amber-100 transition-colors">
                                <Eye className="w-3 h-3" /> Preview
                              </button>
                              {locked ? (
                                <span title="Issued invoices can never be changed or deleted. Use a credit note or a separate invoice." className="flex items-center gap-1 text-xs font-semibold text-gray-500 bg-gray-50 border border-gray-200 px-2.5 py-1 rounded-lg">
                                  <Lock className="w-3 h-3" /> Issued · locked
                                </span>
                              ) : (
                                <>
                                <button onClick={() => { setEditingInvoice(inv); setInvoiceForm({ clientName: inv.clientName, clientPhone: inv.clientPhone, clientEmail: inv.clientEmail || '', clientCity: inv.clientCity || '', eventDate: inv.eventDate || '', eventType: inv.eventType || '', notes: inv.notes || '', gstEnabled: inv.gstEnabled, discountEnabled: !!(inv.discount), discount: inv.discount ? String(inv.discount) : '', amountPaid: inv.amountPaid ? String(inv.amountPaid) : '' }); setInvoiceItems(inv.items?.map((it: AnyRecord) => ({ description: it.description, customDescription: '', vendorName: it.vendorName || '', amount: String(it.amount), quantity: String(it.quantity), isFood: false, foodType: 'veg' as const, vegGuests: '', vegPrice: '', nonVegGuests: '', nonVegPrice: '' })) || [{ ...EMPTY_INVOICE_ITEM }]); setShowInvoiceForm(true); }}
                                  className="p-1.5 text-blue-500 hover:bg-blue-50 rounded-lg transition-colors">
                                  <Edit className="w-4 h-4" />
                                </button>
                                <button onClick={async () => { if (!confirm('Delete this invoice?')) return; await send(`/api/invoices/${inv._id}`, 'DELETE'); fetchAll(); }}
                                  className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors">
                                  <Trash2 className="w-4 h-4" />
                                </button>
                                </>
                              )}
                            </div>
                            {/* Status update */}
                            <div className="flex gap-1.5">
                              {(['draft', 'sent', 'paid'] as const).filter(s => !(s === 'draft' && locked && inv.status !== 'draft')).map(s => (
                                <button key={s} onClick={async () => {
                                    if (s !== 'draft' && inv.status === 'draft' && !confirm(`Issue ${inv.invoiceNumber}? Once issued it is locked for ever: nobody can change or delete it.`)) return;
                                    await send(`/api/invoices/${inv._id}`, 'PUT', { status: s }); fetchAll();
                                  }}
                                  className={`text-xs px-2.5 py-1 rounded-full font-medium border transition-all capitalize ${inv.status === s ? 'border-amber-400 bg-amber-50 text-amber-700' : 'border-gray-200 text-gray-500 hover:border-amber-300'}`}>
                                  {s}
                                </button>
                              ))}
                            </div>
                            {locked && inv.status !== 'paid' && (
                              paidEdit?.id === inv._id ? (
                                <form className="flex items-center gap-1.5" onSubmit={async (ev) => {
                                  ev.preventDefault();
                                  if (!paidEdit) return;
                                  const amountPaid = Number(paidEdit.value.replace(/[,\s₹]/g, ''));
                                  if (!Number.isFinite(amountPaid)) return;
                                  if (await send(`/api/invoices/${inv._id}`, 'PUT', { amountPaid })) { setPaidEdit(null); fetchAll(); }
                                }}>
                                  <label className="text-xs text-gray-500" htmlFor={`paid-${inv._id}`}>Received so far ₹</label>
                                  <input id={`paid-${inv._id}`} inputMode="numeric" autoFocus value={paidEdit?.value ?? ''} onChange={(ev) => setPaidEdit({ id: inv._id, value: ev.target.value })}
                                    className="w-24 text-sm border border-gray-200 rounded-lg px-2 py-1" />
                                  <button type="submit" className="text-xs font-semibold text-white bg-amber-500 hover:bg-amber-600 px-2.5 py-1 rounded-lg">Save</button>
                                  <button type="button" onClick={() => setPaidEdit(null)} className="text-xs text-gray-500 px-1.5 py-1">Cancel</button>
                                </form>
                              ) : (
                                <button onClick={() => setPaidEdit({ id: inv._id, value: String(inv.amountPaid ?? 0) })}
                                  className="text-xs font-semibold text-amber-700 hover:underline">Record payment</button>
                              )
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

        </div>
      </main>

      {/* Invoice preview modal */}
      {previewInvoice && (
          <div id="invoice-modal-overlay" className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={e => { if (e.target === e.currentTarget) setPreviewInvoice(null); }}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-auto print:max-h-none print:overflow-visible print:shadow-none print:rounded-none">
              {/* Modal actions bar */}
              <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100 print:hidden">
                <p className="font-bold text-gray-800 text-sm flex items-center gap-2"><Receipt className="w-4 h-4 text-amber-500" /> {prevDocTitle} Preview</p>
                <div className="flex items-center gap-2">
                  <a href={`https://wa.me/${prevWaPhone}?text=${prevWaText}`} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-1.5 text-xs font-semibold bg-[#25D366] text-white px-3 py-1.5 rounded-lg hover:opacity-90 transition-all">
                    💬 Send WhatsApp
                  </a>
                  {prevInv?.clientEmail && (
                    <a href={`mailto:${prevInv.clientEmail}?subject=${prevMailSubject}&body=${prevMailBody}`}
                      className="flex items-center gap-1.5 text-xs font-semibold bg-blue-500 text-white px-3 py-1.5 rounded-lg hover:opacity-90 transition-all">
                      <Mail className="w-3.5 h-3.5" /> Send Email
                    </a>
                  )}
                  <button onClick={handlePrint}
                    className="flex items-center gap-1.5 text-xs font-semibold bg-gray-800 text-white px-3 py-1.5 rounded-lg hover:bg-gray-700 transition-all">
                    <Printer className="w-3.5 h-3.5" /> Print / PDF
                  </button>
                  <button onClick={() => setPreviewInvoice(null)} className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Invoice content */}
              <div id="invoice-print-area" className="p-8">
                {/* Header */}
                <div className="flex items-start justify-between mb-8">
                  <div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/logo.png" alt="ShaadiShopping" width={220} height={120} style={{ objectFit: 'contain' }} />
                  </div>
                  <div className="text-right">
                    <p className="text-2xl font-bold text-amber-600">{prevDocLabel}</p>
                    <p className="text-sm font-mono text-gray-600 mt-0.5">{prevInv?.invoiceNumber}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{prevInv ? new Date(prevInv.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : ''}</p>
                  </div>
                </div>

                {/* Divider */}
                <div className="h-px bg-gradient-to-r from-amber-400 to-rose-400 mb-6" />

                {/* Client info */}
                <div className="grid grid-cols-2 gap-6 mb-8">
                  <div>
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Bill To</p>
                    <p className="font-bold text-gray-900">{prevInv?.clientName}</p>
                    <p className="text-sm text-gray-600">{prevInv?.clientPhone}</p>
                    {prevInv?.clientEmail && <p className="text-sm text-gray-600">{prevInv.clientEmail}</p>}
                    {prevInv?.clientCity && <p className="text-sm text-gray-600">{prevInv.clientCity}</p>}
                  </div>
                  {(prevInv?.eventDate || prevInv?.eventType) && (
                    <div>
                      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Event Details</p>
                      {prevInv.eventType && <p className="font-semibold text-gray-900 capitalize">{prevInv.eventType}</p>}
                      {prevInv.eventDate && <p className="text-sm text-gray-600">{new Date(prevInv.eventDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p>}
                    </div>
                  )}
                </div>

                {/* Items table */}
                <table className="w-full mb-6 table-fixed">
                  <colgroup>
                    <col className="w-[32%]" />
                    <col className="w-[24%]" />
                    <col className="w-[8%]" />
                    <col className="w-[16%]" />
                    <col className="w-[20%]" />
                  </colgroup>
                  <thead>
                    <tr className="border-b-2 border-gray-200">
                      <th className="text-left text-xs font-bold text-gray-500 uppercase tracking-wider pb-2">Description</th>
                      <th className="text-left text-xs font-bold text-gray-500 uppercase tracking-wider pb-2">Vendor</th>
                      <th className="text-right text-xs font-bold text-gray-500 uppercase tracking-wider pb-2">Qty</th>
                      <th className="text-right text-xs font-bold text-gray-500 uppercase tracking-wider pb-2">Rate</th>
                      <th className="text-right text-xs font-bold text-gray-500 uppercase tracking-wider pb-2">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(prevInv?.items || []).map((it: AnyRecord, i: number) => (
                      <tr key={i} className="border-b border-gray-100">
                        <td className="py-3 text-sm font-medium text-gray-900 break-words">{it.description}</td>
                        <td className="py-3 text-sm text-gray-500 break-words">{it.vendorName || '—'}</td>
                        <td className="py-3 text-sm text-gray-700 text-right whitespace-nowrap">{it.quantity}</td>
                        <td className="py-3 text-sm text-gray-700 text-right whitespace-nowrap">₹{it.amount?.toLocaleString('en-IN')}</td>
                        <td className="py-3 text-sm font-semibold text-gray-900 text-right">₹{(it.amount * it.quantity).toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                    {/* These standalone invoices are always Shaadi Shopping's own: its planning & coordination is included, never a
                        price and never in the totals (lib/planning/ssPlanning.ts). */}
                    <tr className="border-b border-gray-100">
                      <td className="py-3 text-sm font-medium text-gray-900 break-words">{SS_PLANNING.service}</td>
                      <td className="py-3 text-sm text-gray-500 break-words">{SS_PLANNING.provider}</td>
                      <td className="py-3 text-sm text-gray-700 text-right whitespace-nowrap">—</td>
                      <td className="py-3 text-sm text-gray-700 text-right whitespace-nowrap">—</td>
                      <td className="py-3 text-sm font-semibold text-emerald-700 text-right italic">{SS_PLANNING.included}</td>
                    </tr>
                  </tbody>
                </table>

                {/* Totals */}
                <div className="flex justify-end">
                  <div className="w-full sm:w-64 space-y-2">
                    <div className="flex justify-between text-sm text-gray-600">
                      <span>Subtotal</span>
                      <span>₹{prevInv?.subtotal?.toLocaleString('en-IN')}</span>
                    </div>
                    {(prevInv?.discount ?? 0) > 0 && (
                      <div className="flex justify-between text-sm text-green-600">
                        <span>Discount</span>
                        <span>-₹{prevInv?.discount?.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                    {(prevInv?.gstAmount ?? 0) > 0 && (
                      <div className="flex justify-between text-sm text-gray-600">
                        <span>GST (18%)</span>
                        <span>₹{prevInv?.gstAmount?.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-base border-t border-gray-200 pt-2">
                      <span>Total</span>
                      <span className="text-amber-600">₹{prevInv?.total?.toLocaleString('en-IN')}</span>
                    </div>
                    {(prevInv?.amountPaid ?? 0) > 0 && (
                      <>
                        <div className="flex justify-between text-sm text-gray-600 border-t border-dashed border-gray-200 pt-2 mt-1">
                          <span>Amount Paid</span>
                          <span className="text-green-600 font-semibold">₹{prevInv?.amountPaid?.toLocaleString('en-IN')}</span>
                        </div>
                        <div className="flex justify-between font-bold text-base pt-1">
                          <span>Balance Due</span>
                          <span className={prevInv?.total - prevInv?.amountPaid <= 0 ? 'text-green-600' : 'text-rose-600'}>
                            ₹{Math.max(0, (prevInv?.total ?? 0) - (prevInv?.amountPaid ?? 0)).toLocaleString('en-IN')}
                          </span>
                        </div>
                        {(prevInv?.total - prevInv?.amountPaid) <= 0 && (
                          <p className="text-xs text-green-600 font-bold text-right">✓ PAID IN FULL</p>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Notes */}
                {prevInv?.notes && (
                  <div className="mt-6 p-4 bg-gray-50 rounded-xl border border-gray-100">
                    <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">Notes</p>
                    <p className="text-sm text-gray-600">{prevInv.notes}</p>
                  </div>
                )}

                {/* Signature & Stamp */}
                <div className="mt-10 grid grid-cols-2 gap-8">
                  <div>
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-10">Client Signature</p>
                    <div className="border-b border-dashed border-gray-300 mb-1" />
                    <p className="text-[10px] text-gray-400">Signature &amp; Date</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Authorised Signatory</p>
                    <div className="w-24 h-24 border border-dashed border-gray-300 rounded-lg ml-auto flex items-center justify-center">
                      <p className="text-[10px] text-gray-300 text-center">Stamp &amp;<br />Signature</p>
                    </div>
                  </div>
                </div>

                {/* Footer */}
                <div className="mt-8 pt-4 border-t border-gray-100 text-center">
                  <p className="text-xs text-gray-400">Thank you for choosing ShaadiShopping · Making your special day truly memorable 🎊</p>
                </div>
              </div>
            </div>
          </div>
      )}
    </div>
  );
}
