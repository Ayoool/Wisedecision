// The body of a business page. Used by build.mjs and by the live page, so both look the same.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const link = u => /^https?:\/\//i.test(u || '') ? u : '';
export const image = u => link(u) || (/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i.test(u || '') ? u : '');
export const intl = p => { const d = String(p).replace(/\D/g, ''); return d.startsWith('0') ? '234' + d.slice(1) : d; };

export function render(b, pics) {
  const place = [b.city, b.state].filter(Boolean).join(', ');
  const where = [b.businessAddress, b.city, b.state, b.country].filter(Boolean).join(', ');
  const logo = image(b.logoUrl);
  const btn = (href, text) => `<a class="btn" href="${esc(href)}" rel="nofollow noopener">${esc(text)}</a>`;
  const row = (k, v) => v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : '';
  const card = (title, body) => `<section class="card"><h2>${title}</h2>${body}</section>`;
  const links = Object.entries(b.socialLinks || {}).filter(([, u]) => link(u));
  const branches = Object.values(b.branches || {});
  return `<div class="cover"${pics.length ? ` style="background-image:url('${esc(pics[0])}')"` : ''}></div>
<section class="card intro">
<div class="avatar">${logo ? `<img src="${esc(logo)}" alt="${esc(b.businessName)} logo">` : esc(String(b.businessName).charAt(0))}</div>
<h1>${esc(b.businessName)}</h1>
<p class="muted">${esc([b.category, place].filter(Boolean).join(' · '))}</p>
<p class="badge">${b.verificationStatus === 'verified' ? '✔ Verified Business' : 'Listed on Wise Decision'}</p>
<nav>${b.businessPhone ? btn('tel:+' + intl(b.businessPhone), '📞 Call') : ''}
${b.whatsapp ? btn('https://wa.me/' + intl(b.whatsapp), '💬 WhatsApp') : ''}
${where ? btn('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(b.businessName + ', ' + where), '📍 Directions') : ''}
<button class="btn" id="share">↗ Share</button></nav></section>
${b.description ? card('About', `<p>${esc(b.description)}</p>`) : ''}
${pics.length ? card('Photos', `<div class="gallery">${pics.map((p, k) => `<img src="${esc(p)}" loading="lazy" alt="${esc(b.businessName)} photo ${k + 1}">`).join('')}</div>`) : ''}
${links.length ? card('Follow us', `<nav>${links.map(([n, u]) => btn(u, n)).join('')}</nav>`) : ''}
${branches.length ? card('Our branches', `<dl>${branches.map(x => `<dt>${esc(x.name)}</dt><dd>${esc(x.address)}${x.phone ? `<br><a href="tel:+${intl(x.phone)}">${esc(x.phone)}</a>` : ''}</dd>`).join('')}</dl>`) : ''}
${card('Contact and location', `<dl>${row('Address', where)}${row('Phone', b.businessPhone)}${row('Email', b.businessEmail)}${row('Opening hours', b.openingHours)}
${link(b.website) ? `<dt>Website</dt><dd><a href="${esc(b.website)}" rel="nofollow noopener">${esc(b.website)}</a></dd>` : ''}</dl>`)}
<aside class="cta"><small>Wise Decision Cloud POS</small><h2>Your business deserves to be found too</h2><p>Manage sales and stock, and get your own page in this directory.</p><a href="../../../app.html?action=register">Register your business →</a></aside>`;
}
