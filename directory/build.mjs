// Builds one static page per published business, plus listings.json and sitemap.xml.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
const here = new URL('./', import.meta.url);
const cfg = JSON.parse(await readFile(new URL('config.json', here)));
const base = cfg.baseUrl.replace(/\/?$/, '/');
const res = await fetch(cfg.databaseUrl.replace(/\/$/, '') + '/businessDirectory/listings.json');
if (!res.ok) throw new Error('Firebase read failed: ' + res.status); // keeps the old pages
const data = (await res.json()) || {};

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
  list.push({ ...b, slug });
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
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}"><meta property="og:type" content="website">
<link rel="stylesheet" href="../../style.css">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script></head><body>
<header><a href="../../">Wise Decision Business Directory</a></header><main>
${logo ? `<img class="logo" src="${esc(logo)}" alt="${esc(b.businessName)} logo">` : ''}
<h1>${esc(b.businessName)}</h1>
<p>${esc(b.category)}</p><p class="badge">${b.verificationStatus === 'verified' ? 'Verified Business' : 'Listed on Wise Decision'}</p>
<p>${esc(b.description)}</p><nav>
${b.businessPhone ? btn('tel:' + intl(b.businessPhone).replace(/^/, '+'), 'Call business') : ''}
${b.whatsapp ? btn('https://wa.me/' + intl(b.whatsapp), 'WhatsApp business') : ''}
${where ? btn('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(b.businessName + ', ' + where), 'Get directions') : ''}
<button class="btn" id="share">Share profile</button></nav>
<dl>${row('Address', where)}${row('Phone', b.businessPhone)}${row('Email', b.businessEmail)}${row('Opening hours', b.openingHours)}
${link(b.website) ? `<dt>Website</dt><dd><a href="${esc(b.website)}" rel="nofollow noopener">${esc(b.website)}</a></dd>` : ''}</dl>
</main><footer>Powered by Wise Decision Software.</footer>
<script>share.onclick=()=>navigator.share?navigator.share({title:document.title,url:location.href}).catch(()=>{}):navigator.clipboard.writeText(location.href).then(()=>share.textContent='Link copied')</script></body></html>`;
  await mkdir(new URL(`business/${b.slug}/`, here), { recursive: true });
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
