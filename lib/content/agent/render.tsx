import { readFile } from 'fs/promises';
import path from 'path';
import { ImageResponse } from 'next/og';
import type { Layout, Palette } from './design';

// Draws the drafting agent's image posts (27 Dec 2026) as 1080×1350 PNGs with next/og (no browser needed on the server).
// The brand logo is the official file, placed as-is. Fonts: Playfair Display + DM Sans (both OFL) from @fontsource,
// in .woff because next/og cannot read .woff2. Server only.

export type SlideContent = {
  brand: 'SHAADI_SHOPPING' | 'VIVAH_OS';
  layout: Layout;
  palette: Palette;
  kicker: string; // small line above the title, e.g. "Save this"
  title: string;
  highlight: string; // a word or phrase of the title drawn in the accent colour ('' for none)
  sub: string;
  points: { title: string; body: string }[];
  closingTitle: string;
  closingBody: string;
  ctaLabel: string; // e.g. "WhatsApp us"
  ctaLine: string; // e.g. "+91 76460 28228"
  site: string; // e.g. "shaadishopping.com"
};

const W = 1080;
const H = 1350;
let assets: Promise<{ fonts: { name: string; data: Buffer; weight: 400 | 500 | 700 | 800; style: 'normal' | 'italic' }[]; logos: Record<string, string> }> | null = null;

function loadAssets() {
  assets ??= (async () => {
    const font = (pkg: string, file: string) => readFile(path.join(process.cwd(), 'node_modules', '@fontsource', pkg, 'files', file));
    const [p700, p800, p700i, d400, d500, d700, ss, vos] = await Promise.all([
      font('playfair-display', 'playfair-display-latin-700-normal.woff'),
      font('playfair-display', 'playfair-display-latin-800-normal.woff'),
      font('playfair-display', 'playfair-display-latin-700-italic.woff'),
      font('dm-sans', 'dm-sans-latin-400-normal.woff'),
      font('dm-sans', 'dm-sans-latin-500-normal.woff'),
      font('dm-sans', 'dm-sans-latin-700-normal.woff'),
      readFile(path.join(process.cwd(), 'public', 'logo.png')),
      readFile(path.join(process.cwd(), 'public', 'brand', 'vivah-os-logo.png')),
    ]);
    return {
      fonts: [
        { name: 'Playfair', data: p700, weight: 700, style: 'normal' },
        { name: 'Playfair', data: p800, weight: 800, style: 'normal' },
        { name: 'Playfair', data: p700i, weight: 700, style: 'italic' },
        { name: 'DM Sans', data: d400, weight: 400, style: 'normal' },
        { name: 'DM Sans', data: d500, weight: 500, style: 'normal' },
        { name: 'DM Sans', data: d700, weight: 700, style: 'normal' },
      ],
      logos: { SHAADI_SHOPPING: `data:image/png;base64,${ss.toString('base64')}`, VIVAH_OS: `data:image/png;base64,${vos.toString('base64')}` },
    };
  })();
  return assets;
}

/** The title with the highlight phrase in the accent colour (case-insensitive, first match only). */
function Title({ text, highlight, color, accent, size }: { text: string; highlight: string; color: string; accent: string; size: number }) {
  const i = highlight ? text.toLowerCase().indexOf(highlight.toLowerCase()) : -1;
  const parts = i < 0 ? [{ t: text, a: false }] : [{ t: text.slice(0, i), a: false }, { t: text.slice(i, i + highlight.length), a: true }, { t: text.slice(i + highlight.length), a: false }];
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', fontFamily: 'Playfair', fontWeight: 800, fontSize: size, lineHeight: 1.1, color }}>
      {parts.flatMap((p, n) => p.t.split(/(\s+)/).filter(Boolean).map((w, k) => (
        <span key={`${n}-${k}`} style={{ color: p.a ? accent : color, fontStyle: p.a ? 'italic' : 'normal', fontWeight: p.a ? 700 : 800, whiteSpace: 'pre' }}>{w}</span>
      )))}
    </div>
  );
}

function Logo({ src, brand, boxed }: { src: string; brand: SlideContent['brand']; boxed: boolean }) {
  const w = brand === 'VIVAH_OS' ? 190 : 150;
  // eslint-disable-next-line @next/next/no-img-element
  const img = <img src={src} width={w} height={brand === 'VIVAH_OS' ? Math.round((w * 834) / 938) : Math.round((w * 568) / 503)} alt="" />;
  return boxed ? <div style={{ display: 'flex', background: '#FFFDF7', borderRadius: 22, padding: '12px 16px' }}>{img}</div> : img;
}

function Frame({ dark, palette, children }: { dark: boolean; palette: Palette; children: React.ReactNode }) {
  const bg = dark ? `radial-gradient(circle at 30% 20%, ${palette.dark[0]} 0%, ${palette.dark[1]} 55%, ${palette.dark[2]} 100%)` : palette.paper;
  const line = dark ? 'rgba(255,240,200,0.55)' : palette.accentInk;
  return (
    <div style={{ width: W, height: H, display: 'flex', position: 'relative', background: bg, fontFamily: 'DM Sans', color: dark ? palette.onDark : palette.ink }}>
      <div style={{ position: 'absolute', left: 36, top: 36, right: 36, bottom: 36, border: `3px solid ${line}`, borderRadius: 28, display: 'flex' }} />
      <div style={{ position: 'absolute', left: 50, top: 50, right: 50, bottom: 50, border: `1px solid ${line}`, opacity: 0.5, borderRadius: 20, display: 'flex' }} />
      <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', padding: '110px 100px' }}>{children}</div>
    </div>
  );
}

function TopRow({ label, c, logo }: { label: string; c: { color: string }; logo: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <div style={{ display: 'flex', fontSize: 26, letterSpacing: 4, textTransform: 'uppercase', fontWeight: 700, color: c.color }}>{label}</div>
      {logo}
    </div>
  );
}

function CtaBox({ s }: { s: SlideContent }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', background: s.palette.accent, color: s.palette.dark[2], borderRadius: 22, padding: '34px 44px' }}>
      <div style={{ display: 'flex', fontSize: 24, fontWeight: 700, letterSpacing: 3, textTransform: 'uppercase' }}>{s.ctaLabel}</div>
      <div style={{ display: 'flex', fontSize: 46, fontWeight: 700, marginTop: 8 }}>{s.ctaLine}</div>
    </div>
  );
}

function Foot({ left, right, color }: { left: string; right: string; color: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 46, fontSize: 26, fontWeight: 500, color }}>
      <div style={{ display: 'flex' }}>{left}</div>
      <div style={{ display: 'flex' }}>{right}</div>
    </div>
  );
}

function slides(s: SlideContent, logo: string): React.ReactElement[] {
  const p = s.palette;
  const darkLogo = <Logo src={logo} brand={s.brand} boxed />;
  const paperLogo = <Logo src={logo} brand={s.brand} boxed={false} />;
  const cover = (
    <Frame dark palette={p}>
      <TopRow label={s.kicker} c={{ color: p.accent }} logo={darkLogo} />
      <div style={{ display: 'flex', marginTop: 120 }}><Title text={s.title} highlight={s.highlight} color={p.onDark} accent={p.accent} size={90} /></div>
      <div style={{ display: 'flex', marginTop: 44, fontSize: 38, lineHeight: 1.4, color: p.accent }}>{s.sub}</div>
      <div style={{ display: 'flex', marginTop: 'auto', fontSize: 34, fontWeight: 700, color: p.accent }}>Swipe →</div>
    </Frame>
  );
  const closing = (
    <Frame dark palette={p}>
      <TopRow label={s.brand === 'VIVAH_OS' ? 'Vivah OS' : 'Plan it with us'} c={{ color: p.accent }} logo={darkLogo} />
      <div style={{ display: 'flex', marginTop: 100 }}><Title text={s.closingTitle} highlight="" color={p.onDark} accent={p.accent} size={80} /></div>
      <div style={{ display: 'flex', marginTop: 40, fontSize: 38, lineHeight: 1.4, color: p.accent }}>{s.closingBody}</div>
      <div style={{ display: 'flex', marginTop: 'auto' }}><CtaBox s={s} /></div>
      <Foot left={s.site} right="Save · Share with family" color={p.accent} />
    </Frame>
  );

  if (s.layout === 'quote') {
    return [(
      <Frame key="q" dark palette={p}>
        <TopRow label={s.kicker} c={{ color: p.accent }} logo={darkLogo} />
        <div style={{ display: 'flex', fontFamily: 'Playfair', fontSize: 220, lineHeight: 0.8, color: p.accent, marginTop: 70 }}>“</div>
        <div style={{ display: 'flex' }}><Title text={s.title} highlight={s.highlight} color={p.onDark} accent={p.accent} size={84} /></div>
        <div style={{ display: 'flex', marginTop: 40, fontSize: 36, lineHeight: 1.4, color: p.accent }}>{s.sub}</div>
        <div style={{ display: 'flex', marginTop: 'auto' }}><CtaBox s={s} /></div>
        <Foot left={s.site} right="Save · Share" color={p.accent} />
      </Frame>
    )];
  }

  if (s.layout === 'poster') {
    return [(
      <Frame key="p" dark={false} palette={p}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
          {paperLogo}
          <div style={{ display: 'flex', marginTop: 22, fontSize: 26, letterSpacing: 5, textTransform: 'uppercase', fontWeight: 700, color: p.accentInk }}>{s.kicker}</div>
          <div style={{ display: 'flex', marginTop: 18, justifyContent: 'center' }}><Title text={s.title} highlight={s.highlight} color={p.heading} accent={p.accentInk} size={76} /></div>
          <div style={{ display: 'flex', marginTop: 18, fontSize: 30, lineHeight: 1.4 }}>{s.sub}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 34, gap: 16 }}>
          {s.points.slice(0, 5).map((pt, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 20 }}>
              <div style={{ display: 'flex', width: 46, height: 46, borderRadius: 23, background: p.heading, color: p.accent, alignItems: 'center', justifyContent: 'center', fontSize: 24, fontWeight: 700, flexShrink: 0 }}>{i + 1}</div>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', fontSize: 30, fontWeight: 700, color: p.heading }}>{pt.title}</div>
                <div style={{ display: 'flex', fontSize: 25, lineHeight: 1.35 }}>{pt.body}</div>
              </div>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto', background: p.heading, color: p.onDark, borderRadius: 18, padding: '24px 30px', alignItems: 'center', textAlign: 'center' }}>
          <div style={{ display: 'flex', fontSize: 28 }}>{s.closingBody}</div>
          <div style={{ display: 'flex', fontSize: 40, fontWeight: 700, color: p.accent, marginTop: 8 }}>{`${s.ctaLabel} ${s.ctaLine}`}</div>
        </div>
      </Frame>
    )];
  }

  const n = s.points.length;
  const inner = s.points.map((pt, i) => (
    <Frame key={i} dark={false} palette={p}>
      <TopRow label={s.layout === 'myth_fact' ? `Myth vs fact · ${i + 1}/${n}` : `${s.kicker} · ${i + 1}/${n}`} c={{ color: p.accentInk }} logo={paperLogo} />
      {s.layout === 'myth_fact' ? (
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 90 }}>
          <div style={{ display: 'flex', fontSize: 28, fontWeight: 700, letterSpacing: 4, color: '#a33', textTransform: 'uppercase' }}>Myth</div>
          <div style={{ display: 'flex', fontFamily: 'Playfair', fontWeight: 700, fontSize: 64, lineHeight: 1.15, color: p.heading, marginTop: 14 }}>{pt.title}</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 60 }}>
          <div style={{ display: 'flex', fontFamily: 'Playfair', fontWeight: 800, fontSize: 260, lineHeight: 0.9, color: p.accentInk }}>{String(i + 1)}</div>
          <div style={{ display: 'flex', fontFamily: 'Playfair', fontWeight: 700, fontSize: 70, lineHeight: 1.15, color: p.heading, marginTop: 20 }}>{pt.title}</div>
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto', background: '#ffffff', borderLeft: `10px solid ${p.accentInk}`, borderRadius: 18, padding: '40px 46px' }}>
        <div style={{ display: 'flex', fontSize: 24, fontWeight: 700, letterSpacing: 4, textTransform: 'uppercase', color: p.accentInk, marginBottom: 12 }}>{s.layout === 'myth_fact' ? 'Fact' : 'Why it matters'}</div>
        <div style={{ display: 'flex', fontSize: 38, lineHeight: 1.45 }}>{pt.body}</div>
      </div>
      <Foot left={s.site} right={i < n - 1 ? 'Swipe →' : 'One more →'} color={p.accentInk} />
    </Frame>
  ));
  return [cover, ...inner, closing];
}

/** PNG bytes for each image of the post, in order (1 for poster/quote, points + 2 for a carousel). */
export async function renderSlides(s: SlideContent): Promise<Buffer[]> {
  const { fonts, logos } = await loadAssets();
  const out: Buffer[] = [];
  for (const el of slides(s, logos[s.brand])) {
    const res = new ImageResponse(el, { width: W, height: H, fonts });
    out.push(Buffer.from(await res.arrayBuffer()));
  }
  return out;
}
