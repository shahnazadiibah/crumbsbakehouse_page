// Shared by every page of the static site.
var CRUMBS_API = "https://script.google.com/macros/s/AKfycbyvg3Eq6U9B1TybKG9608OKqEx8iumlcXDkcMUIBm90SI3Zn4XvZRlKNeMCnbvVvZs1LA/exec";
var CRUMBS_WHATSAPP = 'https://wa.me/6281776440508?text=' + encodeURIComponent("Halo Crumbs \ud83d\udc4b I'd like to order");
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
