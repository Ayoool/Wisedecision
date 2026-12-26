// Builds one static page per published business, plus listings.json and sitemap.xml.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { render, esc, image } from './render.mjs';
const here = new URL('./', import.meta.url);
const cfg = JSON.parse(await readFile(new URL('config.json', here)));
const base = cfg.baseUrl.replace(/\/?$/, '/');
const res = await fetch(cfg.databaseUrl.replace(/\/$/, '') + '/businessDirectory/listings.json');
if (!res.ok) throw new Error('Firebase read failed: ' + res.status); // keeps the old pages
const data = (await res.json()) || {};

const pres = await fetch(cfg.databaseUrl.replace(/\/$/, '') + '/businessDirectory/photos.json');
if (!pres.ok) throw new Error('Photo read failed: ' + pres.status);
const photos = (await pres.json()) || {};
const slugify = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// { const d = String(p).replace(/\D/g, ''); return d.startsWith('0') ? '234' + d.slice(1) : d; };

const used = new Set(), list = [];
for (const [id, b] of Object.entries(data).sort()) {
  if (b.listingStatus !== 'published' || !b.businessName) continue;
  let slug = slugify(b.slug || `${b.businessName} ${b.city || ''}`) || slugify(id);
  if (used.has(slug)) slug += '-' + slugify(id);
  used.add(slug);
  list.push({ ...b, slug, id });
}

await rm(new URL('business/', here), { recursive: true, force: true }); // removes opted-out pages
const db = cfg.databaseUrl.replace(/\/$/, '');
for (const b of list) {
  const url = `${base}business/${b.slug}/`;
  const place = [b.city, b.state].filter(Boolean).join(', ');
  const title = `${b.businessName}${place ? ' in ' + place : ''} | Wise Decision Business Directory`;
  const desc = (b.description || `${b.businessName}, ${b.category || 'business'}${place ? ' in ' + place : ''}. See contact details.`).slice(0, 155);
  const where = [b.businessAddress, b.city, b.state, b.country].filter(Boolean).join(', ');
  const ld = {
    '@context': 'https://schema.org', '@type': 'LocalBusiness', name: b.businessName, url,
    description: desc, telephone: b.businessPhone, email: b.businessEmail,
    address: where ? { '@type': 'PostalAddress', streetAddress: b.businessAddress, addressLocality: b.city, addressRegion: b.state, addressCountry: b.country } : undefined
  };
  await mkdir(new URL(`business/${b.slug}/`, here), { recursive: true });
  const pics = [];
  for (const [slot, d] of Object.entries(photos[b.id] || {})) {
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(d || '');
    if (!m || pics.length === 4) continue;
    const name = `photo-${slot}.jpg`;
    await writeFile(new URL(`business/${b.slug}/${name}`, here), Buffer.from(m[1], 'base64'));
    pics.push(name);
  }
  if (pics.length) ld.image = pics.map(n => url + n);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}"><meta property="og:type" content="website">
${pics.length ? `<meta property="og:image" content="${esc(url + pics[0])}">` : ''}
<link rel="stylesheet" href="../../style.css?v=3">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script></head><body>
<header><a href="../../">Wise Decision Business Directory</a></header><main id="page">
${render(b, pics)}
</main><footer>Powered by Wise Decision Software.</footer>
<script>document.addEventListener('click',e=>{if(e.target.id!=='share')return;navigator.share?navigator.share({title:document.title,url:location.href}).catch(()=>{}):navigator.clipboard.writeText(location.href).then(()=>e.target.textContent='Link copied')})</script>
<script>try{const d=new Date(Date.now()+36e5).toISOString().slice(0,10),k='wdv-${b.slug}';if(localStorage.getItem(k)!==d)fetch('${db}/businessDirectory/views/${encodeURIComponent(b.id)}/'+d+'.json',{method:'PUT',body:'{".sv":{"increment":1}}',keepalive:true}).then(r=>{if(r.ok)localStorage.setItem(k,d)}).catch(()=>{})}catch(e){}</script>
<script type="module">
// show changes made since this page was built
const get = p => fetch('${db}/businessDirectory/' + p, { cache: 'no-store' }).then(r => { if (!r.ok) throw 0; return r.json(); });
try {
  const b = await get('listings/${encodeURIComponent(b.id)}.json');
  if (!b || b.listingStatus !== 'published') page.innerHTML = '<section class="card"><h2>This page is no longer available</h2></section>';
  else if ((b.updatedAt || 0) !== ${Number(b.updatedAt) || 0}) {
    const { render, image } = await import('../../render.mjs?v=1');
    const photos = await get('photos/${encodeURIComponent(b.id)}.json');
    page.innerHTML = render(b, Object.values(photos || {}).map(image).filter(Boolean));
  }
} catch (e) {}
</script></body></html>`;
  await writeFile(new URL(`business/${b.slug}/index.html`, here), html);
}

await writeFile(new URL('listings.json', here), JSON.stringify(list.map(b => ({
  name: b.businessName, slug: b.slug, category: b.category || 'Other businesses',
  city: b.city || '', state: b.state || '', created: b.createdAt || 0
}))));
const urls = [base, ...list.map(b => `${base}business/${b.slug}/`)];
await writeFile(new URL('sitemap.xml', here), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(u => `<url><loc>${esc(u)}</loc></url>`).join('')}</urlset>`);
console.log(`Built ${list.length} profile page(s)`);
