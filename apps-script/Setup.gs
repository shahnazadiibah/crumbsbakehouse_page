/**
 * One-time (and safe to re-run) setup. Run setupSheets() from the editor
 * once, after pasting the code into the Apps Script project that is
 * attached to your Google Sheet. It creates every sheet the app needs and
 * fills in your current menu, delivery options and settings. A sheet that
 * already has data is left untouched, so running it twice never overwrites
 * your edits.
 */

var MENU_HEADERS = ['id', 'name', 'price', 'discount_percent', 'active', 'sort_order',
  'description', 'size_label', 'allergens', 'image_url'];

// Row order = the order shown on the order form. sort_order = the order
// shown on the pricelist page.
var MENU_SEED = [
  ['0ccf3c51-4996-4554-9b0c-0c487ac2059a', 'Chocolate Banana Bread (Loaf)', 175000, 0, true, 5,
    'Moist chocolate banana loaf, rich and tender with a delightful nutty crunch',
    '↔ 27cm', 'egg, dairy, walnut/pistachio, wheat',
    'https://yrrfajjsalnqjdskhidi.supabase.co/storage/v1/object/public/menu_photos/banana_bread_loaf.png'],
  ['1ec8443e-e7ab-4a4f-8e80-eade178edef7', 'Chocolate Banana Bread (Slice)', 22000, 0, true, 6,
    'A generous slice of our moist chocolate banana bread, perfect for a little treat',
    '', 'egg, dairy, walnuts/pistachio, wheat',
    'https://yrrfajjsalnqjdskhidi.supabase.co/storage/v1/object/public/menu_photos/banana_bread_slice.png'],
  ['8bfe19b8-f5fa-4df9-aff2-8fb5ac1143d7', 'Carrot Cake (Whole)', 385000, 0, true, 3,
    'Moist spiced carrot cake layered with our signature cream cheese frosting topped with walnuts',
    'Ø 16cm', 'egg, dairy, walnut, carrot, pineapple, wheat',
    'https://yrrfajjsalnqjdskhidi.supabase.co/storage/v1/object/public/menu_photos/carrot_cake_whole.png'],
  ['65a929ab-a0a9-4604-beed-924f95cb76c6', 'Carrot Cake (Cup)', 42000, 0, true, 4,
    'A mini to-go version of our classic carrot cake',
    'Ø 9cm', 'egg, dairy, walnut, carrot, pineapple, wheat',
    'https://yrrfajjsalnqjdskhidi.supabase.co/storage/v1/object/public/menu_photos/carrot_cake_cup.png'],
  ['38fdffab-d3be-4a7f-9e72-74cdf708f0ee', 'Strawberry Tres Leches (Slice)', 36000, 0, true, 2,
    'Soft, milky sponge soaked in three kinds of milk and finished with fresh local strawberry and cream',
    '', 'egg, dairy, wheat',
    'https://yrrfajjsalnqjdskhidi.supabase.co/storage/v1/object/public/menu_photos/tres_leches_slice.png'],
  ['2fcd6294-86bd-4fa1-a8f3-e1e56e24b60a', 'Strawberry Tres Leches (Whole)', 359000, 0, true, 1,
    'Our signature tres leches sponge, soaked in three kinds of milk and finished with fresh local strawberry and cream',
    'Ø 16cm', 'egg, dairy, wheat',
    'https://yrrfajjsalnqjdskhidi.supabase.co/storage/v1/object/public/menu_photos/tres_leches_whole.png']
];

var ZONE_HEADERS = ['id', 'name', 'fee'];

var ZONE_SEED = [
  ['53bf8d44-b2da-4d94-b5d5-49910d956d52', 'Sameday Bike', 32000],
  ['bc11b895-0f40-42a9-829e-e3fb232bd32a', 'Instant Car (Required for whole cakes, confirm fee with admin)', 0],
  ['0dc431e6-9353-4ed4-b004-a9ae9ba3405f', 'Instant Bike (Confirm fee with admin)', 0],
  ['25c37fda-459e-4906-9d5d-d7934fb012d8', 'Self Order', 0],
  ['7b34e88e-080c-423e-b1dd-9e62ba9a8e4b', 'Self Pick Up', 0]
];

var DATE_HEADERS = ['date'];

var SETTINGS_HEADERS = ['key', 'value', 'what it does'];

var SETTINGS_SEED = [
  ['whatsapp_number', '6281776440508',
    'WhatsApp number in international format, digits only. Used for order confirmations and the "WhatsApp Admin" button.'],
  ['qris_image_url', 'https://yrrfajjsalnqjdskhidi.supabase.co/storage/v1/object/public/payment-assets/qris.png',
    'Link to your static QRIS image. Shown after an order is placed. See README for how to host it on Google Drive instead.'],
  ['header_image_url', '',
    'Optional. Leave blank to use the built-in header photo, or paste an image link to replace it.']
];

var ORDER_HEADERS = ['id', 'created_at', 'batch_date', 'customer_name', 'contact', 'items',
  'grand_total', 'paid', 'status', 'delivery_name', 'delivery_phone', 'delivery_address',
  'pickup_time', 'delivery_option', 'delivery_fee', 'items_total', 'notes', 'greeting_card',
  'zone_id', 'items_json'];

// Admin tabs (Inventory, COGS, Finance, notes). They start empty: your real
// data comes from the one-time import, or you add rows on the admin page.
var INGREDIENT_HEADERS = ['id', 'name', 'unit', 'cost_per_unit', 'stock', 'reorder_threshold', 'brand_supplier', 'remark'];
var RECIPE_HEADERS = ['id', 'menu_item_id', 'ingredient_id', 'qty_per_unit'];
var PACKAGING_HEADERS = ['id', 'name', 'unit', 'cost_per_unit', 'stock', 'brand_supplier', 'remark'];
var PACKAGING_RECIPE_HEADERS = ['id', 'menu_item_id', 'packaging_item_id', 'qty_per_unit'];
var BATCH_HEADERS = ['id', 'batch_date', 'revenue', 'ingredient_cost', 'packaging_cost', 'other_costs',
  'other_costs_note', 'profit', 'archived_at'];
var NOTE_HEADERS = ['id', 'content', 'updated_at'];

var INGREDIENT_FORMATS = { 4: 'auto', 5: 'auto', 6: 'auto' };
var RECIPE_FORMATS = { 4: 'auto' };
var PACKAGING_FORMATS = { 4: 'auto', 5: 'auto' };
var BATCH_FORMATS = { 3: 'auto', 4: 'auto', 5: 'auto', 6: 'auto', 8: 'auto' };

// Column formats (1-based column -> format). Any column not listed is
// plain text, so nothing a customer types can become a formula or a date.
// 'auto' leaves the column alone (used for checkbox columns).
var MENU_FORMATS = { 3: '#,##0', 4: '0.0', 5: 'auto', 6: '0' };
var ZONE_FORMATS = { 3: '#,##0' };
var ORDER_FORMATS = { 7: '#,##0', 8: 'auto', 15: '#,##0', 16: '#,##0' };

// Only needed if the script is NOT opened from the sheet's Extensions menu.
// Paste the sheet ID here (the long part of the sheet URL between /d/ and /edit).
var SPREADSHEET_ID_FALLBACK = '1inlN4kpWtFYuRrdynFvX7X2k0-TgMV0hzWg8w6oNorQ';

function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss && SPREADSHEET_ID_FALLBACK) ss = SpreadsheetApp.openById(SPREADSHEET_ID_FALLBACK);
  if (!ss) {
    throw new Error('This script is not attached to a sheet. Paste your sheet ID into SPREADSHEET_ID_FALLBACK at the top of Setup.gs (the part of the sheet URL between /d/ and /edit).');
  }
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());

  prepareSheet_(ss, SHEET_MENU, MENU_HEADERS, MENU_SEED, MENU_FORMATS);
  prepareSheet_(ss, SHEET_ZONES, ZONE_HEADERS, ZONE_SEED, ZONE_FORMATS);
  prepareSheet_(ss, SHEET_DATES, DATE_HEADERS, buildDateSeed_(), {});
  prepareSheet_(ss, SHEET_SETTINGS, SETTINGS_HEADERS, SETTINGS_SEED, {});
  prepareSheet_(ss, SHEET_ORDERS, ORDER_HEADERS, [], ORDER_FORMATS);
  prepareSheet_(ss, 'ingredients', INGREDIENT_HEADERS, [], INGREDIENT_FORMATS);
  prepareSheet_(ss, 'recipes', RECIPE_HEADERS, [], RECIPE_FORMATS);
  prepareSheet_(ss, 'packaging_items', PACKAGING_HEADERS, [], PACKAGING_FORMATS);
  prepareSheet_(ss, 'packaging_recipes', PACKAGING_RECIPE_HEADERS, [], RECIPE_FORMATS);
  prepareSheet_(ss, 'batch_history', BATCH_HEADERS, [], BATCH_FORMATS);
  prepareSheet_(ss, 'admin_notes', NOTE_HEADERS, [], {});

  // "active" tick boxes only for the rows that exist (empty rows must stay
  // truly empty, otherwise new rows would be added far down the sheet).
  var menu = ss.getSheetByName(SHEET_MENU);
  var menuRows = Math.max(menu.getLastRow() - 1, 0);
  if (menuRows > 0) {
    var activeRange = menu.getRange(2, 5, menuRows, 1);
    var activeValues = activeRange.getValues();
    activeRange.insertCheckboxes();
    activeRange.setValues(
      activeValues.map(function (r) {
        return [r[0] === '' ? true : isTruthy_(r[0])];
      })
    );
  }

  // Status dropdown for the whole column (a validation rule on an empty
  // cell does not count as content, so appendRow is unaffected).
  var orders = ss.getSheetByName(SHEET_ORDERS);
  orders
    .getRange(2, 9, orders.getMaxRows() - 1, 1)
    .setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(['Pending', 'Done'], true).setAllowInvalid(false).build()
    );

  var defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
    ss.deleteSheet(defaultSheet);
  }

  clearCache();
  var report = checkSetup();
  Logger.log('Setup done.\n' + report);
  return report;
}

function prepareSheet_(ss, name, headers, seedRows, formats) {
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  var isEmpty = sheet.getLastRow() === 0;

  var minRows = 2000;
  if (sheet.getMaxRows() < minRows) {
    sheet.insertRowsAfter(sheet.getMaxRows(), minRows - sheet.getMaxRows());
  }
  var rows = sheet.getMaxRows();

  // Format first, then write the values (so text stays text).
  for (var col = 1; col <= headers.length; col++) {
    var format = formats[col];
    if (format === 'auto') continue;
    sheet.getRange(1, col, rows, 1).setNumberFormat(format === undefined ? '@' : format);
  }

  if (isEmpty) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    if (seedRows.length) {
      sheet.getRange(2, 1, seedRows.length, headers.length).setValues(seedRows);
    }
  }

  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#fffdc4');
  sheet.autoResizeColumns(1, Math.min(headers.length, 6));
}

// Opens every Saturday and Sunday for the next 8 weeks as a starting point.
// Edit the open_batch_dates sheet whenever you want different dates.
function buildDateSeed_() {
  var rows = [];
  var now = new Date();
  for (var i = 1; i <= 56; i++) {
    var day = new Date(now.getTime() + i * 86400000);
    var weekday = Number(Utilities.formatDate(day, TIME_ZONE_WIB, 'u')); // 1=Mon ... 7=Sun
    if (weekday === 6 || weekday === 7) {
      rows.push([Utilities.formatDate(day, TIME_ZONE_WIB, 'yyyy-MM-dd')]);
    }
  }
  return rows;
}
