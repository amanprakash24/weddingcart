'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { withoutPastYear } from '@/lib/site/title';
import { Clock, ArrowRight, BookOpen, ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react';

export interface BlogListItem {
  _id: string;
  title: string;
  slug: string;
  excerpt: string;
  coverImage: string;
  author: string;
  category: string;
  publishedAt: string | null;
  readTime: number;
}

const CATEGORIES = [
  'All', 'Wedding Tips', 'Venue Guides', 'Bridal Fashion',
  'Real Weddings', 'Budget Planning', 'Traditions & Culture',
  'Destination Weddings', 'Food & Catering', 'Décor & Flowers', 'Photography',
];


const VENDOR_OPTIONS = [
  { label: 'Wedding Venues',          slug: 'venue' },
  { label: 'Bridal Makeup Artists',   slug: 'makeup' },
  { label: 'Mehndi Artists',          slug: 'mehndi' },
  { label: 'Wedding Decorators',      slug: 'decorator' },
  { label: 'Wedding Photographers',   slug: 'photo-video' },
  { label: 'Wedding Caterers',        slug: 'catering' },
  { label: 'Wedding DJ',              slug: 'dj' },
  { label: 'Wedding Band & Music',    slug: 'band' },
  { label: 'Wedding Planners',        slug: 'planning' },
  { label: 'Wedding Invitations',     slug: 'invitations' },
  { label: 'Bridal Lehenga',         slug: 'bridal-lehenga' },
  { label: 'Bridal Jewellery',       slug: 'bridal-jewellery' },
  { label: 'Sherwani & Groom Wear',  slug: 'sherwani' },
  { label: 'Wedding Transport',       slug: 'transport' },
  { label: 'Wedding Gifts',          slug: 'gifts' },
];

function formatDate(d: string | null) {
  if (!d) return '';
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
}

/* ── Gold ornamental divider ─────────────────────────────── */
function GoldDivider() {
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 h-px bg-gradient-to-r from-transparent to-[#C5A46D]/50" />
      <span className="text-[#C5A46D] text-[10px] tracking-[0.3em]">✦</span>
      <div className="flex-1 h-px bg-gradient-to-l from-transparent to-[#C5A46D]/50" />
    </div>
  );
}

/* ── Skeleton ─────────────────────────────────────────────── */
function Skeleton() {
  return (
    <div className="bg-[#FFFCF7] rounded-2xl overflow-hidden border border-[#E8D4A0]/30 animate-pulse">
      <div className="aspect-[16/10] bg-[#E8D4A0]/30" />
      <div className="p-6 space-y-3">
        <div className="h-2.5 bg-[#E8D4A0]/40 rounded w-1/4" />
        <div className="h-5 bg-[#E8D4A0]/50 rounded w-4/5" />
        <div className="h-3.5 bg-[#E8D4A0]/30 rounded w-full" />
        <div className="h-3.5 bg-[#E8D4A0]/30 rounded w-3/4" />
      </div>
    </div>
  );
}

/* ── Featured (split editorial layout) ──────────────────── */
function FeaturedCard({ blog }: { blog: BlogListItem }) {
  return (
    <Link
      href={`/blog/${blog.slug}`}
      className="group block rounded-3xl overflow-hidden shadow-[0_24px_80px_rgba(28,10,18,0.3)] hover:shadow-[0_36px_100px_rgba(28,10,18,0.45)] transition-all duration-700"
    >
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr]" style={{ minHeight: '400px' }}>

        {/* ── Left: dark content panel ── */}
        <div
          className="relative flex flex-col justify-between px-8 sm:px-12 py-10 sm:py-12"
          style={{ background: 'linear-gradient(145deg, #0C0408 0%, #1C0A12 60%, #2D0B1F 100%)' }}
        >
          {/* Subtle dot grid */}
          <div
            className="absolute inset-0 opacity-[0.03] pointer-events-none"
            style={{ backgroundImage: 'radial-gradient(circle, #C5A46D 1px, transparent 1px)', backgroundSize: '24px 24px' }}
          />
          {/* Ambient rose glow */}
          <div className="absolute bottom-0 right-0 w-56 h-56 bg-[#8B1A4A]/15 rounded-full blur-[70px] pointer-events-none" />

          <div className="relative z-10">
            {/* Featured + category badges */}
            <div className="flex items-center gap-3 mb-6">
              <span className="bg-[#C5A46D] text-[#1C0A12] text-[10px] font-bold uppercase tracking-[0.22em] px-3 py-1.5 rounded-full">
                Featured
              </span>
              <span className="text-[#C5A46D]/60 text-[11px] font-semibold uppercase tracking-[0.18em]">
                {blog.category}
              </span>
            </div>

            {/* Title */}
            <h2
              className="font-bold text-[#FFFCF7] leading-[1.18] mb-5 group-hover:text-[#E8D4A0] transition-colors duration-400"
              style={{
                fontFamily: 'var(--font-playfair), serif',
                fontSize: 'clamp(1.45rem, 3vw, 2.15rem)',
              }}
            >
              {withoutPastYear(blog.title)}
            </h2>

            {/* Gold rule */}
            <div className="flex items-center gap-3 mb-5">
              <div className="h-px w-8 bg-[#C5A46D]/60" />
              <span className="text-[#C5A46D]/50 text-[9px] tracking-[0.3em]">✦</span>
              <div className="flex-1 h-px bg-[#C5A46D]/20" />
            </div>

            {/* Excerpt */}
            {blog.excerpt && (
              <p className="text-[#9B8B7D] text-[13.5px] leading-relaxed line-clamp-3 mb-7">
                {blog.excerpt}
              </p>
            )}
          </div>

          {/* Bottom: meta + CTA */}
          <div className="relative z-10">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#6B5B4D] mb-6">
              <span className="text-[#9B8B7D] font-semibold">{blog.author}</span>
              <span className="w-1 h-1 rounded-full bg-[#C5A46D]/40 flex-shrink-0" />
              {blog.publishedAt && <span>{formatDate(blog.publishedAt)}</span>}
              <span className="w-1 h-1 rounded-full bg-[#C5A46D]/40 flex-shrink-0" />
              <span className="flex items-center gap-1 text-[#6B5B4D]">
                <Clock className="w-3 h-3 text-[#C5A46D]" /> {blog.readTime} min read
              </span>
            </div>

            <span
              className="inline-flex items-center gap-2.5 text-[#C5A46D] text-sm font-semibold tracking-wide group-hover:gap-4 transition-all duration-300"
            >
              Read Story <ArrowRight className="w-4 h-4" />
            </span>
          </div>

          {/* Gold left-edge accent */}
          <div className="absolute top-6 left-0 w-0.5 h-16 bg-gradient-to-b from-transparent via-[#C5A46D]/60 to-transparent" />
        </div>

        {/* ── Right: image panel ── */}
        <div className="relative overflow-hidden" style={{ minHeight: '280px' }}>
          {blog.coverImage ? (
            <Image
              src={blog.coverImage}
              alt={blog.title}
              fill
              sizes="(max-width: 1024px) 100vw, 50vw"
              className="object-cover scale-[1.02] group-hover:scale-[1.07] transition-transform duration-[1400ms] ease-out"
              priority
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#2D0B1F] to-[#1C0A12]" />
          )}
          {/* Left fade to blend with dark content panel */}
          <div className="absolute inset-0 bg-gradient-to-r from-[#0C0408]/70 via-[#0C0408]/10 to-transparent" />
          {/* Bottom scrim */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0C0408]/40 via-transparent to-transparent" />
          {/* Gold border on hover */}
          <div className="absolute inset-0 border border-[#C5A46D]/0 group-hover:border-[#C5A46D]/20 transition-colors duration-500 pointer-events-none" />
        </div>

      </div>
    </Link>
  );
}

/* ── Blog card ───────────────────────────────────────────── */
function BlogCard({ blog }: { blog: BlogListItem }) {
  return (
    <Link
      href={`/blog/${blog.slug}`}
      className="group flex flex-col bg-[#FFFCF7] rounded-2xl overflow-hidden
        border border-[#E8D4A0]/40
        shadow-[0_4px_24px_rgba(197,164,109,0.07)]
        hover:shadow-[0_12px_48px_rgba(197,164,109,0.18)]
        hover:border-[#C5A46D]/50
        hover:-translate-y-1.5
        transition-all duration-400"
    >
      {/* Image */}
      <div className="relative aspect-[16/10] overflow-hidden bg-gradient-to-br from-[#F5E9D0] to-[#EFE4D2]">
        {blog.coverImage ? (
          <Image
            src={blog.coverImage}
            alt={blog.title}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="object-cover group-hover:scale-[1.06] transition-transform duration-700"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#1C0A12] to-[#3D1428]">
            <BookOpen className="w-10 h-10 text-[#C5A46D]/40" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#1C0A12]/30 via-transparent to-transparent" />
      </div>

      {/* Content */}
      <div className="flex flex-col flex-1 p-6">
        {/* Category */}
        <div className="flex items-center gap-2 mb-3">
          <span className="w-1.5 h-1.5 rounded-full bg-[#C5A46D] flex-shrink-0" />
          <span className="text-[#C5A46D] text-[10px] font-bold uppercase tracking-[0.18em]">{blog.category}</span>
        </div>

        <h3 className="font-playfair font-bold text-[#1C0A12] text-[15px] leading-snug mb-3 line-clamp-2 group-hover:text-[#8B1A4A] transition-colors duration-200 flex-1">
          {withoutPastYear(blog.title)}
        </h3>

        {blog.excerpt && (
          <p className="text-[#6B5B4D] text-[12.5px] leading-relaxed mb-4 line-clamp-2">{blog.excerpt}</p>
        )}

        {/* Meta */}
        <div className="flex items-center gap-2 text-[11px] text-[#9B8B7D] pt-4 border-t border-[#E8D4A0]/50 mt-auto">
          <span className="font-medium text-[#6B5B4D] truncate max-w-[90px]">{blog.author}</span>
          <span className="w-1 h-1 rounded-full bg-[#C5A46D]/50 flex-shrink-0" />
          {blog.publishedAt && <span className="truncate">{formatDate(blog.publishedAt)}</span>}
          <span className="w-1 h-1 rounded-full bg-[#C5A46D]/50 flex-shrink-0" />
          <span className="flex items-center gap-1 flex-shrink-0">
            <Clock className="w-3 h-3 text-[#C5A46D]" /> {blog.readTime} min
          </span>
        </div>
      </div>
    </Link>
  );
}

/* ── Vendor search widget ─────────────────────────────────── */
function VendorSearchWidget() {
  const router = useRouter();
  const [selected, setSelected] = useState('venue');

  return (
    <section className="my-20">
      <div
        className="relative rounded-3xl overflow-hidden px-6 sm:px-16 py-14 text-center"
        style={{ background: 'linear-gradient(135deg, #1C0A12 0%, #2D0B1F 50%, #1C0A12 100%)' }}
      >
        {/* Dot grid pattern */}
        <div
          className="absolute inset-0 opacity-[0.04] pointer-events-none"
          style={{ backgroundImage: 'radial-gradient(circle, #C5A46D 1px, transparent 1px)', backgroundSize: '28px 28px' }}
        />
        {/* Gold glow blobs */}
        <div className="absolute top-0 right-0 w-72 h-72 bg-[#C5A46D]/8 rounded-full blur-[80px] pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-56 h-56 bg-[#8B1A4A]/15 rounded-full blur-[60px] pointer-events-none" />

        <div className="relative z-10">
          <GoldDivider />

          <div className="mt-8 mb-3">
            <p className="text-[#C5A46D] text-[11px] font-bold uppercase tracking-[0.3em] mb-4">Discover</p>
            <h2 className="font-playfair text-2xl sm:text-3xl lg:text-4xl font-bold text-[#E8D4A0] leading-snug">
              Find the Best Wedding Vendors<br className="hidden sm:block" />
              <span className="italic text-[#C5A46D]"> with Trusted Reviews</span>
            </h2>
            <p className="text-[#9B8B7D] text-sm mt-3">
              Verified vendors in Patna · One dedicated Wedding Expert · Completely free
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-6 my-10">
            <span className="text-[#E8D4A0]/60 font-medium text-base whitespace-nowrap">I am looking for</span>
            <div className="relative">
              <select
                value={selected}
                onChange={e => setSelected(e.target.value)}
                className="appearance-none bg-transparent border-0 border-b border-[#C5A46D]/50 focus:border-[#C5A46D] outline-none text-[#E8D4A0] font-semibold text-base pb-2 pr-8 pl-1 cursor-pointer transition-colors min-w-[240px]"
                style={{ colorScheme: 'dark' }}
              >
                {VENDOR_OPTIONS.map(opt => (
                  <option key={opt.slug} value={opt.slug} className="bg-[#1C0A12] text-[#E8D4A0]">{opt.label}</option>
                ))}
              </select>
              <ChevronDown className="absolute right-0 bottom-2.5 w-4 h-4 text-[#C5A46D] pointer-events-none" />
            </div>
          </div>

          <button
            onClick={() => router.push(`/categories/${selected}`)}
            className="inline-flex items-center gap-2.5 font-bold px-12 py-4 rounded-full text-[#1C0A12] text-sm tracking-wide transition-all duration-300 hover:scale-105 hover:shadow-[0_8px_40px_rgba(197,164,109,0.4)]"
            style={{ background: 'linear-gradient(135deg, #C5A46D, #E8D4A0, #C5A46D)' }}
          >
            Search Vendors <ArrowRight className="w-4 h-4" />
          </button>

          <div className="mt-8">
            <GoldDivider />
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── Browse our Guides ───────────────────────────────────── */
const GUIDE_CARDS = [
  {
    title: 'Décor',
    subtitle: 'GUIDE',
    category: 'Décor & Flowers',
    image: '/guide-decor.jpg',
    accent: '#C5A46D',
  },
  {
    title: 'Bridal',
    subtitle: 'FASHION',
    category: 'Bridal Fashion',
    image: '/guide-bridal.jpg',
    accent: '#E8D4A0',
  },
  {
    title: 'Photo',
    subtitle: 'GRAPHY',
    category: 'Photography',
    image: '/guide-photography.jpg',
    accent: '#C5A46D',
  },
  {
    title: 'Venue',
    subtitle: 'GUIDES',
    category: 'Venue Guides',
    image: '/guide-venue.jpg',
    accent: '#E8D4A0',
  },
];

function BrowseGuides({ onSelect }: { onSelect: (cat: string) => void }) {
  return (
    <section className="mb-16">
      {/* Section heading */}
      <div className="text-center mb-10">
        <GoldDivider />
        <div className="mt-7 mb-1">
          <p className="text-[#C5A46D] text-[11px] font-bold uppercase tracking-[0.28em] mb-2">Explore</p>
          <h2
            className="text-3xl sm:text-4xl font-bold text-[#1C0A12]"
            style={{ fontFamily: 'var(--font-playfair), serif' }}
          >
            Browse our Guides
          </h2>
        </div>
      </div>

      {/* 4-card grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        {GUIDE_CARDS.map(card => (
          <button
            key={card.category}
            onClick={() => onSelect(card.category)}
            className="group relative rounded-2xl overflow-hidden cursor-pointer text-left focus:outline-none"
            style={{ aspectRatio: '3 / 4' }}
          >
            {/* Background image */}
            <Image
              src={card.image}
              alt={card.title}
              fill
              sizes="(max-width: 1024px) 50vw, 25vw"
              className="object-cover scale-100 group-hover:scale-110 transition-transform duration-[1200ms] ease-out"
            />

            {/* Dark cinematic overlay */}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0C0408]/90 via-[#0C0408]/40 to-[#0C0408]/20 group-hover:from-[#0C0408]/80 transition-all duration-500" />

            {/* Gold inset frame */}
            <div
              className="absolute inset-3 rounded-xl border transition-all duration-500 pointer-events-none z-10"
              style={{ borderColor: `${card.accent}35` }}
            />
            <div
              className="absolute inset-3 rounded-xl border opacity-0 group-hover:opacity-100 transition-all duration-500 pointer-events-none z-10"
              style={{ borderColor: `${card.accent}80` }}
            />

            {/* Text content — centered */}
            <div className="absolute inset-0 flex flex-col items-center justify-center z-20 px-4">
              {/* Ornament */}
              <span
                className="text-[10px] tracking-[0.3em] mb-5 opacity-60 group-hover:opacity-100 transition-opacity duration-300"
                style={{ color: card.accent }}
              >
                ✦
              </span>

              {/* Main title */}
              <h3
                className="text-3xl sm:text-4xl font-bold italic leading-none mb-1 text-center"
                style={{
                  fontFamily: 'var(--font-playfair), serif',
                  color: '#FFFCF7',
                  textShadow: '0 2px 24px rgba(0,0,0,0.7)',
                }}
              >
                {card.title}
              </h3>

              {/* Subtitle */}
              <p
                className="text-[11px] sm:text-xs font-bold uppercase tracking-[0.3em] mb-8"
                style={{ color: `${card.accent}CC`, textShadow: '0 1px 8px rgba(0,0,0,0.6)' }}
              >
                {card.subtitle}
              </p>

              {/* Explore */}
              <span
                className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.3em] transition-all duration-300"
                style={{
                  color: card.accent,
                  borderBottom: `1px solid ${card.accent}70`,
                  paddingBottom: '2px',
                  textShadow: '0 1px 8px rgba(0,0,0,0.5)',
                }}
              >
                EXPLORE
              </span>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}

const CATEGORY_MEDIA: Record<string, { src: string; type: 'image' | 'video' }> = {
  'Wedding Tips':         { src: '/cat-wedding-tips.jpg',    type: 'image' },
  'Venue Guides':         { src: '/cat-venue-guides.jpg',    type: 'image' },
  'Bridal Fashion':       { src: '/cat-bridal-fashion.jpg',  type: 'image' },
  'Real Weddings':        { src: '/cat-real-weddings.jpg',   type: 'image' },
  'Budget Planning':      { src: '/cat-budget-planning.jpg',  type: 'image' },
  'Traditions & Culture': { src: '/cat-traditions.jpg',      type: 'image' },
  'Destination Weddings': { src: '/cat-destination.jpg',     type: 'image' },
  'Food & Catering':      { src: '/cat-food-catering.jpg',   type: 'image' },
  'Décor & Flowers':      { src: '/cat-decor-flowers.jpg',   type: 'image' },
  'Photography':          { src: '/cat-photography.jpg',     type: 'image' },
};

/* ── Browse by Category ───────────────────────────────────── */
function BrowseByCategory({ onSelect }: { onSelect: (cat: string) => void }) {
  return (
    <section className="mt-4 mb-4">
      <div className="text-center mb-10">
        <GoldDivider />
        <div className="mt-6">
          <p className="text-[#C5A46D] text-[11px] font-bold uppercase tracking-[0.25em] mb-2">Explore</p>
          <h2 className="font-playfair text-2xl sm:text-3xl font-bold text-[#1C0A12]">Browse by Category</h2>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-5">
        {CATEGORIES.filter(c => c !== 'All').map((cat, idx) => {
          const media = CATEGORY_MEDIA[cat];
          const num = String(idx + 1).padStart(2, '0');
          return (
            <button
              key={cat}
              onClick={() => onSelect(cat)}
              className="group flex flex-col cursor-pointer focus:outline-none"
            >
              {/* Photo card */}
              <div
                className="relative w-full rounded-2xl overflow-hidden transition-all duration-500
                  shadow-[0_6px_28px_rgba(0,0,0,0.13)]
                  group-hover:shadow-[0_16px_48px_rgba(197,164,109,0.22)]
                  group-hover:-translate-y-1.5"
                style={{
                  aspectRatio: '3 / 4',
                  border: '1px solid rgba(197,164,109,0.22)',
                }}
              >
                <Image
                  src={media?.src ?? ''}
                  alt={cat}
                  fill
                  sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
                  className="object-cover scale-100 group-hover:scale-[1.07] transition-transform duration-[1100ms] ease-out"
                />

                {/* Frosted label bar at bottom */}
                <div
                  className="absolute bottom-0 left-0 right-0 px-3 pt-5 pb-3 flex flex-col items-center"
                  style={{
                    background: 'linear-gradient(to top, rgba(12,4,8,0.82) 60%, transparent)',
                  }}
                >
                  <p
                    className="text-[#FFFCF7] font-bold italic leading-tight text-center transition-colors duration-300 group-hover:text-[#E8D4A0]"
                    style={{
                      fontFamily: 'var(--font-playfair), serif',
                      fontSize: 'clamp(0.9rem, 1.9vw, 1.15rem)',
                      textShadow: '0 1px 8px rgba(0,0,0,0.6)',
                    }}
                  >
                    {cat}
                  </p>
                  <span
                    className="mt-1.5 text-[8px] font-bold uppercase tracking-[0.3em] text-[#C5A46D]/80 group-hover:text-[#C5A46D] transition-colors duration-300"
                  >
                    EXPLORE
                  </span>
                </div>

                {/* Gold corner accents */}
                <div className="absolute top-2.5 left-2.5 w-4 h-4 border-t border-l border-[#C5A46D]/0 group-hover:border-[#C5A46D]/60 transition-colors duration-500 pointer-events-none rounded-tl-sm" />
                <div className="absolute top-2.5 right-2.5 w-4 h-4 border-t border-r border-[#C5A46D]/0 group-hover:border-[#C5A46D]/60 transition-colors duration-500 pointer-events-none rounded-tr-sm" />
                <div className="absolute bottom-2.5 left-2.5 w-4 h-4 border-b border-l border-[#C5A46D]/0 group-hover:border-[#C5A46D]/60 transition-colors duration-500 pointer-events-none rounded-bl-sm" />
                <div className="absolute bottom-2.5 right-2.5 w-4 h-4 border-b border-r border-[#C5A46D]/0 group-hover:border-[#C5A46D]/60 transition-colors duration-500 pointer-events-none rounded-br-sm" />
              </div>

              {/* Number below */}
              <p className="text-center mt-2.5 text-[10px] font-bold tracking-[0.25em] text-[#C5A46D]/50 group-hover:text-[#C5A46D] transition-colors duration-300">
                {num}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ── Main component ───────────────────────────────────────── */
interface BlogListProps { first: { blogs: BlogListItem[]; pages: number } | null }

// ?category= and ?page= are read only in the browser; app/blog/page.tsx shows the first page of BlogListView meanwhile, so the posts are
// in the page's HTML for search engines and AI assistants.
export default function BlogListClient({ first }: BlogListProps) {
  const searchParams = useSearchParams();
  const category = searchParams.get('category') ?? 'All';
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1') || 1);
  return <BlogListView category={category} page={page} initial={category === 'All' && page === 1 ? first : null} />;
}

export function BlogListView({ category = 'All', page = 1, initial }: { category?: string; page?: number; initial: BlogListProps['first'] }) {
  const router = useRouter();

  const [blogs, setBlogs] = useState<BlogListItem[]>(initial?.blogs ?? []);
  const [pages, setPages] = useState(initial?.pages ?? 1);
  const [loading, setLoading] = useState(!initial);

  useEffect(() => {
    const cat = category === 'All' ? '' : category;
    fetch(`/api/blogs?category=${encodeURIComponent(cat)}&page=${page}&limit=9`)
      .then(r => r.json())
      .then(data => {
        setBlogs(data.blogs ?? []);
        setPages(data.pages ?? 1);
      })
      .finally(() => setLoading(false));
  }, [category, page]);

  const setFilter = (cat: string) => {
    const params = new URLSearchParams();
    if (cat !== 'All') params.set('category', cat);
    router.push(`/blog?${params.toString()}`);
  };

  const setPage = (p: number) => {
    const params = new URLSearchParams();
    if (category !== 'All') params.set('category', category);
    params.set('page', String(p));
    router.push(`/blog?${params.toString()}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const [featured, ...rest] = blogs;

  return (
    <div className="min-h-screen bg-[#FFFCF7]">

      {/* ── CINEMATIC HERO ─────────────────────────────────── */}
      <section
        className="relative overflow-hidden pt-28 pb-20"
        style={{ background: 'linear-gradient(160deg, #0C0408 0%, #1C0A12 45%, #2D0B1F 100%)' }}
      >
        {/* Dot pattern */}
        <div
          className="absolute inset-0 opacity-[0.035] pointer-events-none"
          style={{ backgroundImage: 'radial-gradient(circle, #C5A46D 1px, transparent 1px)', backgroundSize: '32px 32px' }}
        />
        {/* Ambient blobs */}
        <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-[#8B1A4A]/20 rounded-full blur-[120px] pointer-events-none" />
        <div className="absolute bottom-0 left-1/3 w-[300px] h-[300px] bg-[#C5A46D]/8 rounded-full blur-[80px] pointer-events-none" />

        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          {/* Label */}
          <div className="flex items-center gap-3 mb-7">
            <div className="h-px w-10 bg-[#C5A46D]" />
            <span className="text-[#C5A46D] text-[11px] font-bold uppercase tracking-[0.28em]">ShaadiShopping Journal</span>
          </div>

          {/* Heading */}
          <h1 className="font-playfair font-bold text-[#FFFCF7] leading-[1.08] mb-6">
            <span className="block text-5xl sm:text-6xl lg:text-7xl">Wedding</span>
            <span
              className="block text-5xl sm:text-6xl lg:text-7xl italic"
              style={{ WebkitTextStroke: '1px #C5A46D', color: 'transparent' }}
            >
              Stories
            </span>
            <span className="block text-5xl sm:text-6xl lg:text-7xl">&amp; Inspiration</span>
          </h1>

          <p className="text-[#9B8B7D] text-base max-w-md leading-relaxed mb-10">
            Guides to venues, costs, customs and dates for families planning a wedding in Patna and across Bihar.
          </p>

        </div>

        {/* Bottom fade */}
        <div className="absolute bottom-0 inset-x-0 h-12 bg-gradient-to-t from-[#FFFCF7] to-transparent pointer-events-none" />
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">

        {/* ── Category filter ─────────────────────────────── */}
        <div className="flex flex-wrap gap-2 mb-10">
          {CATEGORIES.map(cat => {
            const active = category === cat;
            return (
              <button
                key={cat}
                onClick={() => setFilter(cat)}
                className={`px-4 py-1.5 rounded-full text-[12.5px] font-semibold transition-all duration-200 ${
                  active
                    ? 'bg-[#1C0A12] text-[#C5A46D] border border-[#C5A46D]/40 shadow-[0_2px_12px_rgba(28,10,18,0.2)]'
                    : 'bg-white border border-[#E8D4A0]/60 text-[#6B5B4D] hover:border-[#C5A46D]/50 hover:text-[#8B1A4A] hover:bg-[#FFFCF7]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {/* ── Content ─────────────────────────────────────── */}
        {loading ? (
          <div className="space-y-8">
            <div
              className="rounded-3xl overflow-hidden animate-pulse"
              style={{ background: 'linear-gradient(135deg, #1C0A12, #2D0B1F)' }}
            >
              <div className="aspect-[21/9] opacity-20 bg-[#C5A46D]" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} />)}
            </div>
          </div>
        ) : blogs.length === 0 ? (
          <div className="text-center py-32">
            <BookOpen className="w-14 h-14 text-[#C5A46D]/30 mx-auto mb-5" />
            <h3 className="font-playfair text-xl font-bold text-[#1C0A12] mb-2">No posts yet</h3>
            <p className="text-[#9B8B7D] text-sm">
              {category !== 'All' ? `No posts in "${category}" yet.` : 'Check back soon for wedding inspiration.'}
            </p>
            {category !== 'All' && (
              <button onClick={() => setFilter('All')} className="mt-5 text-sm text-[#C5A46D] font-semibold hover:underline underline-offset-2">
                Browse all posts →
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Featured */}
            {page === 1 && featured && (
              <div className="mb-10">
                <FeaturedCard blog={featured} />
              </div>
            )}

            {/* Grid */}
            {rest.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-10">
                {(page === 1 ? rest : blogs).map(blog => (
                  <BlogCard key={blog._id} blog={blog} />
                ))}
              </div>
            )}

            {/* Pagination */}
            {pages > 1 && (
              <div className="flex items-center justify-center gap-3 py-4">
                <button
                  onClick={() => setPage(page - 1)}
                  disabled={page === 1}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-white border border-[#E8D4A0]/60 text-[#6B5B4D] text-sm font-semibold hover:border-[#C5A46D]/60 hover:text-[#8B1A4A] disabled:opacity-30 transition-all"
                >
                  <ChevronLeft className="w-4 h-4" /> Previous
                </button>
                <span className="px-4 text-sm text-[#9B8B7D]">
                  {page} / {pages}
                </span>
                <button
                  onClick={() => setPage(page + 1)}
                  disabled={page === pages}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-white border border-[#E8D4A0]/60 text-[#6B5B4D] text-sm font-semibold hover:border-[#C5A46D]/60 hover:text-[#8B1A4A] disabled:opacity-30 transition-all"
                >
                  Next <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </>
        )}

        {/* Vendor search */}
        {!loading && <VendorSearchWidget />}

        {/* Browse our Guides + Browse by Category */}
        {category === 'All' && !loading && (
          <>
            <BrowseGuides onSelect={setFilter} />
            <BrowseByCategory onSelect={setFilter} />
          </>
        )}
      </div>
    </div>
  );
}
