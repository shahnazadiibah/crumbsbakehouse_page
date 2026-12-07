/**
 * Crumbs Bakehouse - Google Apps Script edition: owner-only admin (orders).
 *
 * Page:  .../exec?page=admin   (a login screen; the page itself holds no data)
 *
 * The password lives in Project Settings > Script properties > ADMIN_PASSWORD
 * (never in the code). Logging in gives a random session token that is kept
 * in the script cache for 6 hours; every admin call below must present it.
 */

var ADMIN_TOKEN_TTL = 21600; // seconds, 6 hours = the CacheService maximum
var ADMIN_MAX_FAILS = 5;
var ADMIN_LOCK_SECONDS = 300;
var ADMIN_FAIL_KEY = 'crumbs_admin_fails';
var ADMIN_STATUSES = ['Pending', 'Done'];

/* ------------------------------------------------------------------ */
/* Login                                                               */
/* ------------------------------------------------------------------ */

function sameString_(a, b) {
  a = String(a);
  b = String(b);
  var diff = a.length ^ b.length;
  var len = Math.max(a.length, b.length);
  for (var i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function adminLogin(password) {
  try {
    var expected = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
    if (!expected) {
      return { ok: false, error: 'No admin password is set yet. Add ADMIN_PASSWORD in Project Settings > Script properties.' };
    }
    var cache = CacheService.getScriptCache();
    var fails = Number(cache.get(ADMIN_FAIL_KEY)) || 0;
    if (fails >= ADMIN_MAX_FAILS) {
      return { ok: false, error: 'Too many wrong attempts. Try again in a few minutes.' };
    }
    if (!sameString_(password || '', expected)) {
      cache.put(ADMIN_FAIL_KEY, String(fails + 1), ADMIN_LOCK_SECONDS);
      return { ok: false, error: 'Wrong password.' };
    }
    cache.remove(ADMIN_FAIL_KEY);
    var token = Utilities.getUuid() + Utilities.getUuid();
    cache.put('crumbs_admin_' + token, '1', ADMIN_TOKEN_TTL);
    return { ok: true, token: token };
  } catch (err) {
    Logger.log(err && err.stack ? err.stack : String(err));
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

function adminLogout(token) {
  if (token) CacheService.getScriptCache().remove('crumbs_admin_' + token);
  return { ok: true };
}

// Runs fn only for a valid session. Returns { ok:false, auth:true } otherwise.
function adminGuard_(token, fn) {
  try {
    if (!token || !CacheService.getScriptCache().get('crumbs_admin_' + token)) {
      return { ok: false, auth: true, error: 'Your session expired. Please log in again.' };
    }
    return fn();
  } catch (err) {
    Logger.log(err && err.stack ? err.stack : String(err));
    // Only a logged-in admin reaches this point, so the real reason is shown to help fix it.
    return { ok: false, error: 'Something went wrong: ' + (err && err.message ? err.message : String(err)) };
  }
}

/* ------------------------------------------------------------------ */
/* Reading orders                                                      */
/* ------------------------------------------------------------------ */

function parseItems_(json) {
  try {
    var parsed = JSON.parse(String(json));
    return Array.isArray(parsed) ? parsed : null;
  } catch (e) {
    return null;
  }
}

function orderToJson_(row) {
  var batch = toDateString_(row.batch_date);
  return {
    id: clean_(row.id),
    createdAt: clean_(row.created_at),
    batchDate: batch,
    batchLabel: /^\d{4}-\d{2}-\d{2}$/.test(batch) ? formatDateLabel_(batch) : batch,
    customerName: clean_(row.customer_name),
    contact: clean_(row.contact),
    itemsText: clean_(row.items),
    items: parseItems_(row.items_json), // null = not editable (row added by hand)
    grandTotal: toNumber_(row.grand_total, 0),
    itemsTotal: toNumber_(row.items_total, 0),
    deliveryFee: toNumber_(row.delivery_fee, 0),
    paid: isTruthy_(row.paid),
    status: clean_(row.status) === 'Done' ? 'Done' : 'Pending',
    deliveryName: clean_(row.delivery_name),
    deliveryPhone: clean_(row.delivery_phone),
    deliveryAddress: clean_(row.delivery_address),
    pickupTime: clean_(row.pickup_time),
    deliveryOption: clean_(row.delivery_option),
    notes: clean_(row.notes),
    greetingCard: clean_(row.greeting_card)
  };
}

function adminGetData(token) {
  return adminGuard_(token, function () {
    var orders = readTable_(SHEET_ORDERS)
      .filter(function (row) { return clean_(row.id); })
      .map(orderToJson_);
    var menu = getCatalog_().menu.map(function (m) {
      return { id: m.id, name: m.name, price: m.price };
    });
    var result = adminExtraData_(); // inventory, recipes, menu details, finance, dates, notes
    result.ok = true;
    result.orders = orders;
    result.menu = menu;
    result.today = todayWIB_();
    return result;
  });
}

/* ------------------------------------------------------------------ */
/* Changing orders                                                     */
/* ------------------------------------------------------------------ */

function orderColumns_(sheet) {
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var cols = {};
  headers.forEach(function (h, i) {
    cols[String(h).trim()] = i + 1;
  });
  return cols;
}

function findOrderRow_(sheet, id) {
  var last = sheet.getLastRow();
  if (last < 2 || !id) return 0;
  var ids = sheet.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return 0;
}

// Runs fn(sheet, row, cols) under the script lock for the order with this id.
function withOrderRow_(id, fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = getSpreadsheet_().getSheetByName(SHEET_ORDERS);
    var row = findOrderRow_(sheet, id);
    if (!row) return { ok: false, error: 'That order was not found. It may have been deleted. Refresh the list.' };
    return fn(sheet, row, orderColumns_(sheet));
  } finally {
    lock.releaseLock();
  }
}

// field is one of: paid, status, batch_date
function adminSetField(token, id, field, value) {
  return adminGuard_(token, function () {
    if (field === 'paid') {
      value = value === true;
    } else if (field === 'status') {
      if (ADMIN_STATUSES.indexOf(value) === -1) return { ok: false, error: 'Invalid status.' };
    } else if (field === 'batch_date') {
      value = clean_(value);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return { ok: false, error: 'Please use a date like 2026-12-19.' };
    } else {
      return { ok: false, error: 'That field cannot be changed.' };
    }
    return withOrderRow_(id, function (sheet, row, cols) {
      sheet.getRange(row, cols[field]).setValue(value);
      return { ok: true };
    });
  });
}

// patch: { items:[{menu_item_id, qty}], notes, deliveryName, deliveryPhone, deliveryAddress }
// Prices of lines already on the order are kept; newly added items use the
// current menu price. Totals are always recomputed here.
function adminUpdateOrder(token, id, patch) {
  return adminGuard_(token, function () {
    patch = patch || {};
    return withOrderRow_(id, function (sheet, row, cols) {
      var values = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
      var current = {};
      Object.keys(cols).forEach(function (name) {
        current[name] = values[cols[name] - 1];
      });

      var updates = {};

      if (patch.items) {
        var stored = parseItems_(current.items_json);
        if (!stored) return { ok: false, error: 'This order was added by hand, so its items cannot be edited here. Edit the sheet instead.' };
        var menu = getCatalog_().menu;
        var items = [];
        for (var i = 0; i < patch.items.length; i++) {
          var line = patch.items[i] || {};
          var qty = Math.floor(Number(line.qty));
          if (!(qty > 0)) continue; // quantity 0 removes the line
          if (qty > MAX_QTY) return { ok: false, error: 'Quantity is too large.' };
          var menuId = clean_(line.menu_item_id);
          var existing = null;
          stored.forEach(function (s) {
            if (!existing && s.menu_item_id === menuId) existing = s;
          });
          if (existing) {
            var kept = { menu_item_id: existing.menu_item_id, name: existing.name, price: existing.price, qty: qty };
            if (existing.topper) kept.topper = existing.topper;
            items.push(kept);
          } else {
            var found = null;
            menu.forEach(function (m) {
              if (m.id === menuId) found = m;
            });
            if (!found) return { ok: false, error: 'One of the items is no longer on the menu.' };
            items.push({ menu_item_id: found.id, name: found.name, price: found.price, qty: qty });
          }
        }
        if (items.length === 0) return { ok: false, error: 'An order needs at least one item. Use Delete to remove the order.' };
        if (items.length > MAX_ITEM_LINES) return { ok: false, error: 'Too many item lines.' };

        var itemsTotal = items.reduce(function (sum, it) { return sum + it.price * it.qty; }, 0);
        var fee = toNumber_(current.delivery_fee, 0);
        updates.items = items
          .map(function (it) {
            return it.qty + 'x ' + it.name + (it.topper ? ' (Topper: "' + it.topper + '")' : '');
          })
          .join('; ');
        updates.items_total = itemsTotal;
        updates.grand_total = itemsTotal + fee;
        updates.items_json = JSON.stringify(items);
      }

      if (patch.notes !== undefined) updates.notes = limitText_(patch.notes);
      if (patch.deliveryName !== undefined) updates.delivery_name = limitText_(patch.deliveryName);
      if (patch.deliveryPhone !== undefined) updates.delivery_phone = limitText_(patch.deliveryPhone);
      if (patch.deliveryAddress !== undefined) updates.delivery_address = limitText_(patch.deliveryAddress);

      var numeric = { items_total: true, grand_total: true };
      Object.keys(updates).forEach(function (name) {
        if (!cols[name]) return;
        var cell = numeric[name] ? updates[name] : safeCell_(updates[name]);
        sheet.getRange(row, cols[name]).setValue(cell);
      });
      return { ok: true };
    });
  });
}

function adminDeleteOrder(token, id) {
  return adminGuard_(token, function () {
    return withOrderRow_(id, function (sheet, row) {
      sheet.deleteRow(row);
      return { ok: true };
    });
  });
}
