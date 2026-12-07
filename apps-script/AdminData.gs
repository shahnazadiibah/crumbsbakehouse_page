/**
 * Crumbs Bakehouse - Apps Script edition: admin data for the extra tabs
 * (Inventory, COGS recipes, Menu & Pricelist, Finance, pre-order dates,
 * notes, manual orders). Every function here is guarded by the admin
 * session (see adminGuard_ in Admin.gs).
 */

var SHEET_INGREDIENTS = 'ingredients';
var SHEET_RECIPES = 'recipes';
var SHEET_PACKAGING = 'packaging_items';
var SHEET_PACKAGING_RECIPES = 'packaging_recipes';
var SHEET_BATCHES = 'batch_history';
var SHEET_NOTES = 'admin_notes';

var NOTE_IDS = ['main', 'inventory'];
var MAX_NOTE = 20000;

// What each editable table lets the admin change, and how each value is cleaned.
var ADMIN_TABLES = {
  ingredients: {
    sheet: SHEET_INGREDIENTS,
    recipeSheet: SHEET_RECIPES,
    recipeKey: 'ingredient_id',
    fields: { name: 'name', unit: 'text', cost_per_unit: 'num', stock: 'num', reorder_threshold: 'num', brand_supplier: 'text', remark: 'text' }
  },
  packaging_items: {
    sheet: SHEET_PACKAGING,
    recipeSheet: SHEET_PACKAGING_RECIPES,
    recipeKey: 'packaging_item_id',
    fields: { name: 'name', unit: 'text', cost_per_unit: 'num', stock: 'num', brand_supplier: 'text', remark: 'text' }
  },
  menu_items: {
    sheet: SHEET_MENU,
    fields: { name: 'name', price: 'num', discount_percent: 'pct', description: 'long', size_label: 'text', allergens: 'text', image_url: 'text' }
  }
};

function numOrNull_(value) {
  if (value === '' || value === null || value === undefined) return null;
  var n = Number(value);
  return isFinite(n) ? n : null;
}

function cleanField_(kind, value) {
  if (kind === 'num') {
    var n = numOrNull_(value);
    if (n === null || n < 0) return { error: 'Please enter a number that is 0 or more.' };
    return { value: n };
  }
  if (kind === 'pct') {
    var p = numOrNull_(value);
    if (p === null) return { error: 'Please enter a discount between 0 and 100.' };
    return { value: Math.min(100, Math.max(0, p)) };
  }
  if (kind === 'name') {
    var name = limitText_(value);
    if (!name) return { error: 'A name is required.' };
    return { value: safeCell_(name) };
  }
  if (kind === 'long') return { value: safeCell_(clean_(value).substring(0, 1000)) };
  return { value: safeCell_(limitText_(value)) };
}

function headerIndex_(sheet) {
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var cols = {};
  headers.forEach(function (h, i) { cols[String(h).trim()] = i + 1; });
  return cols;
}

function requireSheet_(name) {
  var sheet = getSpreadsheet_().getSheetByName(name);
  if (!sheet) throw new Error('Missing sheet "' + name + '". Run setupSheets() once more, then reload this page.');
  return sheet;
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Everything the admin tabs need, in one read                         */
/* ------------------------------------------------------------------ */

function adminExtraData_() {
  var ingredients = readTable_(SHEET_INGREDIENTS).map(function (r) {
    return {
      id: clean_(r.id), name: clean_(r.name), unit: clean_(r.unit),
      cost: toNumber_(r.cost_per_unit, 0), stock: toNumber_(r.stock, 0),
      brand: clean_(r.brand_supplier), remark: clean_(r.remark)
    };
  });
  var packaging = readTable_(SHEET_PACKAGING).map(function (r) {
    return {
      id: clean_(r.id), name: clean_(r.name), unit: clean_(r.unit),
      cost: toNumber_(r.cost_per_unit, 0), stock: toNumber_(r.stock, 0),
      brand: clean_(r.brand_supplier), remark: clean_(r.remark)
    };
  });
  var recipes = readTable_(SHEET_RECIPES).map(function (r) {
    return { menuItemId: clean_(r.menu_item_id), itemId: clean_(r.ingredient_id), qty: toNumber_(r.qty_per_unit, 0) };
  });
  var packagingRecipes = readTable_(SHEET_PACKAGING_RECIPES).map(function (r) {
    return { menuItemId: clean_(r.menu_item_id), itemId: clean_(r.packaging_item_id), qty: toNumber_(r.qty_per_unit, 0) };
  });
  var menuAdmin = readTable_(SHEET_MENU).map(function (r) {
    return {
      id: clean_(r.id), name: clean_(r.name), price: toNumber_(r.price, 0),
      discount: toNumber_(r.discount_percent, 0), active: isTruthy_(r.active),
      description: clean_(r.description), sizeLabel: clean_(r.size_label),
      allergens: clean_(r.allergens), imageUrl: clean_(r.image_url)
    };
  }).filter(function (m) { return m.id; });
  var batches = readTable_(SHEET_BATCHES).map(function (r) {
    return {
      id: clean_(r.id), batchDate: toDateString_(r.batch_date), revenue: toNumber_(r.revenue, 0),
      ingredientCost: toNumber_(r.ingredient_cost, 0), packagingCost: toNumber_(r.packaging_cost, 0),
      otherCosts: toNumber_(r.other_costs, 0), otherCostsNote: clean_(r.other_costs_note), profit: toNumber_(r.profit, 0)
    };
  });
  var openDates = readTable_(SHEET_DATES).map(function (r) { return toDateString_(r.date); });
  var notes = { main: '', inventory: '' };
  readTable_(SHEET_NOTES).forEach(function (r) {
    if (NOTE_IDS.indexOf(clean_(r.id)) !== -1) notes[clean_(r.id)] = String(r.content === null || r.content === undefined ? '' : r.content);
  });
  return {
    ingredients: ingredients, packaging: packaging, recipes: recipes, packagingRecipes: packagingRecipes,
    menuAdmin: menuAdmin, batches: batches, openDates: openDates, notes: notes
  };
}

/* ------------------------------------------------------------------ */
/* Edit / add / delete rows (ingredients, packaging, menu items)       */
/* ------------------------------------------------------------------ */

function adminUpdateRow(token, table, id, patch) {
  return adminGuard_(token, function () {
    var spec = ADMIN_TABLES[table];
    if (!spec) return { ok: false, error: 'That table cannot be changed.' };
    patch = patch || {};
    var cleaned = {};
    var keys = Object.keys(patch);
    for (var i = 0; i < keys.length; i++) {
      var kind = spec.fields[keys[i]];
      if (!kind) return { ok: false, error: 'That field cannot be changed.' };
      var res = cleanField_(kind, patch[keys[i]]);
      if (res.error) return { ok: false, error: res.error };
      cleaned[keys[i]] = res.value;
    }
    return withLock_(function () {
      var sheet = requireSheet_(spec.sheet);
      var row = findOrderRow_(sheet, id); // finds the row whose first column equals id
      if (!row) return { ok: false, error: 'That row was not found. Refresh the page.' };
      var cols = headerIndex_(sheet);
      Object.keys(cleaned).forEach(function (field) {
        if (cols[field]) sheet.getRange(row, cols[field]).setValue(cleaned[field]);
      });
      if (table === 'menu_items') clearCache();
      return { ok: true };
    });
  });
}

// ingredients / packaging_items only
function adminAddRow(token, table, values) {
  return adminGuard_(token, function () {
    var spec = ADMIN_TABLES[table];
    if (!spec || !spec.recipeSheet) return { ok: false, error: 'That table cannot be added to.' };
    values = values || {};
    var name = cleanField_('name', values.name);
    if (name.error) return { ok: false, error: name.error };
    var unit = cleanField_('text', values.unit).value;
    if (table === 'ingredients' && !unit) return { ok: false, error: 'Name and unit are required.' };
    var cost = cleanField_('num', values.cost === undefined || values.cost === '' ? 0 : values.cost);
    if (cost.error) return { ok: false, error: cost.error };
    var stock = cleanField_('num', values.stock === undefined || values.stock === '' ? 0 : values.stock);
    if (stock.error) return { ok: false, error: stock.error };

    return withLock_(function () {
      var sheet = requireSheet_(spec.sheet);
      var cols = headerIndex_(sheet);
      var row = new Array(sheet.getLastColumn()).fill('');
      var put = function (field, value) { if (cols[field]) row[cols[field] - 1] = value; };
      put('id', Utilities.getUuid());
      put('name', name.value);
      put('unit', unit);
      put('cost_per_unit', cost.value);
      put('stock', stock.value);
      if (table === 'ingredients') put('reorder_threshold', 0);
      sheet.appendRow(row);
      return { ok: true };
    });
  });
}

function adminDeleteRow(token, table, id) {
  return adminGuard_(token, function () {
    var spec = ADMIN_TABLES[table];
    if (!spec || !spec.recipeSheet) return { ok: false, error: 'That table cannot be deleted from.' };
    return withLock_(function () {
      var sheet = requireSheet_(spec.sheet);
      var row = findOrderRow_(sheet, id);
      if (!row) return { ok: false, error: 'That row was not found. Refresh the page.' };
      sheet.deleteRow(row);
      deleteRowsWhere_(requireSheet_(spec.recipeSheet), spec.recipeKey, id); // its recipe lines go with it
      return { ok: true };
    });
  });
}

function deleteRowsWhere_(sheet, column, value) {
  var last = sheet.getLastRow();
  if (last < 2) return;
  var cols = headerIndex_(sheet);
  var values = sheet.getRange(2, cols[column], last - 1, 1).getValues();
  for (var i = values.length - 1; i >= 0; i--) {
    if (String(values[i][0]) === String(value)) sheet.deleteRow(i + 2);
  }
}

/* ------------------------------------------------------------------ */
/* Recipes                                                             */
/* ------------------------------------------------------------------ */

// kind: 'ingredient' | 'packaging'. lines: [{ itemId, qtyPerUnit }]
function adminSaveRecipe(token, kind, menuItemId, lines) {
  return adminGuard_(token, function () {
    var isPackaging = kind === 'packaging';
    if (!isPackaging && kind !== 'ingredient') return { ok: false, error: 'Unknown recipe type.' };
    var itemTable = ADMIN_TABLES[isPackaging ? 'packaging_items' : 'ingredients'];
    var recipeSheetName = itemTable.recipeSheet;
    var itemKey = itemTable.recipeKey;

    var clean = [];
    var seen = {};
    (Array.isArray(lines) ? lines : []).forEach(function (line) {
      var qty = numOrNull_(line && line.qtyPerUnit);
      var itemId = clean_(line && line.itemId);
      if (itemId && qty !== null && qty > 0 && !seen[itemId]) {
        seen[itemId] = true;
        clean.push({ itemId: itemId, qty: qty });
      }
    });

    return withLock_(function () {
      var menu = readTable_(SHEET_MENU);
      if (!menu.some(function (m) { return clean_(m.id) === menuItemId; })) return { ok: false, error: 'That menu item was not found.' };
      var known = {};
      readTable_(itemTable.sheet).forEach(function (r) { known[clean_(r.id)] = true; });
      for (var i = 0; i < clean.length; i++) {
        if (!known[clean[i].itemId]) return { ok: false, error: 'One of the items no longer exists. Refresh the page.' };
      }

      var sheet = requireSheet_(recipeSheetName);
      deleteRowsWhere_(sheet, 'menu_item_id', menuItemId);
      if (clean.length) {
        var cols = headerIndex_(sheet);
        var width = sheet.getLastColumn();
        var rows = clean.map(function (c) {
          var row = new Array(width).fill('');
          row[cols.id - 1] = Utilities.getUuid();
          row[cols.menu_item_id - 1] = menuItemId;
          row[cols[itemKey] - 1] = c.itemId;
          row[cols.qty_per_unit - 1] = c.qty;
          return row;
        });
        sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, width).setValues(rows);
      }
      return { ok: true };
    });
  });
}

/* ------------------------------------------------------------------ */
/* Pre-order dates and notes                                           */
/* ------------------------------------------------------------------ */

function adminSetOpenDate(token, date, open) {
  return adminGuard_(token, function () {
    date = clean_(date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'Please pick a date.' };
    return withLock_(function () {
      var sheet = requireSheet_(SHEET_DATES);
      var last = sheet.getLastRow();
      var rows = [];
      if (last >= 2) {
        sheet.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, i) {
          if (toDateString_(r[0]) === date) rows.push(i + 2);
        });
      }
      if (open === true && rows.length === 0) {
        sheet.appendRow([date]);
      } else if (open !== true) {
        rows.reverse().forEach(function (row) { sheet.deleteRow(row); });
      }
      clearCache();
      return { ok: true };
    });
  });
}

function adminSaveNote(token, noteId, content) {
  return adminGuard_(token, function () {
    if (NOTE_IDS.indexOf(noteId) === -1) return { ok: false, error: 'Unknown note.' };
    var text = String(content === null || content === undefined ? '' : content).substring(0, MAX_NOTE);
    var stamp = Utilities.formatDate(new Date(), TIME_ZONE_WIB, 'yyyy-MM-dd HH:mm:ss');
    return withLock_(function () {
      var sheet = requireSheet_(SHEET_NOTES);
      var row = findOrderRow_(sheet, noteId);
      var cols = headerIndex_(sheet);
      if (row) {
        sheet.getRange(row, cols.content).setValue(safeCell_(text));
        sheet.getRange(row, cols.updated_at).setValue(stamp);
      } else {
        var width = sheet.getLastColumn();
        var newRow = new Array(width).fill('');
        newRow[cols.id - 1] = noteId;
        newRow[cols.content - 1] = safeCell_(text);
        newRow[cols.updated_at - 1] = stamp;
        sheet.appendRow(newRow);
      }
      return { ok: true };
    });
  });
}

/* ------------------------------------------------------------------ */
/* Close batch (Finance): same maths as the old close_batch() function  */
/* ------------------------------------------------------------------ */

function adminCloseBatch(token, batchDate, otherCosts, note) {
  return adminGuard_(token, function () {
    batchDate = clean_(batchDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(batchDate)) return { ok: false, error: 'Invalid batch date.' };
    var other = numOrNull_(otherCosts === '' ? 0 : otherCosts);
    if (other === null) return { ok: false, error: 'Other costs must be a number.' };

    return withLock_(function () {
      var historySheet = requireSheet_(SHEET_BATCHES);
      var already = readTable_(SHEET_BATCHES).some(function (b) { return toDateString_(b.batch_date) === batchDate; });
      if (already) return { ok: false, error: 'Batch ' + batchDate + ' has already been closed' };

      var orders = readTable_(SHEET_ORDERS).filter(function (o) { return toDateString_(o.batch_date) === batchDate; });

      // Revenue only counts orders that have actually been paid.
      var revenue = orders.reduce(function (sum, o) { return sum + (isTruthy_(o.paid) ? toNumber_(o.grand_total, 0) : 0); }, 0);

      // Consumption counts everything baked in the batch, paid or not.
      function usage(recipeSheet, key) {
        var perMenu = {};
        readTable_(recipeSheet).forEach(function (r) {
          var m = clean_(r.menu_item_id);
          (perMenu[m] = perMenu[m] || []).push({ itemId: clean_(r[key]), qty: toNumber_(r.qty_per_unit, 0) });
        });
        var totals = {};
        orders.forEach(function (o) {
          (parseItems_(o.items_json) || []).forEach(function (item) {
            (perMenu[item.menu_item_id] || []).forEach(function (line) {
              totals[line.itemId] = (totals[line.itemId] || 0) + line.qty * Number(item.qty);
            });
          });
        });
        return totals;
      }
      var ingredientUse = usage(SHEET_RECIPES, 'ingredient_id');
      var packagingUse = usage(SHEET_PACKAGING_RECIPES, 'packaging_item_id');

      function apply(sheetName, totals) {
        var sheet = requireSheet_(sheetName);
        var cols = headerIndex_(sheet);
        var cost = 0;
        readTable_(sheetName).forEach(function (r) {
          var used = totals[clean_(r.id)];
          if (!used) return;
          cost += used * toNumber_(r.cost_per_unit, 0);
          sheet.getRange(r._row, cols.stock).setValue(toNumber_(r.stock, 0) - used);
        });
        return cost;
      }
      var ingredientCost = apply(SHEET_INGREDIENTS, ingredientUse);
      var packagingCost = apply(SHEET_PACKAGING, packagingUse);
      var profit = revenue - ingredientCost - packagingCost - other;

      var cols = headerIndex_(historySheet);
      var row = new Array(historySheet.getLastColumn()).fill('');
      var put = function (field, value) { if (cols[field]) row[cols[field] - 1] = value; };
      put('id', Utilities.getUuid());
      put('batch_date', batchDate);
      put('revenue', revenue);
      put('ingredient_cost', ingredientCost);
      put('packaging_cost', packagingCost);
      put('other_costs', other);
      put('other_costs_note', safeCell_(limitText_(note)));
      put('profit', profit);
      put('archived_at', Utilities.formatDate(new Date(), TIME_ZONE_WIB, 'yyyy-MM-dd HH:mm:ss'));
      historySheet.appendRow(row);
      return { ok: true };
    });
  });
}

/* ------------------------------------------------------------------ */
/* Orders typed in by the owner (phone / WhatsApp orders)               */
/* ------------------------------------------------------------------ */

function adminCreateOrder(token, input) {
  return adminGuard_(token, function () {
    input = input || {};
    var customerName = limitText_(input.customerName);
    var contact = limitText_(input.contact);
    if (!customerName || !contact) return { ok: false, error: 'Please provide a customer name and contact.' };
    var batchDate = clean_(input.batchDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(batchDate)) return { ok: false, error: 'Please select a batch date.' };

    var selected = (Array.isArray(input.items) ? input.items : [])
      .map(function (l) { return { id: clean_(l && l.menuItemId), qty: Math.floor(Number(l && l.qty)) }; })
      .filter(function (l) { return l.id && l.qty > 0; });
    if (selected.length === 0) return { ok: false, error: 'Please select at least one item.' };
    if (selected.length > MAX_ITEM_LINES || selected.some(function (l) { return l.qty > MAX_QTY; })) {
      return { ok: false, error: 'That order is too large.' };
    }

    var menu = readTable_(SHEET_MENU);
    var items = [];
    for (var i = 0; i < selected.length; i++) {
      var found = null;
      for (var m = 0; m < menu.length; m++) if (clean_(menu[m].id) === selected[i].id) found = menu[m];
      if (!found) return { ok: false, error: 'One of the selected items is invalid.' };
      items.push({
        menu_item_id: clean_(found.id),
        name: clean_(found.name),
        price: getDiscountedPrice_(toNumber_(found.price, 0), found.discount_percent),
        qty: selected[i].qty
      });
    }
    var itemsTotal = items.reduce(function (sum, it) { return sum + it.price * it.qty; }, 0);
    var data = {
      id: Utilities.getUuid(),
      created_at: Utilities.formatDate(new Date(), TIME_ZONE_WIB, 'yyyy-MM-dd HH:mm:ss'),
      batch_date: batchDate,
      customer_name: customerName,
      contact: contact,
      items: items.map(function (it) { return it.qty + 'x ' + it.name; }).join('; '),
      grand_total: itemsTotal,
      paid: false,
      status: 'Pending',
      delivery_name: limitText_(input.deliveryName),
      delivery_phone: limitText_(input.deliveryPhone),
      delivery_address: limitText_(input.deliveryAddress),
      pickup_time: '',
      delivery_option: '',
      delivery_fee: 0,
      items_total: itemsTotal,
      notes: '',
      greeting_card: '',
      zone_id: '',
      items_json: JSON.stringify(items)
    };
    var numeric = { grand_total: true, paid: true, delivery_fee: true, items_total: true };
    var row = ORDER_HEADERS.map(function (h) { return numeric[h] ? data[h] : safeCell_(data[h]); });

    return withLock_(function () {
      var sheet = getSpreadsheet_().getSheetByName(SHEET_ORDERS);
      sheet.appendRow(row);
      sheet.getRange(sheet.getLastRow(), ORDER_HEADERS.indexOf('paid') + 1).insertCheckboxes();
      return { ok: true };
    });
  });
}
