// usage: node scripts/ornament-photo.cjs <repoDir> <dir holding Printful's flat ornament-black-and-gold-{front,back}.png, 2000px> <outDir>
// Builds the ornament shop photos: Printful's own flat render of the
// ornament (disc, hole, ribbon), with the ribbon carried up into a
// drawn evergreen bough and a soft shadow, so it reads as a hanging
// object. Output 900x900 WebP with a transparent background.
const path = require('path');
const fs = require('fs');
const [repo, rawDir, outDir, variant = 'bough'] = process.argv.slice(2);
const sharp = require(path.join(repo, 'node_modules/sharp'));
const { Resvg } = require(path.join(repo, 'node_modules/@resvg/resvg-js'));

const EXT = 760; // rows of ribbon added above the render
const W = 2000;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Carry the two ribbon strands straight up past the top of the render. */
async function extend(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const H = info.height;
  const a = (x, y) => data[(y * W + x) * 4 + 3];
  // Strand edges on a row: [l1, r1, l2, r2]
  const edges = (y) => {
    const xs = [];
    let on = false;
    for (let x = 600; x < 1400; x++) {
      const o = a(x, y) > 100;
      if (o !== on) { xs.push(x); on = o; }
    }
    return [xs[0], xs[xs.length - 1], xs];
  };
  const SRC0 = 4, SRC1 = 104; // source band of straight ribbon
  const split = (y) => {
    // gap between the strands on row y
    let best = null, run = 0, start = 0;
    const [l, r] = edges(y);
    for (let x = l; x <= r; x++) {
      if (a(x, y) < 40) { if (!run) start = x; run++; } else { if (run > 6 && (!best || run > best.run)) best = { start, run }; run = 0; }
    }
    return best ? best.start + best.run / 2 : (l + r) / 2;
  };
  const e0 = edges(SRC0), e1 = edges(SRC1);
  const slopeL = (e1[0] - e0[0]) / (SRC1 - SRC0); // left strand, x per row going down
  const slopeR = (e1[1] - e0[1]) / (SRC1 - SRC0);
  const out = Buffer.alloc(W * (H + EXT) * 4);
  data.copy(out, W * EXT * 4);
  const period = SRC1 - SRC0;
  for (let y = -1; y >= -EXT; y--) {
    const k = Math.ceil((SRC0 - y) / period);
    const sy = y + k * period; // source row inside the band
    const mid = Math.round(split(sy));
    const dy = sy - y;
    const shL = Math.round(-slopeL * dy), shR = Math.round(-slopeR * dy);
    const row = (y + EXT) * W * 4;
    for (let x = 500; x < mid; x++) {
      const tx = x + shL;
      if (tx < 0 || tx >= W) continue;
      data.copy(out, row + tx * 4, (sy * W + x) * 4, (sy * W + x) * 4 + 4);
    }
    for (let x = mid; x < 1500; x++) {
      const tx = x + shR;
      if (tx < 0 || tx >= W) continue;
      data.copy(out, row + tx * 4, (sy * W + x) * 4, (sy * W + x) * 4 + 4);
    }
  }
  const png = await sharp(out, { raw: { width: W, height: H + EXT, channels: 4 } }).png().toBuffer();
  return { png, H, slopeL, slopeR, top: e0 };
}

const GREENS = ['#1c3a27', '#234a30', '#2b5637', '#33633f', '#1f4230', '#3a6b45'];

/** One spray of fir: a branch with twigs, each lined with needles. */
function bough(r, x0, y0, x1, y1, sag, opts = {}) {
  const front = [];
  const back = [];
  const stems = [];
  const N = 60;
  const pt = (t) => {
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 + sag;
    const u = 1 - t;
    return [u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1];
  };
  const needles = (ax, ay, ang, len, target, scale = 1) => {
    const step = 9 * scale;
    for (let d = 6; d < len; d += step) {
      const px = ax + Math.cos(ang) * d, py = ay + Math.sin(ang) * d;
      const taper = 1 - 0.45 * (d / len);
      for (const side of [-1, 1]) {
        const na = ang + side * (0.55 + r() * 0.35);
        const nl = (58 + r() * 34) * taper * scale;
        const c = GREENS[Math.floor(r() * GREENS.length)];
        target.push(`<path d="M${px.toFixed(1)} ${py.toFixed(1)}l${(Math.cos(na) * nl).toFixed(1)} ${(Math.sin(na) * nl).toFixed(1)}" stroke="${c}" stroke-width="${(5.2 * scale).toFixed(1)}"/>`);
      }
    }
    // tuft at the tip
    const tx = ax + Math.cos(ang) * len, ty = ay + Math.sin(ang) * len;
    for (let i = 0; i < 5; i++) {
      const na = ang + (r() - 0.5) * 1.1;
      const nl = 50 * scale + r() * 20;
      target.push(`<path d="M${tx.toFixed(1)} ${ty.toFixed(1)}l${(Math.cos(na) * nl).toFixed(1)} ${(Math.sin(na) * nl).toFixed(1)}" stroke="${GREENS[3 + (i % 3)]}" stroke-width="${(4.6 * scale).toFixed(1)}"/>`);
    }
  };
  let prev = pt(0);
  let d = `M${prev[0].toFixed(1)} ${prev[1].toFixed(1)}`;
  for (let i = 1; i <= N; i++) {
    const p = pt(i / N);
    d += `L${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
    const ang = Math.atan2(p[1] - prev[1], p[0] - prev[0]);
    if (i % 3 === 0 && i < N) {
      for (const side of [-1, 1]) {
        if (r() < 0.12) continue;
        const ta = ang + side * (0.55 + r() * 0.45);
        const tl = (230 + r() * 210) * (1 - 0.5 * (i / N)) * (opts.scale || 1);
        const target = r() < 0.4 ? back : front;
        stems.push(`<path d="M${p[0].toFixed(1)} ${p[1].toFixed(1)}l${(Math.cos(ta) * tl).toFixed(1)} ${(Math.sin(ta) * tl).toFixed(1)}" stroke="#4a3a28" stroke-width="7"/>`);
        needles(p[0], p[1], ta, tl, target, opts.scale || 1);
        // a side shoot
        if (tl > 250 && r() < 0.7) {
          const q = 0.45 + r() * 0.2;
          const sx = p[0] + Math.cos(ta) * tl * q, sy = p[1] + Math.sin(ta) * tl * q;
          const sa = ta + (r() < 0.5 ? -1 : 1) * (0.6 + r() * 0.3);
          needles(sx, sy, sa, tl * 0.45, target, (opts.scale || 1) * 0.9);
        }
      }
    }
    prev = p;
  }
  // needles along the branch itself
  for (let i = 0; i < N; i++) {
    const p = pt(i / N), p2 = pt((i + 1) / N);
    const ang = Math.atan2(p2[1] - p[1], p2[0] - p[0]);
    needles(p[0], p[1], ang, Math.hypot(p2[0] - p[0], p2[1] - p[1]), front, opts.scale || 1);
  }
  stems.unshift(`<path d="${d}" stroke="#4a3a28" stroke-width="16" fill="none"/>`);
  return { front: front.join(''), back: back.join(''), stems: stems.join('') };
}

async function build(face, seed, flip) {
  const ext = await extend(path.join(rawDir, `ornament-black-and-gold-${face}.png`));
  const b64 = ext.png.toString('base64');
  const r = rng(seed);
  // Frame, in the render's own pixels: 2400 square, the disc 70% of it.
  const VX = -100, VY = -350, VS = 2200;
  const cx = 1000, cy = 999, rad = 777;
  let greenery = { back: '', front: '', stems: '' };
  if (variant === 'bough') {
    const a = bough(r, -320, -470, 1500, -190, 120, { scale: 0.9 });
    const b = bough(r, 2520, -520, 700, -250, 130, { scale: 0.9 });
    greenery = { back: a.back + b.back, front: a.front + b.front, stems: a.stems + b.stems };
  }
  const flipT = flip ? `translate(${2 * cx} 0) scale(-1 1)` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1800" height="1800" viewBox="${VX} ${VY} ${VS} ${VS}">
<defs>
  <filter id="cast" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceAlpha" stdDeviation="26"/>
    <feOffset dx="46" dy="62"/>
    <feComponentTransfer><feFuncA type="linear" slope="0.30"/></feComponentTransfer>
  </filter>
  <filter id="castSoft" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceAlpha" stdDeviation="40"/>
    <feOffset dx="60" dy="84"/>
    <feComponentTransfer><feFuncA type="linear" slope="0.16"/></feComponentTransfer>
  </filter>
  <filter id="far" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="5"/></filter>
  <filter id="sheen" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="90"/></filter>
  <clipPath id="disc"><circle cx="${cx}" cy="${cy}" r="${rad - 2}"/></clipPath>
  <linearGradient id="gloss" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#fff" stop-opacity="0.16"/>
    <stop offset="0.32" stop-color="#fff" stop-opacity="0.05"/>
    <stop offset="0.5" stop-color="#fff" stop-opacity="0"/>
    <stop offset="1" stop-color="#000" stop-opacity="0.18"/>
  </linearGradient>
  <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#fff" stop-opacity="0.55"/>
    <stop offset="0.45" stop-color="#fff" stop-opacity="0.08"/>
    <stop offset="1" stop-color="#000" stop-opacity="0.5"/>
  </linearGradient>
  <mask id="hole"><rect x="${VX}" y="${VY}" width="${VS}" height="${VS}" fill="#fff"/><circle cx="1000" cy="373" r="40" fill="#000"/></mask>
</defs>
<g transform="${flipT}">
  <g filter="url(#castSoft)" stroke-linecap="round" fill="none">${greenery.stems}${greenery.back}${greenery.front}</g>
  <g filter="url(#far)" stroke-linecap="round" fill="none" opacity="0.92">${greenery.back}</g>
</g>
<g filter="url(#cast)"><image x="0" y="${-EXT}" width="${W}" height="${ext.H + EXT}" xlink:href="data:image/png;base64,${b64}"/></g>
<image x="0" y="${-EXT}" width="${W}" height="${ext.H + EXT}" xlink:href="data:image/png;base64,${b64}"/>
<g clip-path="url(#disc)" mask="url(#hole)">
  <ellipse cx="${cx - 330}" cy="${cy - 420}" rx="520" ry="300" fill="#fff" opacity="0.10" filter="url(#sheen)" transform="rotate(-38 ${cx - 330} ${cy - 420})"/>
  <circle cx="${cx}" cy="${cy}" r="${rad}" fill="url(#gloss)"/>
</g>
<circle cx="${cx}" cy="${cy}" r="${rad - 4}" fill="none" stroke="url(#rim)" stroke-width="7"/>
<g transform="${flipT}" stroke-linecap="round" fill="none">${greenery.stems}${greenery.front}</g>
</svg>`;
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: 1800 } }).render().asPng();
  fs.mkdirSync(outDir, { recursive: true });
  const name = `ornament-black-and-gold-${face}`;
  await sharp(png).resize(900, 900, { kernel: 'lanczos3' }).webp({ quality: 84, effort: 6 }).toFile(path.join(outDir, name + '.webp'));
  // a look-at copy on the shop's cream panel
  await sharp(png).resize(900, 900).flatten({ background: '#fffdf8' }).png().toFile(path.join(outDir, name + '-on-panel.png'));
  console.log(face, 'slopes', ext.slopeL.toFixed(3), ext.slopeR.toFixed(3), 'bytes', fs.statSync(path.join(outDir, name + '.webp')).size);
}

(async () => {
  await build('front', 20261207, false);
  await build('back', 77120305, true);
})().catch((e) => { console.error(e); process.exit(1); });
