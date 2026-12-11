/**
 * Crumbs Bakehouse - Google Apps Script edition (customer side).
 *
 * Pages (all served by doGet, picked with ?page=):
 *   (default) links     - the link hub
 *   pricelist           - menu & pricelist, read live from the Sheet
 *   order               - the pre-order form
 *
 * All data lives in the Google Sheet this script is attached to. See README.md.
 */

var SHEET_MENU = 'menu_items';
var SHEET_ZONES = 'delivery_zones';
var SHEET_DATES = 'open_batch_dates';
var SHEET_ORDERS = 'orders';
var SHEET_SETTINGS = 'settings';

var TIME_ZONE_WIB = 'Asia/Jakarta';
var MIN_LEAD_DAYS = 2; // an order for date D must be placed by the end of D-2 (WIB)
var CACHE_SECONDS = 60; // how long menu/zone/settings reads are cached
var CACHE_KEY = 'crumbs_catalog_v1';

var MAX_TEXT = 500;
var MAX_ITEM_LINES = 20;
var MAX_QTY = 99;

var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
var WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* ------------------------------------------------------------------ */
/* Web app entry                                                       */
/* ------------------------------------------------------------------ */

function doGet(e) {
  // JSON for the static website (GitHub Pages): menu, pricelist, dates, delivery options.
  if (e && e.parameter && e.parameter.api === 'site') {
    return jsonOut_({
      ok: true,
      order: getOrderPageData_(),
      pricelist: getPricelistItems_(),
      whatsappUrl: getWhatsAppAdminUrl_()
    });
  }
  var page = (e && e.parameter && e.parameter.page) || 'links';
  if (page === 'pricelist') {
    return renderPage_('pricelist', 'Menu & Pricelist - Crumbs Bakehouse', { items: getPricelistItems_() });
  }
  if (page === 'order') {
    return renderPage_('order', 'Pre-Order - Crumbs Bakehouse', { dataJson: safeJson_(getOrderPageData_()) });
  }
  if (page === 'admin') {
    // Only a login screen: the page holds no data until the password is accepted.
    return renderPage_('admin', 'Admin - Crumbs Bakehouse', {});
  }
  return renderPage_('links', 'Crumbs Bakehouse', { whatsappUrl: getWhatsAppAdminUrl_() });
}

// Orders from the static website arrive here as a JSON POST (sent as text/plain).
function doPost(e) {
  var input;
  try {
    input = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return jsonOut_({ ok: false, error: 'Invalid request.' });
  }
  return jsonOut_(submitOrder(input));
}

function jsonOut_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function renderPage_(file, title, vars) {
  var template = HtmlService.createTemplateFromFile(file);
  template.baseUrl = ScriptApp.getService().getUrl();
  template.headerImage = getHeaderImage_();
  Object.keys(vars || {}).forEach(function (key) {
    template[key] = vars[key];
  });
  return template
    .evaluate()
    .setTitle(title)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

// JSON that is safe to print inside a <script> tag.
function safeJson_(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/* ------------------------------------------------------------------ */
/* Sheet access                                                        */
/* ------------------------------------------------------------------ */

function getSpreadsheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function readTable_(sheetName) {
  var sheet = getSpreadsheet_().getSheetByName(sheetName);
  if (!sheet) {
    throw new Error('Missing sheet "' + sheetName + '". Run setupSheets() first.');
  }
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0].map(function (h) {
    return String(h).trim();
  });
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var isEmpty = row.every(function (cell) {
      return cell === '' || cell === null;
    });
    if (isEmpty) continue;
    var obj = { _row: r + 1 };
    for (var c = 0; c < headers.length; c++) {
      if (headers[c]) obj[headers[c]] = row[c];
    }
    rows.push(obj);
  }
  return rows;
}

function toDateString_(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(value, getSpreadsheet_().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  }
  var s = String(value).trim();
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[1] + '-' + m[2] + '-' + m[3] : s;
}

function isTruthy_(value) {
  if (value === true) return true;
  var s = String(value).trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === 'y' || s === '1';
}

function toNumber_(value, fallback) {
  var n = Number(value);
  return isFinite(n) && String(value).trim() !== '' ? n : fallback;
}

function clean_(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

/* ------------------------------------------------------------------ */
/* Business rules (ported 1:1 from the Next.js app's menuRules.ts)     */
/* ------------------------------------------------------------------ */

function isWholeCakeItem_(itemName) {
  return String(itemName).toLowerCase().indexOf('whole') !== -1;
}

function isMandatoryWholeCakeZone_(zoneName) {
  return String(zoneName).toLowerCase().indexOf('whole cake') !== -1;
}

function isAllowedWholeCakeZone_(zoneName) {
  var name = String(zoneName).toLowerCase();
  return (
    isMandatoryWholeCakeZone_(zoneName) ||
    name.indexOf('self order') !== -1 ||
    name.indexOf('self pick up') !== -1
  );
}

function isSameDayBikeZone_(zoneName) {
  return String(zoneName).toLowerCase().indexOf('sameday') !== -1;
}

function requiresPickupTime_(zoneName) {
  var name = String(zoneName).toLowerCase();
  return name.indexOf('self pick up') !== -1 || name.indexOf('self order') !== -1;
}

function zoneNeedsConfirmation_(zoneName) {
  return String(zoneName).toLowerCase().indexOf('confirm') !== -1;
}

function displayZoneName_(zoneName) {
  return String(zoneName)
    .replace(', confirm fee with admin)', ')')
    .replace(' (Confirm fee with admin)', '');
}

function getDiscountedPrice_(price, discountPercent) {
  var pct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  if (!pct) return price;
  return Math.round(price * (1 - pct / 100));
}

/* ------------------------------------------------------------------ */
/* Formatting + dates                                                  */
/* ------------------------------------------------------------------ */

function formatIDR_(amount) {
  var n = Math.round(Number(amount) || 0);
  var sign = n < 0 ? '-' : '';
  return sign + 'Rp ' + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function parseDateString_(date) {
  var parts = String(date).split('-').map(Number);
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

// "Saturday, 26 September 2026"
function formatDateLabel_(date) {
  var d = new Date(parseDateString_(date));
  return (
    WEEKDAY_NAMES[d.getUTCDay()] + ', ' + d.getUTCDate() + ' ' +
    MONTH_NAMES[d.getUTCMonth()] + ' ' + d.getUTCFullYear()
  );
}

function todayWIB_() {
  return Utilities.formatDate(new Date(), TIME_ZONE_WIB, 'yyyy-MM-dd');
}

function isWithinLeadTime_(date) {
  var daysAhead = (parseDateString_(date) - parseDateString_(todayWIB_())) / 86400000;
  return daysAhead >= MIN_LEAD_DAYS;
}

function getSelectableDates_(openDates) {
  return openDates
    .filter(isWithinLeadTime_)
    .sort()
    .map(function (date) {
      return { date: date, label: formatDateLabel_(date) };
    });
}

/* ------------------------------------------------------------------ */
/* Catalog (menu, zones, settings, open dates) - cached for 60s        */
/* ------------------------------------------------------------------ */

function getSettings_() {
  var settings = {
    whatsapp_number: '',
    qris_image_url: '',
    header_image_url: ''
  };
  readTable_(SHEET_SETTINGS).forEach(function (row) {
    var key = clean_(row.key);
    if (key) settings[key] = clean_(row.value);
  });
  settings.whatsapp_number = settings.whatsapp_number.replace(/[^0-9]/g, '');
  return settings;
}

function buildCatalog_() {
  var menu = readTable_(SHEET_MENU)
    .filter(function (row) {
      return clean_(row.name) !== '' && isTruthy_(row.active);
    })
    .map(function (row, index) {
      var price = toNumber_(row.price, 0);
      var discount = Math.min(100, Math.max(0, toNumber_(row.discount_percent, 0)));
      var effective = getDiscountedPrice_(price, discount);
      return {
        id: clean_(row.id) || 'row-' + row._row,
        name: clean_(row.name),
        price: effective,
        originalPrice: discount > 0 ? price : null,
        description: clean_(row.description),
        sizeLabel: clean_(row.size_label),
        allergens: clean_(row.allergens),
        imageUrl: clean_(row.image_url),
        isWholeCake: isWholeCakeItem_(row.name),
        sortOrder: toNumber_(row.sort_order, 9999),
        index: index
      };
    });

  var zones = readTable_(SHEET_ZONES)
    .filter(function (row) {
      return clean_(row.name) !== '';
    })
    .map(function (row) {
      var name = clean_(row.name);
      var fee = toNumber_(row.fee, 0);
      var cleanName = displayZoneName_(name);
      var noteMatch = cleanName.match(/^(.*?)\s*\((.*)\)$/);
      var sameDay = isSameDayBikeZone_(name);
      var needsConfirmation = zoneNeedsConfirmation_(name);
      var needsPickup = requiresPickupTime_(name);
      return {
        id: clean_(row.id) || 'row-' + row._row,
        name: name,
        fee: fee,
        displayName: cleanName,
        label: noteMatch ? noteMatch[1] : cleanName,
        note: noteMatch ? noteMatch[2] : sameDay ? 'Arrives within 6–8 hrs' : '',
        star: sameDay,
        needsConfirmation: needsConfirmation,
        requiresPickupTime: needsPickup,
        allowedForWholeCake: isAllowedWholeCakeZone_(name),
        feeText: needsConfirmation ? '(confirm fee with admin)' : needsPickup ? '' : formatIDR_(fee)
      };
    });

  var openDates = readTable_(SHEET_DATES)
    .map(function (row) {
      return toDateString_(row.date);
    })
    .filter(function (d) {
      return /^\d{4}-\d{2}-\d{2}$/.test(d);
    });

  return { menu: menu, zones: zones, openDates: openDates, settings: getSettings_() };
}

function getCatalog_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get(CACHE_KEY);
  if (cached) return JSON.parse(cached);
  var catalog = buildCatalog_();
  try {
    cache.put(CACHE_KEY, JSON.stringify(catalog), CACHE_SECONDS);
  } catch (err) {
    // Too large for the cache: just skip caching.
  }
  return catalog;
}

// Run this from the editor after editing the Sheet if you want changes to
// show up immediately instead of within a minute.
function clearCache() {
  CacheService.getScriptCache().remove(CACHE_KEY);
}

function getHeaderImage_() {
  var url = getCatalog_().settings.header_image_url;
  return url || HEADER_IMAGE_DATA_URI;
}

function getWhatsAppAdminUrl_() {
  var number = getCatalog_().settings.whatsapp_number;
  var text = "Halo Crumbs 👋 I'd like to order";
  return 'https://wa.me/' + number + '?text=' + encodeURIComponent(text);
}

function getPricelistItems_() {
  return getCatalog_()
    .menu.slice()
    .sort(function (a, b) {
      return a.sortOrder - b.sortOrder || a.index - b.index;
    })
    .map(function (item) {
      return {
        id: item.id,
        name: item.name,
        description: item.description,
        meta: [item.sizeLabel, item.allergens].filter(Boolean).join(' | '),
        imageUrl: item.imageUrl,
        onSale: item.originalPrice !== null,
        originalPriceText: item.originalPrice !== null ? formatIDR_(item.originalPrice) : '',
        priceText: formatIDR_(item.price)
      };
    });
}

function getOrderPageData_() {
  var catalog = getCatalog_();
  return {
    menu: catalog.menu
      .slice()
      .sort(function (a, b) {
        return a.index - b.index;
      })
      .map(function (item) {
        return {
          id: item.id,
          name: item.name,
          price: item.price,
          originalPrice: item.originalPrice,
          isWholeCake: item.isWholeCake,
          imageUrl: item.imageUrl
        };
      }),
    zones: catalog.zones,
    dates: getSelectableDates_(catalog.openDates),
    whatsappNumber: catalog.settings.whatsapp_number
  };
}

/* ------------------------------------------------------------------ */
/* Order submission (called from the browser via google.script.run)    */
/* ------------------------------------------------------------------ */

function limitText_(value) {
  return clean_(value).substring(0, MAX_TEXT);
}

// Cells that start with = or @ can be run as formulas by Sheets; the
// orders columns are plain-text formatted already, this is a second layer.
function safeCell_(value) {
  var s = String(value === null || value === undefined ? '' : value);
  return /^[=@]/.test(s) ? "'" + s : s;
}

function submitOrder(input) {
  try {
    return submitOrderImpl_(input || {});
  } catch (err) {
    Logger.log(err && err.stack ? err.stack : String(err));
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

function submitOrderImpl_(input) {
  var customerName = limitText_(input.customerName);
  var contact = limitText_(input.contact);
  if (!customerName || !contact) {
    return { ok: false, error: 'Please provide your name and WhatsApp number.' };
  }

  var deliveryName = limitText_(input.deliveryName);
  var deliveryPhone = limitText_(input.deliveryPhone);
  var deliveryAddress = limitText_(input.deliveryAddress);
  if (!deliveryName || !deliveryPhone || !deliveryAddress) {
    return { ok: false, error: 'Please fill in the delivery name, phone number, and address.' };
  }

  var rawItems = Array.isArray(input.items) ? input.items : [];
  var selected = rawItems
    .map(function (line) {
      return {
        menuItemId: clean_(line && line.menuItemId),
        qty: Math.floor(Number(line && line.qty)),
        topper: limitText_(line && line.topper)
      };
    })
    .filter(function (line) {
      return line.menuItemId && line.qty > 0;
    });
  if (selected.length === 0) {
    return { ok: false, error: 'Please select at least one item.' };
  }
  if (selected.length > MAX_ITEM_LINES || selected.some(function (l) { return l.qty > MAX_QTY; })) {
    return { ok: false, error: 'That order is too large. Please contact us on WhatsApp.' };
  }

  var batchDate = clean_(input.batchDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(batchDate) || !isWithinLeadTime_(batchDate)) {
    return {
      ok: false,
      error: 'That batch date no longer has enough lead time (orders need to be placed at least 2 days ahead). Please pick another date.'
    };
  }

  // Authoritative data: read fresh from the Sheet, never from the cache.
  var catalog = buildCatalog_();
  if (catalog.openDates.indexOf(batchDate) === -1) {
    return { ok: false, error: 'That batch date is not open for pre-order. Please pick another date.' };
  }

  var items = [];
  for (var i = 0; i < selected.length; i++) {
    var sel = selected[i];
    var menuItem = null;
    for (var m = 0; m < catalog.menu.length; m++) {
      if (catalog.menu[m].id === sel.menuItemId) menuItem = catalog.menu[m];
    }
    if (!menuItem) {
      return { ok: false, error: 'One of the selected items is no longer available.' };
    }
    var line = {
      menu_item_id: menuItem.id,
      name: menuItem.name,
      price: menuItem.price,
      qty: sel.qty
    };
    if (sel.topper && menuItem.isWholeCake) line.topper = sel.topper;
    items.push(line);
  }

  var zoneId = clean_(input.zoneId);
  var zone = null;
  for (var z = 0; z < catalog.zones.length; z++) {
    if (catalog.zones[z].id === zoneId) zone = catalog.zones[z];
  }

  var hasWholeCake = items.some(function (item) {
    return isWholeCakeItem_(item.name);
  });
  if (hasWholeCake && (!zone || !zone.allowedForWholeCake)) {
    return {
      ok: false,
      error: 'Whole cake orders can only use Instant Car, Self Order, or Self Pick Up. Please reselect one of those.'
    };
  }

  var pickupTime = limitText_(input.pickupTime);
  if (zone && zone.requiresPickupTime && !pickupTime) {
    return { ok: false, error: 'Please provide a pick-up time estimation.' };
  }

  var deliveryFee = 0;
  if (zoneId) {
    if (!zone) return { ok: false, error: 'Invalid delivery option selected.' };
    deliveryFee = zone.fee;
  }

  var itemsTotal = items.reduce(function (sum, item) {
    return sum + item.price * item.qty;
  }, 0);
  var grandTotal = itemsTotal + deliveryFee;

  // A customer who goes back from the payment page and changes their order
  // updates the order they just placed instead of creating a duplicate.
  var cache = CacheService.getScriptCache();
  var replaceId = clean_(input.replaceId);
  var replaceToken = clean_(input.replaceToken);
  var canReplace = !!(replaceId && replaceToken && cache.get('edit_' + replaceId) === replaceToken);

  var orderId = canReplace ? replaceId : Utilities.getUuid();
  var createdAt = Utilities.formatDate(new Date(), TIME_ZONE_WIB, 'yyyy-MM-dd HH:mm:ss');
  var itemsText = items
    .map(function (item) {
      return item.qty + 'x ' + item.name + (item.topper ? ' (Topper: "' + item.topper + '")' : '');
    })
    .join('; ');

  var row = [
    orderId,
    createdAt,
    batchDate,
    customerName,
    contact,
    itemsText,
    grandTotal,
    false, // paid
    'Pending', // status
    deliveryName,
    deliveryPhone,
    deliveryAddress,
    zone && zone.requiresPickupTime ? pickupTime : '',
    zone ? displayZoneName_(zone.name) : '',
    deliveryFee,
    itemsTotal,
    limitText_(input.notes),
    limitText_(input.greetingCard),
    zoneId,
    JSON.stringify(items)
  ].map(function (cell, idx) {
    // idx 6, 7, 14, 15 are numbers / the checkbox: leave them alone.
    return idx === 6 || idx === 7 || idx === 14 || idx === 15 ? cell : safeCell_(cell);
  });

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ordersSheet = getSpreadsheet_().getSheetByName(SHEET_ORDERS);
    var existingRow = 0;
    if (canReplace) {
      var ids = ordersSheet.getRange(1, 1, Math.max(ordersSheet.getLastRow(), 1), 8).getValues();
      for (var r = 1; r < ids.length; r++) {
        // Only an order that is not marked paid yet can be changed.
        if (String(ids[r][0]) === orderId && !isTruthy_(ids[r][7])) {
          existingRow = r + 1;
          row[1] = ids[r][1]; // keep the original order time
        }
      }
    }
    if (existingRow) {
      ordersSheet.getRange(existingRow, 1, 1, row.length).setValues([row]);
    } else {
      if (canReplace) { orderId = Utilities.getUuid(); row[0] = orderId; }
      ordersSheet.appendRow(row);
      // Tick box for "paid", only on the row we just added.
      ordersSheet.getRange(ordersSheet.getLastRow(), 8).insertCheckboxes();
    }
  } finally {
    lock.releaseLock();
  }

  var editToken = Utilities.getUuid();
  cache.put('edit_' + orderId, editToken, 21600);

  return {
    ok: true,
    order: {
      id: orderId,
      editToken: editToken,
      items: items,
      itemsTotal: itemsTotal,
      deliveryFee: deliveryFee,
      grandTotal: grandTotal,
      qrCodeUrl: catalog.settings.qris_image_url,
      whatsappNumber: catalog.settings.whatsapp_number
    }
  };
}

/* ------------------------------------------------------------------ */
/* Helper you can run from the editor to check the setup               */
/* ------------------------------------------------------------------ */

function checkSetup() {
  var catalog = buildCatalog_();
  var upcoming = getSelectableDates_(catalog.openDates).length;
  var lines = [
    'Menu items (active): ' + catalog.menu.length,
    'Delivery options: ' + catalog.zones.length,
    'Open dates you can still order for: ' + upcoming,
    'WhatsApp number: ' + (catalog.settings.whatsapp_number || 'MISSING - fill it in on the settings sheet'),
    'QRIS image URL: ' + (catalog.settings.qris_image_url || 'MISSING - fill it in on the settings sheet'),
    'Web app URL: ' + (ScriptApp.getService().getUrl() || 'not deployed yet')
  ];
  if (upcoming === 0) {
    lines.push('WARNING: no orderable dates - add dates to open_batch_dates (at least 2 days ahead).');
  }
  Logger.log(lines.join('\n'));
  return lines.join('\n');
}
