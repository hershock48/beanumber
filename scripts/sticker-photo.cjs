// usage: node scripts/sticker-photo.cjs <repoDir> <sticker print file png, from /print/piece/sticker-305.png?ink=white> <outDir>
// Builds the sticker's first shop photo: the sticker's own print file,
// set on its square backing sheet with one edge peeled up, so
// it reads as a sticker and not a drawn circle. 900x900 WebP,
// transparent background.
const path = require('path');
const fs = require('fs');
const [repo, src, outDir] = process.argv.slice(2);
const sharp = require(path.join(repo, 'node_modules/sharp'));
const { Resvg } = require(path.join(repo, 'node_modules/@resvg/resvg-js'));

(async () => {
  // Trim the print file to the disc itself.
  const trimmed = await sharp(src).ensureAlpha().trim({ threshold: 1 }).png().toBuffer({ resolveWithObject: true });
  const tw = trimmed.info.width, th = trimmed.info.height;
  const b64 = trimmed.data.toString('base64');
  console.log('sticker', tw, th);

  const S = 1800;
  const cx = 900, cy = 900;
  const R = 520; // sticker radius in the frame
  const sheet = 1260; // backing sheet side
  // Peel: everything past this line (toward lower right) is lifted and folded back.
  const ang = (-40 * Math.PI) / 180;
  const nx = Math.cos(ang), ny = Math.sin(ang);
  const d = R * 0.83;
  const fx = cx + nx * d, fy = cy + ny * d; // a point on the fold
  const tx = -ny, ty = nx; // along the fold
  const L = 2000;
  // half-plane polygons
  const keep = [
    [fx + tx * L, fy + ty * L], [fx - tx * L, fy - ty * L],
    [fx - tx * L - nx * L, fy - ty * L - ny * L], [fx + tx * L - nx * L, fy + ty * L - ny * L],
  ].map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
  const gone = [
    [fx + tx * L, fy + ty * L], [fx - tx * L, fy - ty * L],
    [fx - tx * L + nx * L, fy - ty * L + ny * L], [fx + tx * L + nx * L, fy + ty * L + ny * L],
  ].map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
  const c2x = cx + 2 * d * nx, c2y = cy + 2 * d * ny; // the lifted part, folded over
  const r2 = R * 0.925;
  const img = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="#fdfdfb"/><image x="${cx - r2}" y="${cy - r2}" width="${2 * r2}" height="${2 * r2}" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,${b64}"/>`;
  const rot = `rotate(-7 ${cx} ${cy})`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
<defs>
  <filter id="sheetShadow" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceAlpha" stdDeviation="26"/><feOffset dx="22" dy="34"/>
    <feComponentTransfer><feFuncA type="linear" slope="0.26"/></feComponentTransfer>
  </filter>
  <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="16"/></filter>
  <filter id="softer" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="30"/></filter>
  <clipPath id="keep"><polygon points="${keep}"/></clipPath>
  <clipPath id="gone"><polygon points="${gone}"/></clipPath>
  <clipPath id="disc"><circle cx="${cx}" cy="${cy}" r="${R}"/></clipPath>
  <clipPath id="flap"><circle cx="${c2x.toFixed(1)}" cy="${c2y.toFixed(1)}" r="${R}"/></clipPath>
  <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#f1efea"/>
  </linearGradient>
  <linearGradient id="under" gradientUnits="userSpaceOnUse" x1="${fx.toFixed(1)}" y1="${fy.toFixed(1)}" x2="${(fx - nx * d * 1.1).toFixed(1)}" y2="${(fy - ny * d * 1.1).toFixed(1)}">
    <stop offset="0" stop-color="#b9b6b0"/>
    <stop offset="0.10" stop-color="#e9e7e2"/>
    <stop offset="0.45" stop-color="#fbfaf7"/>
    <stop offset="1" stop-color="#dedbd5"/>
  </linearGradient>
  <linearGradient id="gloss" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#fff" stop-opacity="0.13"/>
    <stop offset="0.4" stop-color="#fff" stop-opacity="0.02"/>
    <stop offset="1" stop-color="#000" stop-opacity="0.10"/>
  </linearGradient>
</defs>
<g transform="${rot}">
  <!-- backing sheet -->
  <g filter="url(#sheetShadow)"><rect x="${cx - sheet / 2}" y="${cy - sheet / 2}" width="${sheet}" height="${sheet}" rx="10"/></g>
  <rect x="${cx - sheet / 2}" y="${cy - sheet / 2}" width="${sheet}" height="${sheet}" rx="10" fill="url(#paper)"/>
  <rect x="${cx - sheet / 2 + 1}" y="${cy - sheet / 2 + 1}" width="${sheet - 2}" height="${sheet - 2}" rx="10" fill="none" stroke="#000" stroke-opacity="0.07" stroke-width="2"/>
  <!-- where the lifted part was: the bare liner, a little glossier, with the cut line -->
  <g clip-path="url(#gone)">
    <circle cx="${cx}" cy="${cy}" r="${R}" fill="#f6f4ee"/>
    <circle cx="${cx}" cy="${cy}" r="${R - 1}" fill="none" stroke="#000" stroke-opacity="0.16" stroke-width="2"/>
  </g>
  <!-- the sticker still stuck down -->
  <g clip-path="url(#keep)">
    <circle cx="${cx + 3}" cy="${cy + 5}" r="${R + 1}" fill="#000" opacity="0.22" filter="url(#soft)"/>
    ${img}
    <circle cx="${cx}" cy="${cy}" r="${R}" fill="url(#gloss)"/>
    <circle cx="${cx}" cy="${cy}" r="${R - 1}" fill="none" stroke="#000" stroke-opacity="0.10" stroke-width="2"/>
  </g>
  <!-- shadow the lifted part throws: on the liner and on the sticker -->
  <g clip-path="url(#disc)">
    <g clip-path="url(#flap)" opacity="0.55"><polygon points="${keep}" transform="translate(${(-nx * 26 + 10).toFixed(1)} ${(-ny * 26 + 18).toFixed(1)})" fill="#000" filter="url(#softer)" clip-path="none" opacity="0.0"/></g>
  </g>
  <g clip-path="url(#disc)">
    <circle cx="${(c2x - nx * 30 + 6).toFixed(1)}" cy="${(c2y - ny * 30 + 14).toFixed(1)}" r="${R}" fill="#000" opacity="0.34" filter="url(#softer)" clip-path="url(#keep)"/>
  </g>
  <g clip-path="url(#gone)"><g clip-path="url(#disc)">
    <polygon points="${gone}" fill="#000" opacity="0.10"/>
    <polygon points="${keep}" transform="translate(${(nx * 40).toFixed(1)} ${(ny * 40).toFixed(1)})" fill="#000" opacity="0.30" filter="url(#softer)"/>
  </g></g>
  <!-- the lifted part, folded back: the white underside -->
  <g clip-path="url(#keep)">
    <circle cx="${c2x.toFixed(1)}" cy="${c2y.toFixed(1)}" r="${R}" fill="url(#under)"/>
    <circle cx="${c2x.toFixed(1)}" cy="${c2y.toFixed(1)}" r="${R - 1}" fill="none" stroke="#000" stroke-opacity="0.12" stroke-width="2"/>
  </g>
</g>
</svg>`;
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: S } }).render().asPng();
  fs.mkdirSync(outDir, { recursive: true });
  await sharp(png).resize(900, 900, { kernel: 'lanczos3' }).webp({ quality: 86, effort: 6 }).toFile(path.join(outDir, 'sticker-black-front.webp'));
  await sharp(png).resize(900, 900).flatten({ background: '#fffdf8' }).png().toFile(path.join(outDir, 'sticker-black-front-on-panel.png'));
  console.log('ok', fs.statSync(path.join(outDir, 'sticker-black-front.webp')).size);
})().catch((e) => { console.error(e); process.exit(1); });
