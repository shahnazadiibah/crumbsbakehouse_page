// Builds the static customer website (link hub, menu, order form) into ../docs
// for GitHub Pages, from the same templates the Apps Script pages use.
// The pages get their data from, and send orders to, the Apps Script web app.
//
// Run from the repo root:   node apps-script/build-site.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// The Apps Script web app URL (Deploy > Manage deployments). Change it here if it ever changes.
const API_URL = 'https://script.google.com/macros/s/AKfycbyvg3Eq6U9B1TybKG9608OKqEx8iumlcXDkcMUIBm90SI3Zn4XvZRlKNeMCnbvVvZs1LA/exec';
const FALLBACK_WHATSAPP = '6281776440508';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', 'docs');
const read = (f) => fs.readFileSync(path.join(here, f), 'utf8');
fs.mkdirSync(out, { recursive: true });

function must(src, find, label) {
  if (!src.includes(find)) throw new Error('build-site: could not find ' + label);
  return src;
}

// ---- shared assets -------------------------------------------------------
const styleHtml = read('style.html');
const fontLinks = styleHtml.slice(0, styleHtml.indexOf('<style>')).trim();
const css = styleHtml.slice(styleHtml.indexOf('<style>') + 7, styleHtml.lastIndexOf('</style>'));
fs.writeFileSync(path.join(out, 'style.css'), css.trim() + `
  .site-loading { text-align: center; color: #78716c; font-size: 14px; padding: 24px 0; }
  .site-loading button { margin-top: 10px; }
`);

const headerSrc = read('HeaderImage.gs').match(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/);
if (!headerSrc) throw new Error('build-site: header image not found');
fs.writeFileSync(path.join(out, 'header.jpg'), Buffer.from(headerSrc[1], 'base64'));

fs.writeFileSync(path.join(out, 'site.js'), `// Shared by every page of the static site.
var CRUMBS_API = ${JSON.stringify(API_URL)};
var CRUMBS_WHATSAPP = 'https://wa.me/${FALLBACK_WHATSAPP}?text=' + encodeURIComponent("Halo Crumbs \\ud83d\\udc4b I'd like to order");
var CRUMBS_CACHE_KEY = 'crumbs_site_v1';

function crumbsCached() {
  try { return JSON.parse(localStorage.getItem(CRUMBS_CACHE_KEY) || 'null'); } catch (e) { return null; }
}

// Calls done(site) with fresh data from Apps Script; fail() if it can't be reached.
function loadSite(done, fail) {
  fetch(CRUMBS_API + '?api=site')
    .then(function (r) { return r.json(); })
    .then(function (site) {
      if (!site || !site.ok) throw new Error('bad response');
      try { localStorage.setItem(CRUMBS_CACHE_KEY, JSON.stringify(site)); } catch (e) {}
      done(site);
    })
    .catch(function () { if (fail) fail(); });
}

function crumbsEsc(v) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
`);

const head = (title) => `<meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
    ${fontLinks}
    <link rel="stylesheet" href="style.css">
    <script src="site.js"></script>`;

// ---- link hub ------------------------------------------------------------
let links = read('links.html');
links = must(links, "<?!= include('style') ?>", 'links style include')
  .replace('<base target="_top">\n    <meta charset="utf-8">\n    ', '')
  .replace("<?!= include('style') ?>", head('Crumbs Bakehouse'))
  .replace('<?!= headerImage ?>', 'header.jpg')
  .replace('<?= baseUrl ?>?page=pricelist', 'menu.html')
  .replace('<?= baseUrl ?>?page=order', 'order.html')
  .replace('<?= whatsappUrl ?>', '#" id="waLink');
links = must(links, '</body>', 'links body').replace('</body>', `<script>
      (function () {
        var a = document.getElementById('waLink');
        function set(url) { if (url) a.href = url; }
        set(CRUMBS_WHATSAPP);
        var cached = crumbsCached();
        if (cached) set(cached.whatsappUrl);
        loadSite(function (site) { set(site.whatsappUrl); });
      })();
    </script>
  </body>`);
if (links.includes('<?')) throw new Error('build-site: links still has template code');
fs.writeFileSync(path.join(out, 'index.html'), links);

// ---- menu & pricelist ----------------------------------------------------
const priceTpl = read('pricelist.html');
const cardStart = priceTpl.indexOf('<div class="menu-list">');
const cardEnd = priceTpl.indexOf('<a class="back-link"');
const menu = `<!DOCTYPE html>
<html>
  <head>
    ${head('Menu &amp; Pricelist - Crumbs Bakehouse')}
  </head>
  <body>
    <div class="page">
      <header class="header price-header">
        <img class="hero" src="header.jpg" alt="Crumbs Bakehouse">
        <h1 class="brand">Menu &amp; Pricelist</h1>
      </header>

      <div class="menu-list" id="menuList"><p class="site-loading">Loading the menu...</p></div>

      <a class="back-link" href="index.html">&larr; Back</a>
    </div>
    <script>
      (function () {
        var list = document.getElementById('menuList');
        var PHOTO_EMPTY = '<div class="menu-photo-empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg></div>';
        function render(items) {
          if (!items.length) { list.innerHTML = '<p class="empty-note">No items available right now.</p>'; return; }
          list.innerHTML = items.map(function (item) {
            return '<div class="menu-card"><div class="menu-text">' +
              '<h2 class="menu-name">' + crumbsEsc(item.name) + '</h2>' +
              (item.description ? '<p class="menu-desc">' + crumbsEsc(item.description) + '</p>' : '') +
              (item.meta ? '<p class="menu-meta">' + crumbsEsc(item.meta) + '</p>' : '') +
              '<p class="menu-price">' + (item.onSale ? '<span class="was">' + crumbsEsc(item.originalPriceText) + '</span> ' : '') +
              '<span class="now' + (item.onSale ? ' sale' : '') + '">' + crumbsEsc(item.priceText) + '</span></p></div>' +
              (item.imageUrl ? '<img class="menu-photo" src="' + crumbsEsc(item.imageUrl) + '" alt="' + crumbsEsc(item.name) + '" loading="lazy">' : PHOTO_EMPTY) +
              '</div>';
          }).join('');
        }
        var cached = crumbsCached();
        if (cached) render(cached.pricelist);
        loadSite(function (site) { render(site.pricelist); }, function () {
          if (!cached) list.innerHTML = '<p class="site-loading">Could not load the menu. Please check your connection and reload.</p>';
        });
      })();
    </script>
  </body>
</html>
`;
if (cardStart < 0 || cardEnd < 0) throw new Error('build-site: pricelist layout changed');
fs.writeFileSync(path.join(out, 'menu.html'), menu);

// ---- order form ----------------------------------------------------------
let order = read('order.html');
order = must(order, "<?!= include('style') ?>", 'order style include')
  .replace('<base target="_top">\n    <meta charset="utf-8">\n    ', '')
  .replace("<?!= include('style') ?>", head('Pre-Order - Crumbs Bakehouse') + `
    <style>#orderForm.waiting { display: none; }</style>
    <script>
      // Same interface the page uses inside Apps Script, but sends the order over the network.
      window.google = { script: { run: (function () {
        function make(ok, fail) {
          return {
            withSuccessHandler: function (f) { return make(f, fail); },
            withFailureHandler: function (f) { return make(ok, f); },
            submitOrder: function (payload) {
              fetch(CRUMBS_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) })
                .then(function (r) { return r.json(); })
                .then(function (res) { if (ok) ok(res); }, function (err) { if (fail) fail(err); });
            }
          };
        }
        return make(null, null);
      })() } };
    </script>`)
  .replace('<?!= headerImage ?>', 'header.jpg');
order = must(order, '<form id="orderForm" class="card" novalidate>', 'order form tag')
  .replace('<form id="orderForm" class="card" novalidate>', '<p class="site-loading" id="siteLoading">Loading the menu...</p>\n      <form id="orderForm" class="card waiting" novalidate>');
order = must(order, '      (function () {\n        var DATA = <?!= dataJson ?>;', 'order data line')
  .replace('      (function () {\n        var DATA = <?!= dataJson ?>;', '      function startOrderPage(SITE_DATA) {\n      (function () {\n        var DATA = SITE_DATA;');
const closeAt = order.lastIndexOf('      })();\n    </script>');
if (closeAt < 0) throw new Error('build-site: order script end not found');
order = order.slice(0, closeAt) + `      })();
      }
      (function boot() {
        var loading = document.getElementById('siteLoading');
        loading.textContent = 'Loading the menu...';
        loadSite(function (site) {
          loading.hidden = true;
          document.getElementById('orderForm').classList.remove('waiting');
          startOrderPage(site.order);
        }, function () {
          loading.innerHTML = 'Could not load the order form. Please check your connection.<br><button type="button" class="btn" id="retryLoad">Try again</button>';
          document.getElementById('retryLoad').addEventListener('click', boot);
        });
      })();
    </script>` + order.slice(closeAt + '      })();\n    </script>'.length);
if (order.includes('<?')) throw new Error('build-site: order still has template code');
fs.writeFileSync(path.join(out, 'order.html'), order);

fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log('Built docs/: index.html, menu.html, order.html, style.css, site.js, header.jpg');
