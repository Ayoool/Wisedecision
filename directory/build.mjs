// Builds one static page per published business, plus listings.json and sitemap.xml.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
const here = new URL('./', import.meta.url);
const cfg = JSON.parse(await readFile(new URL('config.json', here)));
const base = cfg.baseUrl.replace(/\/?$/, '/');
const res = await fetch(cfg.databaseUrl.replace(/\/$/, '') + '/businessDirectory/listings.json');
if (!res.ok) throw new Error('Firebase read failed: ' + res.status); // keeps the old pages
const data = (await res.json()) || {};

const pres = await fetch(cfg.databaseUrl.replace(/\/$/, '') + '/businessDirectory/photos.json');
if (!pres.ok) throw new Error('Photo read failed: ' + pres.status);
const photos = (await pres.json()) || {};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const link = u => /^https?:\/\//i.test(u || '') ? u : '';
const image = u => link(u) || (/^data:image\/(png|jpe?g|webp);base64,/i.test(u || '') ? u : '');
const slugify = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const intl = p => { const d = String(p).replace(/\D/g, ''); return d.startsWith('0') ? '234' + d.slice(1) : d; };

const used = new Set(), list = [];
for (const [id, b] of Object.entries(data).sort()) {
  if (b.listingStatus !== 'published' || !b.businessName) continue;
  let slug = slugify(b.slug || `${b.businessName} ${b.city || ''}`) || slugify(id);
  if (used.has(slug)) slug += '-' + slugify(id);
  used.add(slug);
  list.push({ ...b, slug, id });
}

await rm(new URL('business/', here), { recursive: true, force: true }); // removes opted-out pages
for (const b of list) {
  const url = `${base}business/${b.slug}/`;
  const place = [b.city, b.state].filter(Boolean).join(', ');
  const title = `${b.businessName}${place ? ' in ' + place : ''} | Wise Decision Business Directory`;
  const desc = (b.description || `${b.businessName}, ${b.category || 'business'}${place ? ' in ' + place : ''}. See contact details.`).slice(0, 155);
  const where = [b.businessAddress, b.city, b.state, b.country].filter(Boolean).join(', ');
  const logo = image(b.logoUrl);
  const ld = {
    '@context': 'https://schema.org', '@type': 'LocalBusiness', name: b.businessName, url,
    description: desc, telephone: b.businessPhone, email: b.businessEmail,
    address: where ? { '@type': 'PostalAddress', streetAddress: b.businessAddress, addressLocality: b.city, addressRegion: b.state, addressCountry: b.country } : undefined
  };
  const btn = (href, text) => `<a class="btn" href="${esc(href)}">${text}</a>`;
  const row = (k, v) => v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : '';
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
<header><a href="../../">Wise Decision Business Directory</a></header><main>
<div class="cover"${pics.length ? ` style="background-image:url('${pics[0]}')"` : ''}></div>
<section class="card intro">
<div class="avatar">${logo ? `<img src="${esc(logo)}" alt="${esc(b.businessName)} logo">` : esc(b.businessName.charAt(0))}</div>
<h1>${esc(b.businessName)}</h1>
<p class="muted">${esc([b.category, place].filter(Boolean).join(' · '))}</p>
<p class="badge">${b.verificationStatus === 'verified' ? '✔ Verified Business' : 'Listed on Wise Decision'}</p>
<nav>
${b.businessPhone ? btn('tel:+' + intl(b.businessPhone), '📞 Call') : ''}
${b.whatsapp ? btn('https://wa.me/' + intl(b.whatsapp), '💬 WhatsApp') : ''}
${where ? btn('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(b.businessName + ', ' + where), '📍 Directions') : ''}
<button class="btn" id="share">↗ Share</button></nav></section>
${b.description ? `<section class="card"><h2>About</h2><p>${esc(b.description)}</p></section>` : ''}
${pics.length ? `<section class="card"><h2>Photos</h2><div class="gallery">${pics.map((n, k) => `<a href="${n}" data-slot="${n[6]}"><img src="${n}" loading="lazy" alt="${esc(b.businessName)} photo ${k + 1}"></a>`).join('')}</div></section>` : ''}
${Object.values(b.socialLinks || {}).some(link) ? `<section class="card"><h2>Follow us</h2><nav>${Object.entries(b.socialLinks).filter(([, u]) => link(u)).map(([n, u]) => `<a class="btn" href="${esc(u)}" rel="nofollow noopener">${esc(n)}</a>`).join('')}</nav></section>` : ''}
${Object.values(b.branches || {}).length ? `<section class="card"><h2>Our branches</h2><dl>${Object.values(b.branches).map(x => `<dt>${esc(x.name)}</dt><dd>${esc(x.address)}${x.phone ? `<br><a href="tel:+${intl(x.phone)}">${esc(x.phone)}</a>` : ''}</dd>`).join('')}</dl></section>` : ''}
<section class="card"><h2>Contact and location</h2>
<dl>${row('Address', where)}${row('Phone', b.businessPhone)}${row('Email', b.businessEmail)}${row('Opening hours', b.openingHours)}
${link(b.website) ? `<dt>Website</dt><dd><a href="${esc(b.website)}" rel="nofollow noopener">${esc(b.website)}</a></dd>` : ''}</dl></section>
<aside class="cta"><small>Wise Decision Cloud POS</small><h2>Your business deserves to be found too</h2><p>Manage sales and stock, and get your own page in this directory.</p><a href="../../../app.html?action=register">Register your business →</a></aside></main><footer>Powered by Wise Decision Software.</footer>
<script>share.onclick=()=>navigator.share?navigator.share({title:document.title,url:location.href}).catch(()=>{}):navigator.clipboard.writeText(location.href).then(()=>share.textContent='Link copied')</script>
<script>try{const d=new Date(Date.now()+36e5).toISOString().slice(0,10),k='wdv-${b.slug}';if(localStorage.getItem(k)!==d)fetch('${cfg.databaseUrl.replace(/\/$/, '')}/businessDirectory/views/${encodeURIComponent(b.id)}/'+d+'.json',{method:'PUT',body:'{".sv":{"increment":1}}',keepalive:true}).then(r=>{if(r.ok)localStorage.setItem(k,d)}).catch(()=>{})}catch(e){}</script>
${pics.length ? `<script>fetch('${cfg.databaseUrl.replace(/\/$/, '')}/businessDirectory/photos/${encodeURIComponent(b.id)}.json?shallow=true',{cache:'no-store'}).then(r=>{if(!r.ok)throw 0;return r.json()}).then(d=>{const all=[...document.querySelectorAll('[data-slot]')];all.forEach(a=>{if(!d||!d[a.dataset.slot])a.remove()});const left=document.querySelector('[data-slot]'),c=document.querySelector('.cover');c.style.backgroundImage=left?'url('+left.getAttribute('href')+')':'';if(!left&&all.length)document.querySelector('.gallery').closest('section').remove()}).catch(()=>{})</script>` : ''}</body></html>`;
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
