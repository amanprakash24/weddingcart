'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useViewer, VIEWER_Z_INDEX } from '@/components/ui/useViewer';
import s from './venue.module.css';

// The top of the venue page: one large photo and up to four smaller ones (every one opens the viewer at itself), and a
// full-screen viewer that shows one whole photo at a time (previous / next, arrow keys, swipe on a phone, thumbnails to
// jump), plus the tour video when the venue has one.

export default function VenueGallery({ name, photos, video }: { name: string; photos: string[]; video: string | null }) {
  const [open, setOpen] = useState<'photos' | 'video' | null>(null);
  const [index, setIndex] = useState(0);
  const touchX = useRef<number | null>(null);
  const count = photos.length;

  useViewer(open !== null, () => setOpen(null));

  const show = (i: number) => { setIndex(i); setOpen('photos'); };
  const go = (step: number) => setIndex((i) => (i + step + count) % count);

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

  const tiles = photos.slice(0, 5);

  return (
    <div className={s.gallery}>
      {tiles.length > 0 ? (
        <div className={s.photoGrid} data-count={tiles.length}>
          {tiles.map((src, i) => (
            <button key={src} type="button" onClick={() => show(i)} className={i === 0 ? s.tileMain : s.tile} aria-label={`Open ${name}, photo ${i + 1} of ${count}`}>
              <Image src={src} alt={i === 0 ? name : ''} fill priority={i === 0} sizes={i === 0 ? '(max-width: 760px) 100vw, 60vw' : '(max-width: 760px) 50vw, 20vw'} className="object-cover" />
            </button>
          ))}
        </div>
      ) : (
        <div className={s.noPhoto}>Photos coming soon</div>
      )}
      {(count > 1 || video) && (
        <div className={s.gridActions}>
          {video && <button type="button" className={s.gridBtn} onClick={() => setOpen('video')}>Watch the tour</button>}
          {count > 1 && <button type="button" className={s.gridBtn} onClick={() => show(0)}>Show all {count} photos</button>}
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
    </div>
  );
}
