/**
 * ============================================================================
 * KHO LƯU TRỮ CÁ NHÂN - GOOGLE APPS SCRIPT WEB APP BACKEND (Code.gs)
 * ============================================================================
 * Cách cài đặt nhanh:
 * 1. Mở Google Sheet -> Tiện ích mở rộng (Extensions) -> Apps Script.
 * 2. Dán toàn bộ nội dung file này vào Code.gs và lưu lại.
 * 3. (Tùy chọn) Vào Project Settings -> Script Properties:
 *    - Nếu muốn mở máy nào cũng vào thẳng: KHÔNG cần đặt SECRET_TOKEN.
 *    - Nếu muốn khóa bảo vệ API: thêm SECRET_TOKEN = <mã bí mật của bạn>.
 *    - (Tùy chọn) Thêm READONLY_TOKEN = <mã chỉ xem nếu muốn chia sẻ công khai>.
 * 4. Triển khai (Deploy) -> Triển khai mới (New deployment) -> Loại: Ứng dụng web (Web app)
 *    - Thực thi với tư cách (Execute as): Tôi (Me)
 *    - Ai có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 * 5. Sao chép URL Web App và dán vào DEFAULT_API_URL trong file config.js.
 * ============================================================================
 */

var SHEET_NAMES = {
  ITEMS: 'Items',
  CATEGORIES: 'Categories',
  PROJECTS: 'Projects',
  LOGS: 'Logs',
  SETTINGS: 'Settings'
};

var HEADERS = {
  Items: [
    'id', 'type', 'title', 'url', 'content', 'category', 'tags',
    'project', 'priority', 'status', 'pinned', 'favorite',
    'clickCount', 'driveFileId', 'createdAt', 'updatedAt', 'deleted'
  ],
  Categories: ['id', 'name', 'color', 'icon'],
  Projects: ['id', 'name', 'description', 'color'],
  Logs: ['time', 'action', 'itemId'],
  Settings: ['key', 'value']
};

var DEFAULT_CATEGORIES = [
  ['cat-work', 'Công việc', '#2563EB', 'briefcase'],
  ['cat-study', 'Học tập', '#059669', 'book'],
  ['cat-tools', 'Công cụ & Tài nguyên', '#7C3AED', 'wrench'],
  ['cat-personal', 'Cá nhân', '#D97706', 'user']
];

var DRIVE_FILES_FOLDER_NAME = 'Kho_Luu_Tru_Ca_Nhan_Files';
var DRIVE_BACKUP_FOLDER_NAME = 'Kho_Luu_Tru_Ca_Nhan_Backups';
var MAX_LOGS_KEEP = 500;
var MAX_LOGS_RETURN = 150;

/**
 * Xử lý HTTP GET (hỗ trợ kiểm tra nhanh, chế độ chia sẻ chỉ-xem, và tải dữ liệu)
 */
function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = params.action || 'ping';
    var token = params.token || params.share || '';
    var payload = {};
    if (params.payload) {
      payload = JSON.parse(params.payload);
    } else {
      payload = params;
    }
    return handleRequest_(action, token, payload);
  } catch (err) {
    return jsonResponse_({
      ok: false,
      errorCode: 'BAD_REQUEST',
      message: 'Lỗi xử lý GET request: ' + (err && err.message ? err.message : String(err))
    });
  }
}

/**
 * Xử lý HTTP POST (khuyến nghị dùng Content-Type: text/plain;charset=utf-8 để tránh CORS preflight)
 */
function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var body = JSON.parse(raw);
    var action = body.action || '';
    var token = body.token || '';
    var payload = body.payload || {};
    return handleRequest_(action, token, payload);
  } catch (err) {
    return jsonResponse_({
      ok: false,
      errorCode: 'BAD_JSON',
      message: 'Dữ liệu JSON gửi lên không hợp lệ: ' + (err && err.message ? err.message : String(err))
    });
  }
}

/**
 * Bộ điều phối trung tâm cho mọi action
 */
function handleRequest_(action, token, payload) {
  if (!action) {
    return jsonResponse_({ ok: false, errorCode: 'MISSING_ACTION', message: 'Thiếu tham số action.' });
  }

  var auth = authenticate_(token, action);
  if (!auth.ok) {
    return jsonResponse_(auth);
  }

  // Đảm bảo cấu trúc 5 sheet tồn tại trước khi xử lý
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchema_(ss);

  var isWriteAction = [
    'upsertItem', 'softDeleteItem', 'restoreItem', 'hardDeleteItem',
    'emptyTrash', 'incrementClick', 'upsertCategory', 'deleteCategory',
    'upsertProject', 'deleteProject', 'saveSettings', 'uploadFile',
    'backupNow', 'importData', 'batchSync', 'configureTriggers', 'sendTestDigest'
  ].indexOf(action) !== -1;

  if (isWriteAction && auth.mode !== 'admin') {
    return jsonResponse_({
      ok: false,
      errorCode: 'FORBIDDEN_READONLY',
      message: 'Token chỉ xem (Read-only) không có quyền thay đổi dữ liệu.'
    });
  }

  var lock = null;
  try {
    if (isWriteAction) {
      lock = LockService.getScriptLock();
      lock.waitLock(15000);
    }

    var result;
    switch (action) {
      case 'ping':
        result = handlePing_(ss, auth.mode);
        break;
      case 'getAll':
        result = handleGetAll_(ss, auth.mode);
        break;
      case 'upsertItem':
        result = handleUpsertItem_(ss, payload);
        break;
      case 'softDeleteItem':
        result = handleSetDeleted_(ss, payload.id, true, 'SOFT_DELETE');
        break;
      case 'restoreItem':
        result = handleSetDeleted_(ss, payload.id, false, 'RESTORE');
        break;
      case 'hardDeleteItem':
        result = handleHardDeleteItem_(ss, payload.id);
        break;
      case 'emptyTrash':
        result = handleEmptyTrash_(ss);
        break;
      case 'incrementClick':
        result = handleIncrementClick_(ss, payload.id);
        break;
      case 'upsertCategory':
        result = handleUpsertSimpleRow_(ss, SHEET_NAMES.CATEGORIES, HEADERS.Categories, payload, 'UPSERT_CATEGORY');
        break;
      case 'deleteCategory':
        result = handleDeleteSimpleRow_(ss, SHEET_NAMES.CATEGORIES, payload.id, 'DELETE_CATEGORY');
        break;
      case 'upsertProject':
        result = handleUpsertSimpleRow_(ss, SHEET_NAMES.PROJECTS, HEADERS.Projects, payload, 'UPSERT_PROJECT');
        break;
      case 'deleteProject':
        result = handleDeleteSimpleRow_(ss, SHEET_NAMES.PROJECTS, payload.id, 'DELETE_PROJECT');
        break;
      case 'saveSettings':
        result = handleSaveSettings_(ss, payload);
        break;
      case 'fetchUrlMeta':
        result = handleFetchUrlMeta_(payload.url);
        break;
      case 'uploadFile':
        result = handleUploadFile_(ss, payload);
        break;
      case 'getFilePreview':
        result = handleGetFilePreview_(ss, payload.driveFileId, auth.mode);
        break;
      case 'backupNow':
        result = handleBackupNow_(ss);
        break;
      case 'importData':
        result = handleImportData_(ss, payload);
        break;
      case 'batchSync':
        result = handleBatchSync_(ss, payload.operations || []);
        break;
      case 'configureTriggers':
        result = handleConfigureTriggers_(ss, payload);
        break;
      case 'sendTestDigest':
        result = handleSendTestDigest_(ss, payload.email);
        break;
      default:
        return jsonResponse_({
          ok: false,
          errorCode: 'UNKNOWN_ACTION',
          message: 'Không hỗ trợ hành động: ' + action
        });
    }

    return jsonResponse_(extendObj_({ ok: true, mode: auth.mode }, result || {}));
  } catch (err) {
    return jsonResponse_({
      ok: false,
      errorCode: 'SERVER_ERROR',
      message: (err && err.message) ? err.message : String(err)
    });
  } finally {
    if (lock) {
      try {
        lock.releaseLock();
      } catch (e2) {}
    }
  }
}

/**
 * Xác thực token từ Script Properties
 * Nếu chưa đặt SECRET_TOKEN: cho phép truy cập trực tiếp (mở thiết bị nào cũng thấy dữ liệu luôn).
 * Nếu đã đặt SECRET_TOKEN: bắt buộc khớp SECRET_TOKEN hoặc READONLY_TOKEN.
 */
function authenticate_(token, action) {
  var props = PropertiesService.getScriptProperties();
  var secretToken = props.getProperty('SECRET_TOKEN') || '';
  var readonlyToken = props.getProperty('READONLY_TOKEN') || '';

  if (readonlyToken && token && constantTimeEquals_(token, readonlyToken)) {
    var allowedReadonly = ['ping', 'getAll', 'getFilePreview'];
    if (allowedReadonly.indexOf(action) === -1) {
      return {
        ok: false,
        errorCode: 'FORBIDDEN_READONLY',
        message: 'Chế độ chỉ xem không được phép thực hiện thao tác này.'
      };
    }
    return { ok: true, mode: 'readonly' };
  }

  if (!secretToken) {
    return { ok: true, mode: 'admin' };
  }

  if (!token || typeof token !== 'string') {
    return {
      ok: false,
      errorCode: 'UNAUTHORIZED',
      message: 'Thiếu mã xác thực (Secret Token).'
    };
  }

  if (constantTimeEquals_(token, secretToken)) {
    return { ok: true, mode: 'admin' };
  }

  return {
    ok: false,
    errorCode: 'INVALID_TOKEN',
    message: 'Secret Token không chính xác.'
  };
}

/**
 * So sánh chuỗi hạn chế timing leak
 */
function constantTimeEquals_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  var len = Math.max(a.length, b.length);
  var diff = a.length ^ b.length;
  for (var i = 0; i < len; i++) {
    var ca = i < a.length ? a.charCodeAt(i) : 0;
    var cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= (ca ^ cb);
  }
  return diff === 0;
}

/**
 * Tự động khởi tạo 5 sheets kèm tiêu đề chuẩn nếu chưa tồn tại
 */
function ensureSchema_(ss) {
  var sheetOrder = [
    SHEET_NAMES.ITEMS,
    SHEET_NAMES.CATEGORIES,
    SHEET_NAMES.PROJECTS,
    SHEET_NAMES.LOGS,
    SHEET_NAMES.SETTINGS
  ];

  sheetOrder.forEach(function (name) {
    var sheet = ss.getSheetByName(name);
    var headers = HEADERS[name];
    if (!sheet) {
      sheet = ss.insertSheet(name);
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, headers.length)
        .setFontWeight('bold')
        .setBackground('#0F172A')
        .setFontColor('#F8FAFC');

      // Seed danh mục mặc định nếu mới tạo sheet Categories
      if (name === SHEET_NAMES.CATEGORIES) {
        sheet.getRange(2, 1, DEFAULT_CATEGORIES.length, headers.length).setValues(DEFAULT_CATEGORIES);
      }
    } else if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    }
  });
}

/**
 * Kiểm tra kết nối và trạng thái trigger hiện tại
 */
function handlePing_(ss, mode) {
  var triggers = ScriptApp.getProjectTriggers();
  var hasDailyReminder = false;
  var hasWeeklyBackup = false;

  if (mode === 'admin') {
    triggers.forEach(function (t) {
      var fn = t.getHandlerFunction();
      if (fn === 'sendDailyTaskDigest') hasDailyReminder = true;
      if (fn === 'scheduledBackup') hasWeeklyBackup = true;
    });
  }

  return {
    spreadsheetName: ss.getName(),
    serverTime: new Date().toISOString(),
    triggers: {
      dailyReminder: hasDailyReminder,
      weeklyBackup: hasWeeklyBackup
    }
  };
}

/**
 * Đọc toàn bộ dữ liệu theo lô (batch getValues) để tối ưu tốc độ và quota
 */
function handleGetAll_(ss, mode) {
  var items = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.ITEMS), HEADERS.Items).map(normalizeItemFromRow_);
  var categories = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.CATEGORIES), HEADERS.Categories);
  var projects = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.PROJECTS), HEADERS.Projects);
  var logsRaw = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.LOGS), HEADERS.Logs);
  var settingsRows = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.SETTINGS), HEADERS.Settings);

  var settings = {};
  settingsRows.forEach(function (row) {
    if (row.key) settings[String(row.key)] = String(row.value || '');
  });

  // Bảo mật cho chế độ chỉ xem (Read-only): không bao giờ trả về tài khoản/mật khẩu và cài đặt nhạy cảm
  if (mode === 'readonly') {
    var accountIds = {};
    items = items.filter(function (it) {
      if (it.type === 'account') {
        accountIds[it.id] = true;
        return false;
      }
      return !it.deleted;
    });
    logsRaw = logsRaw.filter(function (lg) {
      return !accountIds[lg.itemId];
    });
    settings = {
      appTitle: settings.appTitle || 'Kho Lưu Trữ Cá Nhân (Chỉ xem)'
    };
  }

  var logs = logsRaw.slice(-MAX_LOGS_RETURN).reverse();

  return {
    items: items,
    categories: categories,
    projects: projects,
    logs: logs,
    settings: settings,
    syncedAt: new Date().toISOString()
  };
}

/**
 * Thêm mới hoặc cập nhật một Item theo id
 */
function handleUpsertItem_(ss, itemInput) {
  if (!itemInput || !itemInput.id) {
    throw new Error('Thiếu mã định danh (id) của mục.');
  }

  var sheet = ss.getSheetByName(SHEET_NAMES.ITEMS);
  var headers = HEADERS.Items;
  var now = new Date().toISOString();
  var values = sheet.getDataRange().getValues();
  var rowIndex = -1;

  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(itemInput.id)) {
      rowIndex = i + 1;
      break;
    }
  }

  var existing = rowIndex > 0 ? rowToObject_(headers, values[rowIndex - 1]) : null;
  var merged = {
    id: String(itemInput.id),
    type: String(itemInput.type || (existing ? existing.type : 'link')),
    title: String(itemInput.title || ''),
    url: String(itemInput.url || ''),
    content: String(itemInput.content !== undefined ? itemInput.content : (existing ? existing.content : '')),
    category: String(itemInput.category !== undefined ? itemInput.category : (existing ? existing.category : '')),
    tags: Array.isArray(itemInput.tags) ? itemInput.tags.join(', ') : String(itemInput.tags !== undefined ? itemInput.tags : (existing ? existing.tags : '')),
    project: String(itemInput.project !== undefined ? itemInput.project : (existing ? existing.project : '')),
    priority: String(itemInput.priority || (existing ? existing.priority : 'medium')),
    status: String(itemInput.status || (existing ? existing.status : 'todo')),
    pinned: toBool_(itemInput.pinned !== undefined ? itemInput.pinned : (existing ? existing.pinned : false)),
    favorite: toBool_(itemInput.favorite !== undefined ? itemInput.favorite : (existing ? existing.favorite : false)),
    clickCount: Number(itemInput.clickCount !== undefined ? itemInput.clickCount : (existing ? existing.clickCount : 0)) || 0,
    driveFileId: String(itemInput.driveFileId !== undefined ? itemInput.driveFileId : (existing ? existing.driveFileId : '')),
    createdAt: String(itemInput.createdAt || (existing && existing.createdAt ? existing.createdAt : now)),
    updatedAt: String(itemInput.updatedAt || now),
    deleted: toBool_(itemInput.deleted !== undefined ? itemInput.deleted : (existing ? existing.deleted : false))
  };

  var rowValues = headers.map(function (h) { return merged[h]; });
  if (rowIndex > 0) {
    sheet.getRange(rowIndex, 1, 1, headers.length).setValues([rowValues]);
    appendLog_(ss, 'UPDATE:' + merged.type + ':' + merged.title.slice(0, 60), merged.id);
  } else {
    sheet.appendRow(rowValues);
    appendLog_(ss, 'CREATE:' + merged.type + ':' + merged.title.slice(0, 60), merged.id);
  }

  return { item: normalizeItemFromRow_(merged) };
}

/**
 * Xóa mềm hoặc khôi phục từ thùng rác
 */
function handleSetDeleted_(ss, id, isDeleted, logAction) {
  if (!id) throw new Error('Thiếu id mục.');
  var sheet = ss.getSheetByName(SHEET_NAMES.ITEMS);
  var values = sheet.getDataRange().getValues();
  var headers = HEADERS.Items;
  var deletedCol = headers.indexOf('deleted') + 1;
  var updatedCol = headers.indexOf('updatedAt') + 1;

  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(id)) {
      var now = new Date().toISOString();
      sheet.getRange(i + 1, deletedCol).setValue(Boolean(isDeleted));
      sheet.getRange(i + 1, updatedCol).setValue(now);
      appendLog_(ss, logAction + ':' + String(values[i][2] || '').slice(0, 60), id);
      return { id: id, deleted: Boolean(isDeleted), updatedAt: now };
    }
  }
  throw new Error('Không tìm thấy mục cần thao tác: ' + id);
}

/**
 * Xóa vĩnh viễn một mục (và chuyển file Drive vào thùng rác nếu có)
 */
function handleHardDeleteItem_(ss, id) {
  if (!id) throw new Error('Thiếu id mục.');
  var sheet = ss.getSheetByName(SHEET_NAMES.ITEMS);
  var values = sheet.getDataRange().getValues();
  var driveCol = HEADERS.Items.indexOf('driveFileId');

  for (var i = values.length - 1; i >= 1; i--) {
    if (String(values[i][0]) === String(id)) {
      var driveFileId = String(values[i][driveCol] || '');
      var title = String(values[i][2] || '');
      if (driveFileId) {
        try {
          DriveApp.getFileById(driveFileId).setTrashed(true);
        } catch (err) {}
      }
      sheet.deleteRow(i + 1);
      appendLog_(ss, 'HARD_DELETE:' + title.slice(0, 60), id);
      return { id: id, removed: true };
    }
  }
  return { id: id, removed: false };
}

/**
 * Dọn sạch toàn bộ thùng rác
 */
function handleEmptyTrash_(ss) {
  var sheet = ss.getSheetByName(SHEET_NAMES.ITEMS);
  var values = sheet.getDataRange().getValues();
  var deletedCol = HEADERS.Items.indexOf('deleted');
  var driveCol = HEADERS.Items.indexOf('driveFileId');
  var removedCount = 0;

  for (var i = values.length - 1; i >= 1; i--) {
    if (toBool_(values[i][deletedCol])) {
      var driveFileId = String(values[i][driveCol] || '');
      if (driveFileId) {
        try {
          DriveApp.getFileById(driveFileId).setTrashed(true);
        } catch (err) {}
      }
      sheet.deleteRow(i + 1);
      removedCount++;
    }
  }

  appendLog_(ss, 'EMPTY_TRASH:' + removedCount, 'TRASH');
  return { removedCount: removedCount };
}

/**
 * Tăng lượt mở link (clickCount)
 */
function handleIncrementClick_(ss, id) {
  if (!id) return { updated: false };
  var sheet = ss.getSheetByName(SHEET_NAMES.ITEMS);
  var values = sheet.getDataRange().getValues();
  var clickCol = HEADERS.Items.indexOf('clickCount');
  var updatedCol = HEADERS.Items.indexOf('updatedAt');

  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(id)) {
      var nextCount = (Number(values[i][clickCol]) || 0) + 1;
      var now = new Date().toISOString();
      sheet.getRange(i + 1, clickCol + 1).setValue(nextCount);
      sheet.getRange(i + 1, updatedCol + 1).setValue(now);
      return { id: id, clickCount: nextCount, updatedAt: now };
    }
  }
  return { updated: false };
}

/**
 * Thêm/cập nhật cho sheet Categories hoặc Projects
 */
function handleUpsertSimpleRow_(ss, sheetName, headers, payload, logPrefix) {
  if (!payload || !payload.id) throw new Error('Thiếu id.');
  var sheet = ss.getSheetByName(sheetName);
  var values = sheet.getDataRange().getValues();
  var rowIndex = -1;

  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(payload.id)) {
      rowIndex = i + 1;
      break;
    }
  }

  var rowValues = headers.map(function (h) {
    return payload[h] !== undefined ? String(payload[h]) : '';
  });

  if (rowIndex > 0) {
    sheet.getRange(rowIndex, 1, 1, headers.length).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }
  appendLog_(ss, logPrefix + ':' + String(payload.name || '').slice(0, 40), payload.id);
  return { record: payload };
}

function handleDeleteSimpleRow_(ss, sheetName, id, logPrefix) {
  if (!id) throw new Error('Thiếu id.');
  var sheet = ss.getSheetByName(sheetName);
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (String(values[i][0]) === String(id)) {
      sheet.deleteRow(i + 1);
      appendLog_(ss, logPrefix, id);
      return { id: id, removed: true };
    }
  }
  return { id: id, removed: false };
}

/**
 * Lưu cặp key-value vào sheet Settings
 */
function handleSaveSettings_(ss, settingsObj) {
  var sheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  var values = sheet.getDataRange().getValues();
  var map = {};
  for (var i = 1; i < values.length; i++) {
    map[String(values[i][0])] = i + 1;
  }

  Object.keys(settingsObj || {}).forEach(function (key) {
    var val = String(settingsObj[key] !== undefined ? settingsObj[key] : '');
    if (map[key]) {
      sheet.getRange(map[key], 2).setValue(val);
    } else {
      sheet.appendRow([key, val]);
    }
  });

  return { saved: true };
}

/**
 * Tự động lấy tiêu đề & mô tả từ URL (chặn URL không an toàn)
 */
function handleFetchUrlMeta_(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('URL không hợp lệ.');
  }
  var url = rawUrl.trim();
  if (!/^https?:\/\/.+/i.test(url)) {
    throw new Error('Chỉ hỗ trợ URL http:// hoặc https://');
  }
  // Chặn địa chỉ loopback / mạng nội bộ cơ bản
  if (/^https?:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(url)) {
    throw new Error('Không được phép truy vấn địa chỉ mạng nội bộ.');
  }

  try {
    var resp = UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      followRedirects: true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; PersonalVaultMetaFetcher/1.0)'
      }
    });
    var html = resp.getContentText().slice(0, 65000);
    var titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    var descMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["']/i) ||
                    html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["']/i);
    var ogTitleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([\s\S]*?)["']/i);

    var title = ogTitleMatch ? ogTitleMatch[1] : (titleMatch ? titleMatch[1] : '');
    var description = descMatch ? descMatch[1] : '';

    return {
      url: url,
      title: decodeHtmlEntities_(title).replace(/\s+/g, ' ').trim(),
      description: decodeHtmlEntities_(description).replace(/\s+/g, ' ').trim()
    };
  } catch (err) {
    return {
      url: url,
      title: '',
      description: '',
      warning: 'Không thể lấy tiêu đề tự động từ trang này.'
    };
  }
}

/**
 * Tải file từ frontend (base64) lên thư mục riêng trên Google Drive
 */
function handleUploadFile_(ss, payload) {
  if (!payload || !payload.base64Data || !payload.fileName) {
    throw new Error('Thiếu dữ liệu tệp tin cần tải lên.');
  }

  var folder = getOrCreateDriveFolder_(ss, 'driveFolderId', DRIVE_FILES_FOLDER_NAME);
  var mimeType = payload.mimeType || 'application/octet-stream';
  var decoded = Utilities.base64Decode(payload.base64Data);
  var blob = Utilities.newBlob(decoded, mimeType, payload.fileName);
  var file = folder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.COMMENT);
  } catch (err) {
    // Không để lại tệp chưa được gắn vào ứng dụng khi thiết lập chia sẻ thất bại.
    try { file.setTrashed(true); } catch (cleanupErr) { /* Giữ lỗi chia sẻ ban đầu. */ }
    throw new Error('Không thể cấp quyền xem và nhận xét cho người có liên kết. Kiểm tra chính sách chia sẻ của Google Drive: ' + err.message);
  }

  appendLog_(ss, 'UPLOAD_FILE:' + payload.fileName.slice(0, 50), file.getId());

  return {
    driveFileId: file.getId(),
    fileName: file.getName(),
    mimeType: file.getMimeType(),
    size: file.getSize(),
    fileUrl: file.getUrl(),
    previewUrl: 'https://drive.google.com/file/d/' + file.getId() + '/preview'
  };
}

/**
 * Lấy nội dung file dạng base64 để xem trước ảnh/PDF an toàn ngay trong app
 */
function handleGetFilePreview_(ss, driveFileId, mode) {
  if (!driveFileId) throw new Error('Thiếu driveFileId.');

  // Trong chế độ chỉ xem, xác minh file này thuộc item công khai (không bị xóa, không phải account)
  if (mode === 'readonly') {
    var items = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.ITEMS), HEADERS.Items).map(normalizeItemFromRow_);
    var allowed = items.some(function (it) {
      return !it.deleted && it.type !== 'account' && String(it.driveFileId) === String(driveFileId);
    });
    if (!allowed) {
      throw new Error('Không có quyền xem trước tệp này.');
    }
  }

  var file = DriveApp.getFileById(driveFileId);
  var size = file.getSize();
  if (size > 12 * 1024 * 1024) {
    return {
      tooLargeForInline: true,
      fileName: file.getName(),
      mimeType: file.getMimeType(),
      size: size,
      previewUrl: 'https://drive.google.com/file/d/' + driveFileId + '/preview',
      fileUrl: file.getUrl()
    };
  }

  var blob = file.getBlob();
  return {
    tooLargeForInline: false,
    fileName: file.getName(),
    mimeType: blob.getContentType(),
    size: size,
    base64Data: Utilities.base64Encode(blob.getBytes()),
    fileUrl: file.getUrl(),
    previewUrl: 'https://drive.google.com/file/d/' + driveFileId + '/preview'
  };
}

/**
 * Tạo bản sao lưu toàn bộ Google Sheet hiện tại vào thư mục Backup trên Google Drive
 */
function handleBackupNow_(ss) {
  var backupFolder = getOrCreateDriveFolder_(ss, 'backupFolderId', DRIVE_BACKUP_FOLDER_NAME);
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd_HH-mm');
  var backupName = ss.getName() + '_Backup_' + stamp;
  var copied = ss.copy(backupName);
  var copiedFile = DriveApp.getFileById(copied.getId());
  backupFolder.addFile(copiedFile);
  // Xóa khỏi thư mục gốc Drive nếu muốn gọn gàng
  try {
    DriveApp.getRootFolder().removeFile(copiedFile);
  } catch (e) {}

  var nowIso = new Date().toISOString();
  handleSaveSettings_(ss, { lastBackupAt: nowIso });
  appendLog_(ss, 'BACKUP:' + backupName, copied.getId());

  return {
    backupId: copied.getId(),
    backupName: backupName,
    backupUrl: copied.getUrl(),
    createdAt: nowIso
  };
}

/**
 * Nhập dữ liệu hàng loạt từ JSON/CSV
 */
function handleImportData_(ss, payload) {
  var count = 0;
  if (Array.isArray(payload.categories)) {
    payload.categories.forEach(function (cat) {
      if (cat && cat.id) handleUpsertSimpleRow_(ss, SHEET_NAMES.CATEGORIES, HEADERS.Categories, cat, 'IMPORT_CAT');
    });
  }
  if (Array.isArray(payload.projects)) {
    payload.projects.forEach(function (proj) {
      if (proj && proj.id) handleUpsertSimpleRow_(ss, SHEET_NAMES.PROJECTS, HEADERS.Projects, proj, 'IMPORT_PROJ');
    });
  }
  if (Array.isArray(payload.items)) {
    payload.items.forEach(function (item) {
      if (item && item.id) {
        handleUpsertItem_(ss, item);
        count++;
      }
    });
  }
  appendLog_(ss, 'IMPORT_BATCH:' + count, 'BATCH');
  return { importedItems: count };
}

/**
 * Xử lý hàng loạt các thao tác từ hàng đợi Offline Queue
 */
function handleBatchSync_(ss, operations) {
  var processed = 0;
  var errors = [];

  operations.forEach(function (op) {
    try {
      if (!op || !op.action) return;
      var p = op.payload || {};
      if (op.action === 'upsertItem') handleUpsertItem_(ss, p);
      else if (op.action === 'softDeleteItem') handleSetDeleted_(ss, p.id, true, 'SOFT_DELETE');
      else if (op.action === 'restoreItem') handleSetDeleted_(ss, p.id, false, 'RESTORE');
      else if (op.action === 'hardDeleteItem') handleHardDeleteItem_(ss, p.id);
      else if (op.action === 'incrementClick') handleIncrementClick_(ss, p.id);
      else if (op.action === 'upsertCategory') handleUpsertSimpleRow_(ss, SHEET_NAMES.CATEGORIES, HEADERS.Categories, p, 'UPSERT_CATEGORY');
      else if (op.action === 'deleteCategory') handleDeleteSimpleRow_(ss, SHEET_NAMES.CATEGORIES, p.id, 'DELETE_CATEGORY');
      else if (op.action === 'upsertProject') handleUpsertSimpleRow_(ss, SHEET_NAMES.PROJECTS, HEADERS.Projects, p, 'UPSERT_PROJECT');
      else if (op.action === 'deleteProject') handleDeleteSimpleRow_(ss, SHEET_NAMES.PROJECTS, p.id, 'DELETE_PROJECT');
      processed++;
    } catch (err) {
      errors.push({ op: op, message: err && err.message ? err.message : String(err) });
    }
  });

  return { processed: processed, errors: errors };
}

/**
 * Bật/tắt các Trigger tự động (nhắc việc hàng ngày & sao lưu hàng tuần)
 */
function handleConfigureTriggers_(ss, payload) {
  var dailyReminder = Boolean(payload.dailyReminder);
  var weeklyBackup = Boolean(payload.weeklyBackup);
  var reminderEmail = payload.reminderEmail ? String(payload.reminderEmail).trim() : '';

  if (reminderEmail) {
    handleSaveSettings_(ss, { reminderEmail: reminderEmail });
  }

  var existing = ScriptApp.getProjectTriggers();
  existing.forEach(function (t) {
    var fn = t.getHandlerFunction();
    if (fn === 'sendDailyTaskDigest' || fn === 'scheduledBackup') {
      ScriptApp.deleteTrigger(t);
    }
  });

  if (dailyReminder) {
    ScriptApp.newTrigger('sendDailyTaskDigest')
      .timeBased()
      .everyDays(1)
      .atHour(7)
      .create();
  }

  if (weeklyBackup) {
    ScriptApp.newTrigger('scheduledBackup')
      .timeBased()
      .onWeekDay(ScriptApp.WeekDay.SUNDAY)
      .atHour(2)
      .create();
  }

  return {
    triggers: {
      dailyReminder: dailyReminder,
      weeklyBackup: weeklyBackup
    }
  };
}

/**
 * Trigger gửi email nhắc việc hàng ngày (07:00 sáng)
 */
function sendDailyTaskDigest() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchema_(ss);
  var settingsRows = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.SETTINGS), HEADERS.Settings);
  var settings = {};
  settingsRows.forEach(function (r) { if (r.key) settings[r.key] = r.value; });

  var recipient = settings.reminderEmail || Session.getEffectiveUser().getEmail();
  if (!recipient) return;

  var items = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.ITEMS), HEADERS.Items).map(normalizeItemFromRow_);
  var todayStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');

  var overdue = [];
  var dueToday = [];

  items.forEach(function (it) {
    if (it.deleted || it.type !== 'task' || it.status === 'done') return;
    var dueDate = extractTaskDueDate_(it.content);
    if (!dueDate) return;
    if (dueDate < todayStr) overdue.push({ title: it.title, dueDate: dueDate });
    else if (dueDate === todayStr) dueToday.push({ title: it.title, dueDate: dueDate });
  });

  if (overdue.length === 0 && dueToday.length === 0) return;

  var html = '<div style="font-family:sans-serif;max-width:560px;margin:auto;color:#0f172a">';
  html += '<h2>Nhắc việc hàng ngày - Kho Lưu Trữ Cá Nhân</h2>';
  if (overdue.length > 0) {
    html += '<h3 style="color:#dc2626">Quá hạn (' + overdue.length + ')</h3><ul>';
    overdue.forEach(function (t) {
      html += '<li><strong>' + escapeHtml_(t.title) + '</strong> (Hạn: ' + escapeHtml_(t.dueDate) + ')</li>';
    });
    html += '</ul>';
  }
  if (dueToday.length > 0) {
    html += '<h3 style="color:#2563eb">Đến hạn hôm nay (' + dueToday.length + ')</h3><ul>';
    dueToday.forEach(function (t) {
      html += '<li><strong>' + escapeHtml_(t.title) + '</strong></li>';
    });
    html += '</ul>';
  }
  html += '</div>';

  MailApp.sendEmail({
    to: recipient,
    subject: '[Kho Lưu Trữ] Nhắc việc: ' + overdue.length + ' quá hạn, ' + dueToday.length + ' hôm nay',
    htmlBody: html
  });
}

function handleSendTestDigest_(ss, emailInput) {
  if (emailInput) {
    handleSaveSettings_(ss, { reminderEmail: String(emailInput).trim() });
  }
  sendDailyTaskDigest();
  return { sent: true };
}

/**
 * Trigger sao lưu tự động hàng tuần
 */
function scheduledBackup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchema_(ss);
  handleBackupNow_(ss);
}

/* ==================== CÁC HÀM TIỆN ÍCH NỘI BỘ ==================== */

function getOrCreateDriveFolder_(ss, settingKey, defaultName) {
  var settingsRows = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.SETTINGS), HEADERS.Settings);
  var folderId = '';
  settingsRows.forEach(function (r) {
    if (r.key === settingKey) folderId = String(r.value || '');
  });

  if (folderId) {
    try {
      var existing = DriveApp.getFolderById(folderId);
      if (existing && !existing.isTrashed()) return existing;
    } catch (e) {}
  }

  var iter = DriveApp.getFoldersByName(defaultName);
  var folder = iter.hasNext() ? iter.next() : DriveApp.createFolder(defaultName);
  var obj = {};
  obj[settingKey] = folder.getId();
  handleSaveSettings_(ss, obj);
  return folder;
}

function appendLog_(ss, action, itemId) {
  try {
    var sheet = ss.getSheetByName(SHEET_NAMES.LOGS);
    sheet.appendRow([new Date().toISOString(), String(action || ''), String(itemId || '')]);
    var lastRow = sheet.getLastRow();
    if (lastRow > MAX_LOGS_KEEP + 50) {
      sheet.deleteRows(2, lastRow - MAX_LOGS_KEEP - 1);
    }
  } catch (e) {}
}

function readSheetObjects_(sheet, headers) {
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  return values.map(function (row) {
    return rowToObject_(headers, row);
  });
}

function rowToObject_(headers, row) {
  var obj = {};
  for (var i = 0; i < headers.length; i++) {
    obj[headers[i]] = row[i];
  }
  return obj;
}

function normalizeItemFromRow_(row) {
  return {
    id: String(row.id || ''),
    type: String(row.type || 'link'),
    title: String(row.title || ''),
    url: String(row.url || ''),
    content: String(row.content || ''),
    category: String(row.category || ''),
    tags: String(row.tags || ''),
    project: String(row.project || ''),
    priority: String(row.priority || 'medium'),
    status: String(row.status || 'todo'),
    pinned: toBool_(row.pinned),
    favorite: toBool_(row.favorite),
    clickCount: Number(row.clickCount) || 0,
    driveFileId: String(row.driveFileId || ''),
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : '',
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : '',
    deleted: toBool_(row.deleted)
  };
}

function toBool_(val) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') return val.toLowerCase() === 'true';
  return Boolean(val);
}

function extractTaskDueDate_(content) {
  if (!content) return '';
  try {
    var parsed = JSON.parse(content);
    return parsed && parsed.dueDate ? String(parsed.dueDate).slice(0, 10) : '';
  } catch (e) {
    return '';
  }
}

function decodeHtmlEntities_(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function escapeHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function extendObj_(target, source) {
  var out = {};
  var k;
  if (target) {
    for (k in target) {
      if (Object.prototype.hasOwnProperty.call(target, k)) out[k] = target[k];
    }
  }
  if (source) {
    for (k in source) {
      if (Object.prototype.hasOwnProperty.call(source, k)) out[k] = source[k];
    }
  }
  return out;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
