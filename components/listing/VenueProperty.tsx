import Image from 'next/image';
import type { PublicVenueProperty } from '@/lib/venue/property';
import s from './venue.module.css';

// The venue's property, a card per hall or lawn with its own photos and price, its rooms worded for who they are for, and what
// it can run on one day — as a description, never as availability (vendor registration plan, PR 5).
export default function VenueProperty({ property: p, venueName }: { property: PublicVenueProperty; venueName: string }) {
  return (
    <section aria-labelledby="venue-property" className={s.block}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div>
          <h2 id="venue-property" className={s.h2}>Halls & capacity</h2>
          {(p.propertyType || p.facts.length > 0) && <p style={{ margin: '8px 0 0', fontSize: 14, color: '#5B4A42' }}>{[p.propertyType, ...p.facts].filter(Boolean).join(' · ')}</p>}
        </div>

        {p.spaces.length > 0 && (
          <div className={s.grid2}>
            {p.spaces.map((sp) => (
              <article key={sp.name} className={s.hallCard} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 0, overflow: 'hidden', borderRadius: 18, border: '1px solid #EADFD3', background: '#fff' }}>
                {sp.photos[0] && (
                  <div style={{ position: 'relative', aspectRatio: '4 / 3' }}>
                    <Image src={sp.photos[0]} alt={`${sp.name}, ${venueName}`} fill sizes="(max-width: 768px) 100vw, 33vw" style={{ objectFit: 'cover' }} />
                  </div>
                )}
                <div style={{ padding: '12px 16px 16px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#221714' }}>{sp.name}</h3>
                  <p style={{ margin: 0, fontSize: 13, color: '#6B5A52' }}>
                    {[sp.kind, sp.indoor === null ? null : sp.indoor ? 'Indoor' : 'Outdoor', sp.airConditioned ? 'AC' : null, sp.capacity, sp.area].filter(Boolean).join(' · ')}
                  </p>
                  {sp.price && <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#8B1A4A' }}>{sp.price}</p>}
                  {sp.amenities.length > 0 && <p style={{ margin: 0, fontSize: 12, color: '#6B5A52' }}>{sp.amenities.join(' · ')}</p>}
                  {sp.photos.length > 1 && (
                    <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
                      {sp.photos.slice(1).map((url, i) => (
                        <div key={url} style={{ position: 'relative', width: 72, height: 54, flex: '0 0 auto', borderRadius: 8, overflow: 'hidden' }}>
                          <Image src={url} alt={`${sp.name} photo ${i + 2}`} fill sizes="72px" style={{ objectFit: 'cover' }} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}

        {p.rooms.length > 0 && (
          <div>
            <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 700, color: '#221714' }}>{p.roomsHeading}</h3>
            <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: '#3E302B' }}>
              {p.rooms.map((r) => <li key={r.name}><b>{r.name}</b>: {r.line}</li>)}
            </ul>
          </div>
        )}

        {(p.sameDay || p.restrictions) && (
          <p style={{ margin: 0, fontSize: 13, color: '#6B5A52' }}>
            {p.sameDay}{p.sameDay && p.restrictions ? ' ' : ''}{p.restrictions ? `Note: ${p.restrictions}` : ''}
          </p>
        )}
      </div>
    </section>
  );
}
