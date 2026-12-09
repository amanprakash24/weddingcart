'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useViewer, VIEWER_Z_INDEX } from '@/components/ui/useViewer';
import s from './venue.module.css';

// The venue's photos as a curved strip (the middle faces you, the ends turn in, like a curved screen), a full-screen viewer
// that shows one whole photo at a time (previous / next, arrow keys, swipe on a phone, thumbnails to jump), and the tour
// video when the venue has one. The photos at the top of the page open the same viewer (OpenVenuePhoto).
const ANGLES = [-26, -13, 0, 13, 26];
export const OPEN_VENUE_PHOTO = 'venue-photo:open';

export default function VenueGallery({ name, photos, video }: { name: string; photos: string[]; video: string | null }) {
  const [open, setOpen] = useState<'photos' | 'video' | null>(null);
  const [index, setIndex] = useState(0);
  const touchX = useRef<number | null>(null);
  const strip = photos.slice(0, 5);
  const angles = strip.length === 5 ? ANGLES : strip.map((_, i) => (i - (strip.length - 1) / 2) * 13);
  const count = photos.length;

  useViewer(open !== null, () => setOpen(null));

  const show = (i: number) => { setIndex(i); setOpen('photos'); };
  const go = (step: number) => setIndex((i) => (i + step + count) % count);

  // The hero photos (rendered on the server) ask for the viewer through a window event.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const i = Number((e as CustomEvent<number>).detail) || 0;
      if (count > 0) { setIndex(Math.min(Math.max(i, 0), count - 1)); setOpen('photos'); }
    };
    window.addEventListener(OPEN_VENUE_PHOTO, onOpen);
    return () => window.removeEventListener(OPEN_VENUE_PHOTO, onOpen);
  }, [count]);

  // keep the current photo's thumbnail in view (the row scrolls sideways on a phone)
  useEffect(() => {
    if (open === 'photos') document.querySelector('[data-viewer-thumb="on"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [open, index]);

  useEffect(() => {
    if (open !== 'photos' || count < 2) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setIndex((i) => (i + 1) % count);
      if (e.key === 'ArrowLeft') setIndex((i) => (i - 1 + count) % count);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, count]);

  if (photos.length === 0 && !video) return null;

  return (
    <section aria-labelledby="venue-photos" className={s.galleryBand}>
      <div className={s.wrap} style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <p className={s.kicker}>Gallery</p>
          <h2 id="venue-photos" className={s.h2}>See it before you visit</h2>
        </div>
        <div style={{ display: 'flex', gap: 20 }}>
          {video && <button type="button" className={s.linkBtn} onClick={() => setOpen('video')}>Watch the tour</button>}
          {photos.length > 0 && <button type="button" className={s.linkBtn} onClick={() => show(0)}>All {photos.length} photos</button>}
        </div>
      </div>
      {strip.length > 0 && (
        <div className={s.curve}>
          {strip.map((src, i) => (
            <button
              key={src}
              type="button"
              onClick={() => show(i)}
              aria-label={`Open ${name}, photo ${i + 1} of ${photos.length}`}
              style={{ transform: `rotateY(${angles[i]}deg) translateZ(${Math.abs(angles[i]) * 2.4}px)` }}
            >
              <Image src={src} alt="" fill sizes="(max-width: 760px) 180px, 220px" className="object-cover" />
            </button>
          ))}
        </div>
      )}

      {open && (
        // a tap on the dark background (not the photo, the arrows or the thumbnails) closes it
        <div
          className={s.lightbox}
          style={{ zIndex: VIEWER_Z_INDEX }}
          role="dialog"
          aria-modal="true"
          aria-label={open === 'video' ? `${name} tour video` : `Photos of ${name}`}
          onClick={(e) => { if (!(e.target as HTMLElement).closest('[data-viewer-content]')) setOpen(null); }}
        >
          <button type="button" className={s.closeBtn} style={{ zIndex: VIEWER_Z_INDEX + 1 }} onClick={() => setOpen(null)} autoFocus>Close</button>
          {open === 'video' && video ? (
            <video data-viewer-content src={video} controls autoPlay playsInline style={{ display: 'block', width: '100%', maxWidth: 1000, margin: '0 auto', borderRadius: 16 }} />
          ) : (
            <div className={s.viewer}>
              <p className={s.viewerCount} aria-live="polite">{index + 1} / {count}</p>
              <div
                className={s.viewerStage}
                onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
                onTouchEnd={(e) => {
                  if (touchX.current === null || count < 2) return;
                  const dx = e.changedTouches[0].clientX - touchX.current;
                  touchX.current = null;
                  if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
                }}
              >
                <div data-viewer-content className={s.viewerPhoto}>
                  <Image key={photos[index]} src={photos[index]} alt={`${name}, photo ${index + 1} of ${count}`} fill sizes="100vw" className="object-contain" priority />
                  {/* the photos either side load in the background, so the next tap shows its photo at once */}
                  {count > 1 && [...new Set([photos[(index + 1) % count], photos[(index - 1 + count) % count]])].map((src) => (
                    <Image key={`pre-${src}`} src={src} alt="" fill sizes="100vw" className="object-contain" priority aria-hidden="true" style={{ opacity: 0, pointerEvents: 'none' }} />
                  ))}
                </div>
                {count > 1 && (
                  <>
                    <button type="button" data-viewer-content className={`${s.viewerArrow} ${s.viewerPrev}`} onClick={() => go(-1)} aria-label="Previous photo">‹</button>
                    <button type="button" data-viewer-content className={`${s.viewerArrow} ${s.viewerNext}`} onClick={() => go(1)} aria-label="Next photo">›</button>
                  </>
                )}
              </div>
              {count > 1 && (
                <div className={s.viewerThumbs} data-viewer-content>
                  {photos.map((src, i) => (
                    <button key={src} type="button" onClick={() => setIndex(i)} aria-label={`Show photo ${i + 1}`} aria-current={i === index ? 'true' : undefined} data-viewer-thumb={i === index ? 'on' : undefined} className={i === index ? s.thumbOn : undefined}>
                      <Image src={src} alt="" fill sizes="72px" className="object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// A hero photo that opens the viewer at its own photo.
export function OpenVenuePhoto({ index, label, children, className }: { index: number; label: string; children: React.ReactNode; className: string }) {
  return (
    <button type="button" className={className} aria-label={label} onClick={() => window.dispatchEvent(new CustomEvent(OPEN_VENUE_PHOTO, { detail: index }))}>
      {children}
    </button>
  );
}
