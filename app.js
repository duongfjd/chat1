/**
 * ============================================================================
 * KHO LƯU TRỮ CÁ NHÂN - CLIENT APPLICATION (app.js)
 * Vanilla JS thuần: không framework, không bước build.
 * Tích hợp: LocalStorage cache, Offline sync queue, Web Crypto AES-GCM,
 * Markdown parser an toàn XSS, Canvas Dashboard, Drag & Drop, Command Palette.
 * ============================================================================
 */
(function () {
  'use strict';

  var CFG = window.APP_CONFIG || {
    DEFAULT_API_URL: '',
    APP_TITLE: 'Kho Lưu Trữ Cá Nhân',
    PAGE_SIZE: 36,
    SEARCH_DEBOUNCE_MS: 140,
    MAX_UPLOAD_MB: 20,
    STORAGE_PREFIX: 'klv_v1_'
  };

  var PREFIX = CFG.STORAGE_PREFIX || 'klv_v1_';
  var STORAGE_KEYS = {
    API_URL: PREFIX + 'api_url',
    TOKEN: PREFIX + 'secret_token',
    READONLY_TOKEN: PREFIX + 'readonly_token',
    ITEMS: PREFIX + 'items',
    CATEGORIES: PREFIX + 'categories',
    PROJECTS: PREFIX + 'projects',
    LOGS: PREFIX + 'logs',
    SETTINGS: PREFIX + 'settings',
    QUEUE: PREFIX + 'sync_queue',
    ORDER: PREFIX + 'custom_order',
    THEME: PREFIX + 'theme',
    LAST_SYNC: PREFIX + 'last_sync'
  };

  var DEFAULT_CATEGORIES = [
    { id: 'cat-work', name: 'Công việc', color: '#2563EB', icon: 'briefcase' },
    { id: 'cat-study', name: 'Học tập', color: '#059669', icon: 'book' },
    { id: 'cat-tools', name: 'Công cụ & Tài nguyên', color: '#7C3AED', icon: 'wrench' },
    { id: 'cat-personal', name: 'Cá nhân', color: '#D97706', icon: 'user' }
  ];

  var TYPE_LABELS = {
    link: 'Liên kết',
    note: 'Ghi chú',
    file: 'Tệp Drive',
    task: 'Công việc',
    account: 'Tài khoản'
  };

  var PRIORITY_LABELS = {
    urgent: 'Khẩn cấp',
    high: 'Cao',
    medium: 'Trung bình',
    low: 'Thấp'
  };

  var PRIORITY_WEIGHT = { urgent: 4, high: 3, medium: 2, low: 1 };

  var STATUS_LABELS = {
    todo: 'Cần làm',
    doing: 'Đang làm',
    done: 'Hoàn thành'
  };

  var state = {
    apiUrl: '',
    token: '',
    readonlyToken: '',
    isReadOnly: false,
    isOnline: navigator.onLine,
    isSyncing: false,

    items: [],
    categories: [],
    projects: [],
    logs: [],
    settings: {},
    syncQueue: [],
    customOrder: [],
    undoStack: [],

    // Bộ lọc & điều hướng
    view: 'all', // dashboard | all | today | pinned | favorite | trash
    filterType: '',
    filterCategory: '',
    filterProject: '',
    filterTag: '',
    filterTaskState: 'all', // all | today | week | overdue | open | done
    filterPriority: '',
    searchQuery: '',
    sortBy: 'custom',
    layout: 'list', // grid | list | table
    page: 1,

    // Két tài khoản (chỉ giữ trong RAM, mất khi khóa hoặc tải lại trang)
    masterPassword: null,
    pendingVaultAction: null,

    // File chờ upload
    pendingUploadFile: null,

    // PWA install prompt
    deferredInstallPrompt: null,
    triggers: { dailyReminder: false, weeklyBackup: false },

    // Quản lý danh mục/dự án
    taxonomyTab: 'categories',
    dragItemId: null
  };

  var searchTimer = null;

  /* ==================== KHỞI TẠO ỨNG DỤNG ==================== */

  document.addEventListener('DOMContentLoaded', initApp);

  function initApp() {
    loadLocalState();
    parseUrlParams();
    bindStaticEvents();
    registerServiceWorker();
    setupPWAInstall();
    updateThemeIcons();
    renderAll();

    // Kiểm tra bookmarklet quick-add (?quickUrl=...)
    handleIncomingQuickParams();

    // Đồng bộ nền ngay khi mở app nếu đã cấu hình URL Web App
    if (state.apiUrl && state.isOnline) {
      syncFromServer(true);
    }

    // Tự đồng bộ nhẹ khi quay lại tab (giúp đồng bộ giữa nhiều máy/trình duyệt)
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && state.apiUrl && state.isOnline && !state.isSyncing) {
        var last = Number(safeGetStorage(STORAGE_KEYS.LAST_SYNC + '_ms') || 0);
        if (Date.now() - last > 15000) {
          syncFromServer(true);
        }
      }
    });
  }

  function loadLocalState() {
    state.apiUrl = safeGetStorage(STORAGE_KEYS.API_URL) || CFG.DEFAULT_API_URL || '';
    state.token = safeGetStorage(STORAGE_KEYS.TOKEN) || '';
    state.readonlyToken = safeGetStorage(STORAGE_KEYS.READONLY_TOKEN) || '';

    state.items = safeParseJSON(safeGetStorage(STORAGE_KEYS.ITEMS), []);
    state.categories = safeParseJSON(safeGetStorage(STORAGE_KEYS.CATEGORIES), DEFAULT_CATEGORIES.slice());
    if (!Array.isArray(state.categories) || state.categories.length === 0) {
      state.categories = DEFAULT_CATEGORIES.slice();
    }
    state.projects = safeParseJSON(safeGetStorage(STORAGE_KEYS.PROJECTS), []);
    state.logs = safeParseJSON(safeGetStorage(STORAGE_KEYS.LOGS), []);
    state.settings = safeParseJSON(safeGetStorage(STORAGE_KEYS.SETTINGS), {});
    state.syncQueue = safeParseJSON(safeGetStorage(STORAGE_KEYS.QUEUE), []);
    state.customOrder = safeParseJSON(safeGetStorage(STORAGE_KEYS.ORDER), []);
  }

  function persistLocalState() {
    safeSetStorage(STORAGE_KEYS.ITEMS, JSON.stringify(state.items));
    safeSetStorage(STORAGE_KEYS.CATEGORIES, JSON.stringify(state.categories));
    safeSetStorage(STORAGE_KEYS.PROJECTS, JSON.stringify(state.projects));
    safeSetStorage(STORAGE_KEYS.LOGS, JSON.stringify(state.logs));
    safeSetStorage(STORAGE_KEYS.SETTINGS, JSON.stringify(state.settings));
    safeSetStorage(STORAGE_KEYS.QUEUE, JSON.stringify(state.syncQueue));
    safeSetStorage(STORAGE_KEYS.ORDER, JSON.stringify(state.customOrder));
  }

  function parseUrlParams() {
    // 1. Hỗ trợ Magic Setup Link dạng #connect=... (hash không bao giờ gửi lên HTTP server)
    var hash = window.location.hash || '';
    if (hash.indexOf('#connect=') === 0) {
      try {
        var encoded = hash.slice('#connect='.length);
        var b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4) b64 += '=';
        var decodedJson = decodeURIComponent(escape(atob(b64)));
        var cfg = JSON.parse(decodedJson);
        if (cfg && cfg.apiUrl && /^https:\/\/script\.google\.com\//i.test(cfg.apiUrl) && cfg.token) {
          state.apiUrl = String(cfg.apiUrl).trim();
          state.token = String(cfg.token).trim();
          state.isReadOnly = false;
          safeSetStorage(STORAGE_KEYS.API_URL, state.apiUrl);
          safeSetStorage(STORAGE_KEYS.TOKEN, state.token);
          // Xóa ngay hash chứa token khỏi thanh địa chỉ & lịch sử trình duyệt
          window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
        }
      } catch (e) {}
    }

    // 2. Hỗ trợ chế độ chia sẻ chỉ xem (?share=...)
    var params = new URLSearchParams(window.location.search);
    var shareToken = params.get('share');
    var apiOverride = params.get('api');
    if (apiOverride && /^https:\/\/script\.google\.com\//i.test(apiOverride)) {
      state.apiUrl = apiOverride;
    }
    if (shareToken) {
      state.token = shareToken;
      state.isReadOnly = true;
    }
  }

  function handleIncomingQuickParams() {
    if (state.isReadOnly) return;
    var params = new URLSearchParams(window.location.search);
    var qUrl = params.get('quickUrl');
    var qTitle = params.get('quickTitle');
    if (qUrl) {
      openItemModal(null, {
        type: 'link',
        url: qUrl,
        title: qTitle || ''
      });
      if (!qTitle && state.apiUrl && state.isOnline) {
        fetchMetaForUrlInput(qUrl);
      }
      // Làm sạch URL trên thanh địa chỉ
      try {
        window.history.replaceState({}, document.title, window.location.pathname);
      } catch (e) {}
    }
  }

  /* ==================== GỌI API GOOGLE APPS SCRIPT ==================== */

  /**
   * Gửi POST bằng text/plain;charset=utf-8 để tránh CORS preflight OPTIONS với Apps Script
   */
  async function callApi(action, payload) {
    if (!state.apiUrl) {
      throw new ApiError('NO_API_URL', 'Chưa cấu hình URL Google Apps Script.');
    }
    if (!navigator.onLine) {
      throw new ApiError('OFFLINE', 'Thiết bị đang ngoại tuyến.');
    }

    var resp;
    try {
      resp = await fetch(state.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        body: JSON.stringify({
          action: action,
          token: state.token || '',
          payload: payload || {}
        })
      });
    } catch (networkErr) {
      throw new ApiError('NETWORK_ERROR', 'Không thể kết nối tới Apps Script (mất mạng hoặc sai URL triển khai).');
    }

    if (!resp.ok) {
      if (resp.status === 429) {
        throw new ApiError('QUOTA_EXCEEDED', 'Google Apps Script đang quá tải (HTTP 429). Vui lòng thử lại sau ít phút.');
      }
      throw new ApiError('HTTP_ERROR', 'Máy chủ trả về mã lỗi HTTP ' + resp.status);
    }

    var text = await resp.text();
    var data;
    try {
      data = JSON.parse(text);
    } catch (parseErr) {
      throw new ApiError(
        'INVALID_RESPONSE',
        'Phản hồi không phải JSON hợp lệ (kiểm tra quyền triển khai Web App là "Anyone").'
      );
    }

    if (!data || data.ok === false) {
      var code = (data && data.errorCode) || 'API_ERROR';
      var msg = (data && data.message) || 'Lỗi không xác định từ Apps Script.';
      throw new ApiError(code, msg);
    }

    return data;
  }

  function ApiError(code, message) {
    this.name = 'ApiError';
    this.code = code;
    this.message = message;
  }

  async function syncFromServer(silent) {
    if (!state.apiUrl) {
      if (!silent) openSettingsModal('connection');
      return;
    }
    if (!navigator.onLine) {
      if (!silent) showToast('Đang mất mạng — sử dụng dữ liệu cache cục bộ.', 'error');
      return;
    }

    state.isSyncing = true;
    renderSyncButtonState();

    try {
      // Nếu có hàng đợi offline chưa đồng bộ, đẩy lên trước
      if (state.syncQueue.length > 0 && !state.isReadOnly) {
        await flushSyncQueue(true);
      }

      var data = await callApi('getAll', {});
      state.items = Array.isArray(data.items) ? data.items : [];
      state.categories = Array.isArray(data.categories) && data.categories.length
        ? data.categories
        : DEFAULT_CATEGORIES.slice();
      state.projects = Array.isArray(data.projects) ? data.projects : [];
      state.logs = Array.isArray(data.logs) ? data.logs : [];
      state.settings = data.settings || {};
      if (data.mode === 'readonly') {
        state.isReadOnly = true;
      }

      safeSetStorage(STORAGE_KEYS.LAST_SYNC, new Date().toISOString());
      safeSetStorage(STORAGE_KEYS.LAST_SYNC + '_ms', String(Date.now()));
      persistLocalState();
      renderAll();

      if (!silent) {
        showToast('Đã đồng bộ dữ liệu với Google Sheets.', 'success');
      }
    } catch (err) {
      handleApiError(err, silent);
    } finally {
      state.isSyncing = false;
      renderSyncButtonState();
    }
  }

  function handleApiError(err, silent) {
    if (silent) return;
    if (err && (err.code === 'INVALID_TOKEN' || err.code === 'UNAUTHORIZED' || err.code === 'MISSING_SERVER_TOKEN')) {
      showToast(err.message, 'error');
      return;
    }
    if (err && err.code === 'QUOTA_EXCEEDED') {
      showToast('Hết hạn mức Apps Script tạm thời — thao tác đã lưu cục bộ.', 'error');
      return;
    }
    showToast((err && err.message) || 'Lỗi đồng bộ dữ liệu.', 'error');
  }

  function enqueueOrRun(action, payload, silentSuccess) {
    if (state.isReadOnly) return Promise.resolve();

    if (!state.apiUrl || !navigator.onLine) {
      state.syncQueue.push({
        id: genId('op'),
        action: action,
        payload: payload,
        queuedAt: new Date().toISOString()
      });
      persistLocalState();
      renderSyncButtonState();
      return Promise.resolve({ queued: true });
    }

    return callApi(action, payload)
      .then(function (res) {
        if (!silentSuccess) renderSyncButtonState();
        return res;
      })
      .catch(function (err) {
        if (err && (err.code === 'NETWORK_ERROR' || err.code === 'OFFLINE' || err.code === 'QUOTA_EXCEEDED')) {
          state.syncQueue.push({
            id: genId('op'),
            action: action,
            payload: payload,
            queuedAt: new Date().toISOString()
          });
          persistLocalState();
          renderSyncButtonState();
          showToast('Mất kết nối hoặc quá tải — thay đổi đã vào hàng đợi đồng bộ.', 'error');
          return { queued: true };
        }
        handleApiError(err, false);
        throw err;
      });
  }

  async function flushSyncQueue(silent) {
    if (state.syncQueue.length === 0 || !state.apiUrl || !navigator.onLine || state.isReadOnly) {
      return;
    }
    var ops = state.syncQueue.slice();
    try {
      var res = await callApi('batchSync', { operations: ops });
      state.syncQueue = [];
      persistLocalState();
      renderSyncButtonState();
      if (!silent) {
        showToast('Đã đồng bộ ' + (res.processed || ops.length) + ' thay đổi chờ từ hàng đợi.', 'success');
      }
    } catch (err) {
      if (!silent) handleApiError(err, false);
    }
  }

  /* ==================== WEB CRYPTO API (MÃ HÓA AES-GCM TÀI KHOẢN) ==================== */

  async function deriveAesKey(password, saltBytes, iterations) {
    var enc = new TextEncoder();
    var baseKey = await window.crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return window.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations: iterations || 210000,
        hash: 'SHA-256'
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptAccountData(accountObj, password) {
    var enc = new TextEncoder();
    var salt = window.crypto.getRandomValues(new Uint8Array(16));
    var iv = window.crypto.getRandomValues(new Uint8Array(12));
    var iterations = 210000;
    var key = await deriveAesKey(password, salt, iterations);
    var plaintextBytes = enc.encode(JSON.stringify(accountObj));
    var cipherBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv },
      key,
      plaintextBytes
    );
    return JSON.stringify({
      encrypted: true,
      v: 1,
      alg: 'AES-GCM',
      iter: iterations,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(cipherBuf))
    });
  }

  async function decryptAccountData(contentStr, password) {
    var parsed;
    try {
      parsed = JSON.parse(contentStr);
    } catch (e) {
      throw new Error('Dữ liệu tài khoản không đúng định dạng mã hóa.');
    }
    if (!parsed || !parsed.encrypted || !parsed.ct || !parsed.salt || !parsed.iv) {
      throw new Error('Thiếu thông số giải mã AES-GCM.');
    }
    var salt = base64ToBytes(parsed.salt);
    var iv = base64ToBytes(parsed.iv);
    var ct = base64ToBytes(parsed.ct);
    var key = await deriveAesKey(password, salt, parsed.iter || 210000);
    try {
      var plainBuf = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv },
        key,
        ct
      );
      var dec = new TextDecoder();
      return JSON.parse(dec.decode(plainBuf));
    } catch (e) {
      throw new Error('Master Password không đúng hoặc dữ liệu đã bị thay đổi.');
    }
  }

  function generateStrongPassword(length) {
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*_-+=';
    var arr = new Uint32Array(length || 16);
    window.crypto.getRandomValues(arr);
    var out = '';
    for (var i = 0; i < arr.length; i++) {
      out += chars[arr[i] % chars.length];
    }
    return out;
  }

  function requestVaultUnlock(callback) {
    if (state.masterPassword) {
      callback(state.masterPassword);
      return;
    }
    state.pendingVaultAction = callback;
    var hasExistingAccount = state.items.some(function (it) {
      return !it.deleted && it.type === 'account';
    });
    document.getElementById('vault-modal-title').textContent = hasExistingAccount
      ? 'Mở khóa Két Tài Khoản'
      : 'Thiết lập Master Password';
    document.getElementById('vault-confirm-wrap').hidden = hasExistingAccount;
    document.getElementById('vault-master-confirm').required = !hasExistingAccount;
    document.getElementById('vault-master-input').value = '';
    document.getElementById('vault-master-confirm').value = '';
    openModal('vault-modal');
    setTimeout(function () {
      document.getElementById('vault-master-input').focus();
    }, 40);
  }

  /* ==================== XỬ LÝ TIẾNG VIỆT KHÔNG DẤU & HIGHLIGHT AN TOÀN ==================== */

  function removeVietnameseTones(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase();
  }

  /**
   * Tạo DocumentFragment có thẻ <mark> tô sáng từ khóa tìm kiếm (hỗ trợ không dấu, an toàn XSS)
   */
  function createHighlightedFragment(text, rawQuery) {
    var frag = document.createDocumentFragment();
    var source = String(text || '');
    var q = removeVietnameseTones((rawQuery || '').trim());
    if (!q || !source) {
      frag.appendChild(document.createTextNode(source));
      return frag;
    }

    // Ánh xạ từng ký tự gốc sang chuỗi không dấu để giữ đúng vị trí index
    var normChars = [];
    var indexMap = [];
    for (var i = 0; i < source.length; i++) {
      var chNorm = removeVietnameseTones(source[i]);
      for (var j = 0; j < chNorm.length; j++) {
        normChars.push(chNorm[j]);
        indexMap.push(i);
      }
    }
    var normStr = normChars.join('');
    var cursorOrig = 0;
    var searchPos = 0;

    while (searchPos < normStr.length) {
      var matchIdx = normStr.indexOf(q, searchPos);
      if (matchIdx === -1) break;
      var origStart = indexMap[matchIdx];
      var origEnd = indexMap[matchIdx + q.length - 1] + 1;

      if (origStart > cursorOrig) {
        frag.appendChild(document.createTextNode(source.slice(cursorOrig, origStart)));
      }
      var mark = document.createElement('mark');
      mark.textContent = source.slice(origStart, origEnd);
      frag.appendChild(mark);
      cursorOrig = origEnd;
      searchPos = matchIdx + q.length;
    }

    if (cursorOrig < source.length) {
      frag.appendChild(document.createTextNode(source.slice(cursorOrig)));
    }
    return frag;
  }

  /* ==================== TRÌNH PARSE MARKDOWN SANG DOM AN TOÀN ==================== */

  function renderSafeMarkdown(container, markdownText, onToggleChecklist) {
    container.innerHTML = '';
    var lines = String(markdownText || '').replace(/\r\n/g, '\n').split('\n');
    var i = 0;

    while (i < lines.length) {
      var line = lines[i];

      // Code block ```
      if (/^```/.test(line.trim())) {
        var codeLines = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i].trim())) {
          codeLines.push(lines[i]);
          i++;
        }
        var pre = document.createElement('pre');
        var codeEl = document.createElement('code');
        codeEl.textContent = codeLines.join('\n');
        pre.appendChild(codeEl);
        container.appendChild(pre);
        i++;
        continue;
      }

      // Heading #, ##, ###
      var headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
      if (headingMatch) {
        var level = headingMatch[1].length;
        var hEl = document.createElement('h' + level);
        appendInlineMarkdown(hEl, headingMatch[2]);
        container.appendChild(hEl);
        i++;
        continue;
      }

      // Blockquote >
      if (/^>\s?/.test(line)) {
        var bq = document.createElement('blockquote');
        appendInlineMarkdown(bq, line.replace(/^>\s?/, ''));
        container.appendChild(bq);
        i++;
        continue;
      }

      // Checklist hoặc Unordered list
      if (/^\s*[-*]\s+/.test(line)) {
        var ul = document.createElement('ul');
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          var rawLi = lines[i].replace(/^\s*[-*]\s+/, '');
          var li = document.createElement('li');
          var checkMatch = rawLi.match(/^\[([ xX])\]\s*(.*)$/);
          if (checkMatch) {
            var checked = checkMatch[1].toLowerCase() === 'x';
            li.className = 'md-checklist-item' + (checked ? ' checked' : '');
            var cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = checked;
            if (typeof onToggleChecklist === 'function') {
              (function (lineIdx) {
                cb.addEventListener('change', function () {
                  onToggleChecklist(lineIdx, cb.checked);
                });
              })(i);
            } else {
              cb.disabled = true;
            }
            var span = document.createElement('span');
            appendInlineMarkdown(span, checkMatch[2]);
            li.appendChild(cb);
            li.appendChild(span);
          } else {
            appendInlineMarkdown(li, rawLi);
          }
          ul.appendChild(li);
          i++;
        }
        container.appendChild(ul);
        continue;
      }

      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        var ol = document.createElement('ol');
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          var oli = document.createElement('li');
          appendInlineMarkdown(oli, lines[i].replace(/^\s*\d+\.\s+/, ''));
          ol.appendChild(oli);
          i++;
        }
        container.appendChild(ol);
        continue;
      }

      if (line.trim() === '') {
        i++;
        continue;
      }

      var p = document.createElement('p');
      appendInlineMarkdown(p, line);
      container.appendChild(p);
      i++;
    }

    if (!container.hasChildNodes()) {
      var empty = document.createElement('p');
      empty.style.color = 'var(--text-muted)';
      empty.textContent = 'Không có nội dung.';
      container.appendChild(empty);
    }
  }

  function appendInlineMarkdown(parent, text) {
    // Tách token an toàn: link [t](url), `code`, **bold**, *italic*
    var regex = /(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
    var lastIndex = 0;
    var match;
    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }
      var token = match[0];
      if (token.startsWith('`')) {
        var c = document.createElement('code');
        c.textContent = token.slice(1, -1);
        parent.appendChild(c);
      } else if (token.startsWith('**')) {
        var strong = document.createElement('strong');
        strong.textContent = token.slice(2, -2);
        parent.appendChild(strong);
      } else if (token.startsWith('*')) {
        var em = document.createElement('em');
        em.textContent = token.slice(1, -1);
        parent.appendChild(em);
      } else if (token.startsWith('[')) {
        var m = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (m && isSafeHttpUrl(m[2])) {
          var a = document.createElement('a');
          a.href = m[2].trim();
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = m[1];
          parent.appendChild(a);
        } else {
          parent.appendChild(document.createTextNode(token));
        }
      }
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < text.length) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
  }

  /* ==================== XỬ LÝ NGHIỆP VỤ & LỌC DỮ LIỆU ==================== */

  function getFilteredItems() {
    var todayStr = getLocalDateStr(new Date());
    var weekEndStr = getLocalDateStr(new Date(Date.now() + 6 * 86400000));
    var qNorm = removeVietnameseTones(state.searchQuery.trim());

    var filtered = state.items.filter(function (item) {
      if (state.isReadOnly && item.type === 'account') return false;

      if (state.view === 'trash') {
        if (!item.deleted) return false;
      } else {
        if (item.deleted) return false;
      }

      if (state.view === 'pinned' && !item.pinned) return false;
      if (state.view === 'favorite' && !item.favorite) return false;
      if (state.view === 'today') {
        if (item.type !== 'task' || item.status === 'done') return false;
        var dToday = getTaskMeta(item).dueDate;
        if (!dToday || dToday > todayStr) return false;
      }

      if (state.filterType && item.type !== state.filterType) return false;
      if (state.filterCategory && item.category !== state.filterCategory) return false;
      if (state.filterProject && item.project !== state.filterProject) return false;
      if (state.filterPriority && item.priority !== state.filterPriority) return false;

      if (state.filterTag) {
        var tagsArr = parseTags(item.tags).map(function (t) { return t.toLowerCase(); });
        if (tagsArr.indexOf(state.filterTag.toLowerCase()) === -1) return false;
      }

      if (state.filterTaskState !== 'all') {
        if (item.type !== 'task') return false;
        var due = getTaskMeta(item).dueDate;
        if (state.filterTaskState === 'done' && item.status !== 'done') return false;
        if (state.filterTaskState === 'open' && item.status === 'done') return false;
        if (state.filterTaskState === 'overdue' && (item.status === 'done' || !due || due >= todayStr)) return false;
        if (state.filterTaskState === 'today' && (item.status === 'done' || due !== todayStr)) return false;
        if (state.filterTaskState === 'week' && (item.status === 'done' || !due || due < todayStr || due > weekEndStr)) return false;
      }

      if (qNorm) {
        var catName = getCategoryName(item.category);
        var projName = getProjectName(item.project);
        var searchableContent = item.type === 'account' ? '' : (item.content || '');
        var haystack = removeVietnameseTones([
          item.title,
          item.url,
          item.tags,
          catName,
          projName,
          searchableContent
        ].join(' '));
        if (haystack.indexOf(qNorm) === -1) return false;
      }

      return true;
    });

    // Sắp xếp
    var orderIndexMap = {};
    state.customOrder.forEach(function (id, idx) {
      orderIndexMap[id] = idx;
    });

    filtered.sort(function (a, b) {
      // Mục ghim luôn ưu tiên lên đầu trừ khi sort theo A-Z hoặc clicks
      if (state.sortBy === 'custom' || state.sortBy === 'newest') {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      }
      if (state.sortBy === 'custom') {
        var ia = orderIndexMap[a.id] !== undefined ? orderIndexMap[a.id] : 999999;
        var ib = orderIndexMap[b.id] !== undefined ? orderIndexMap[b.id] : 999999;
        if (ia !== ib) return ia - ib;
        return new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0);
      }
      if (state.sortBy === 'newest') {
        return new Date(b.createdAt || b.updatedAt || 0) - new Date(a.createdAt || a.updatedAt || 0);
      }
      if (state.sortBy === 'clicks') {
        return (Number(b.clickCount) || 0) - (Number(a.clickCount) || 0);
      }
      if (state.sortBy === 'alpha') {
        return (a.title || '').localeCompare(b.title || '', 'vi');
      }
      if (state.sortBy === 'priority') {
        return (PRIORITY_WEIGHT[b.priority] || 0) - (PRIORITY_WEIGHT[a.priority] || 0);
      }
      return 0;
    });

    return filtered;
  }

  /* ==================== RENDER GIAO DIỆN ==================== */

  function renderAll() {
    renderSidebar();
    renderStatusBanners();
    renderSyncButtonState();
    renderViewHeader();

    var isDash = state.view === 'dashboard';
    document.getElementById('dashboard-section').hidden = !isDash;
    document.getElementById('items-section').hidden = isDash;

    if (isDash) {
      renderDashboard();
    } else {
      renderItemsWorkspace();
    }
  }

  function renderSidebar() {
    var activeItems = state.items.filter(function (it) {
      return !it.deleted && !(state.isReadOnly && it.type === 'account');
    });
    var trashItems = state.items.filter(function (it) { return it.deleted; });
    var todayStr = getLocalDateStr(new Date());

    setText('count-all', activeItems.length);
    setText('count-pinned', activeItems.filter(function (i) { return i.pinned; }).length);
    setText('count-favorite', activeItems.filter(function (i) { return i.favorite; }).length);
    setText('count-trash', trashItems.length);
    setText('count-today', activeItems.filter(function (i) {
      var due = getTaskMeta(i).dueDate;
      return i.type === 'task' && i.status !== 'done' && due && due <= todayStr;
    }).length);

    ['link', 'note', 'file', 'task', 'account'].forEach(function (t) {
      setText('count-type-' + t, activeItems.filter(function (i) { return i.type === t; }).length);
    });

    // Ẩn khu vực nhạy cảm khi ở chế độ chỉ xem
    document.getElementById('nav-type-account').hidden = state.isReadOnly;
    document.getElementById('nav-trash').hidden = state.isReadOnly;
    document.getElementById('btn-manage-categories').hidden = state.isReadOnly;
    document.getElementById('btn-manage-projects').hidden = state.isReadOnly;
    document.getElementById('btn-open-settings').hidden = state.isReadOnly;
    document.getElementById('btn-new-item').hidden = state.isReadOnly;
    document.getElementById('mobile-fab-add').hidden = state.isReadOnly;

    // Active states cho nav items
    document.querySelectorAll('.nav-item[data-view]').forEach(function (btn) {
      var match = btn.getAttribute('data-view') === state.view &&
        !state.filterType && !state.filterCategory && !state.filterProject;
      btn.classList.toggle('active', match);
    });
    document.querySelectorAll('.nav-item[data-type]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-type') === state.filterType);
    });

    // Danh mục
    var catWrap = document.getElementById('sidebar-categories');
    catWrap.innerHTML = '';
    state.categories.forEach(function (cat) {
      var cnt = activeItems.filter(function (i) { return i.category === cat.id; }).length;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nav-item' + (state.filterCategory === cat.id ? ' active' : '');
      var sw = document.createElement('span');
      sw.className = 'color-swatch';
      sw.style.backgroundColor = cat.color || '#2563EB';
      var lbl = document.createElement('span');
      lbl.className = 'nav-text';
      lbl.textContent = cat.name;
      var cEl = document.createElement('span');
      cEl.className = 'nav-count tabular-nums';
      cEl.textContent = String(cnt);
      btn.appendChild(sw);
      btn.appendChild(lbl);
      btn.appendChild(cEl);
      btn.addEventListener('click', function () {
        state.view = 'all';
        state.filterCategory = state.filterCategory === cat.id ? '' : cat.id;
        state.page = 1;
        closeMobileSidebar();
        renderAll();
      });
      catWrap.appendChild(btn);
    });

    // Dự án
    var projWrap = document.getElementById('sidebar-projects');
    projWrap.innerHTML = '';
    if (state.projects.length === 0) {
      var emptyProj = document.createElement('div');
      emptyProj.style.cssText = 'padding:4px 8px;font-size:12px;color:var(--text-muted);';
      emptyProj.textContent = 'Chưa có dự án';
      projWrap.appendChild(emptyProj);
    } else {
      state.projects.forEach(function (proj) {
        var cnt = activeItems.filter(function (i) { return i.project === proj.id; }).length;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'nav-item' + (state.filterProject === proj.id ? ' active' : '');
        var sw = document.createElement('span');
        sw.className = 'color-swatch';
        sw.style.backgroundColor = proj.color || '#7C3AED';
        var lbl = document.createElement('span');
        lbl.className = 'nav-text';
        lbl.textContent = proj.name;
        var cEl = document.createElement('span');
        cEl.className = 'nav-count tabular-nums';
        cEl.textContent = String(cnt);
        btn.appendChild(sw);
        btn.appendChild(lbl);
        btn.appendChild(cEl);
        btn.addEventListener('click', function () {
          state.view = 'all';
          state.filterProject = state.filterProject === proj.id ? '' : proj.id;
          state.page = 1;
          closeMobileSidebar();
          renderAll();
        });
        projWrap.appendChild(btn);
      });
    }

    // Thẻ phổ biến
    var tagCounts = {};
    activeItems.forEach(function (it) {
      parseTags(it.tags).forEach(function (t) {
        tagCounts[t] = (tagCounts[t] || 0) + 1;
      });
    });
    var topTags = Object.keys(tagCounts)
      .sort(function (a, b) { return tagCounts[b] - tagCounts[a]; })
      .slice(0, 14);
    var tagsWrap = document.getElementById('sidebar-tags');
    tagsWrap.innerHTML = '';
    topTags.forEach(function (tag) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tag-filter-btn' + (state.filterTag === tag ? ' active' : '');
      btn.textContent = '#' + tag + ' (' + tagCounts[tag] + ')';
      btn.addEventListener('click', function () {
        state.view = 'all';
        state.filterTag = state.filterTag === tag ? '' : tag;
        state.page = 1;
        closeMobileSidebar();
        renderAll();
      });
      tagsWrap.appendChild(btn);
    });
  }

  function renderStatusBanners() {
    var wrap = document.getElementById('status-banners');
    wrap.innerHTML = '';

    if (state.isReadOnly) {
      wrap.appendChild(createBanner(
        'info',
        'Đang mở ở chế độ chia sẻ chỉ xem (Read-Only). Dữ liệu tài khoản mật khẩu và nút chỉnh sửa đã được ẩn.',
        []
      ));
      return;
    }

    if (!state.isOnline) {
      wrap.appendChild(createBanner(
        'warning',
        'Thiết bị đang ngoại tuyến. Đang hiển thị dữ liệu cache — mọi thay đổi sẽ tự đồng bộ khi có mạng lại (' + state.syncQueue.length + ' thao tác đang chờ).',
        []
      ));
    } else if (state.syncQueue.length > 0 && state.apiUrl) {
      wrap.appendChild(createBanner(
        'warning',
        'Có ' + state.syncQueue.length + ' thay đổi ngoại tuyến chưa đẩy lên Google Sheets.',
        [{ label: 'Đồng bộ ngay', cls: 'btn-primary', onClick: function () { flushSyncQueue(false); } }]
      ));
    }

    if (!state.apiUrl) {
      var actions = [
        { label: 'Kết nối Google Sheets', cls: 'btn-primary', onClick: function () { openSettingsModal('connection'); } }
      ];
      if (state.items.length === 0) {
        actions.push({ label: 'Tạo dữ liệu mẫu', cls: 'btn-secondary', onClick: seedDemoData });
      }
      wrap.appendChild(createBanner(
        'info',
        'Đang lưu cục bộ trên trình duyệt. Hãy kết nối Google Apps Script để đồng bộ đa thiết bị và tải tệp lên Google Drive.',
        actions
      ));
    }
  }

  function createBanner(type, text, buttons) {
    var div = document.createElement('div');
    div.className = 'status-banner ' + type;
    var span = document.createElement('span');
    span.textContent = text;
    div.appendChild(span);

    if (buttons && buttons.length) {
      var act = document.createElement('div');
      act.className = 'status-banner-actions';
      buttons.forEach(function (b) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm ' + (b.cls || 'btn-secondary');
        btn.textContent = b.label;
        btn.addEventListener('click', b.onClick);
        act.appendChild(btn);
      });
      div.appendChild(act);
    }
    return div;
  }

  function renderSyncButtonState() {
    var label = document.getElementById('sync-btn-label');
    var badge = document.getElementById('queue-badge');
    label.textContent = state.isSyncing ? 'Đang đồng bộ...' : 'Đồng bộ';
    if (state.syncQueue.length > 0) {
      badge.hidden = false;
      badge.textContent = String(state.syncQueue.length);
    } else {
      badge.hidden = true;
    }
  }

  function renderViewHeader() {
    var parts = [];
    var viewNames = {
      dashboard: 'Bảng tổng quan',
      all: 'Tất cả mục',
      today: 'Việc cần làm hôm nay',
      pinned: 'Mục đã ghim',
      favorite: 'Mục yêu thích',
      trash: 'Thùng rác'
    };
    parts.push(viewNames[state.view] || 'Tất cả mục');
    if (state.filterType) parts.push(TYPE_LABELS[state.filterType] || state.filterType);
    if (state.filterCategory) parts.push(getCategoryName(state.filterCategory));
    if (state.filterProject) parts.push(getProjectName(state.filterProject));
    if (state.filterTag) parts.push('#' + state.filterTag);
    setText('view-title', parts.join(' / '));
  }

  /* ==================== DASHBOARD & HTML5 CANVAS CHART ==================== */

  function renderDashboard() {
    var active = state.items.filter(function (it) {
      return !it.deleted && !(state.isReadOnly && it.type === 'account');
    });
    var todayStr = getLocalDateStr(new Date());
    var totalClicks = active.reduce(function (sum, it) { return sum + (Number(it.clickCount) || 0); }, 0);
    var openTasks = active.filter(function (it) { return it.type === 'task' && it.status !== 'done'; });
    var overdueTasks = openTasks.filter(function (it) {
      var d = getTaskMeta(it).dueDate;
      return d && d < todayStr;
    });

    var kpis = [
      {
        label: 'Tổng mục lưu trữ',
        value: active.length,
        sub: active.filter(function (i) { return i.type === 'link'; }).length + ' link · ' +
          active.filter(function (i) { return i.type === 'note'; }).length + ' ghi chú · ' +
          active.filter(function (i) { return i.type === 'file'; }).length + ' tệp'
      },
      {
        label: 'Tổng lượt mở nhanh',
        value: totalClicks,
        sub: 'Tính trên toàn bộ liên kết & tài liệu'
      },
      {
        label: 'Công việc chưa xong',
        value: openTasks.length,
        sub: overdueTasks.length > 0 ? overdueTasks.length + ' công việc đang quá hạn' : 'Không có việc quá hạn'
      },
      {
        label: 'Phân loại & Tổ chức',
        value: state.categories.length + ' / ' + state.projects.length,
        sub: 'Danh mục / Dự án đang quản lý'
      }
    ];

    var kpiGrid = document.getElementById('dashboard-kpis');
    kpiGrid.innerHTML = '';
    kpis.forEach(function (k) {
      var card = document.createElement('div');
      card.className = 'kpi-card';
      var lbl = document.createElement('div');
      lbl.className = 'kpi-label';
      lbl.textContent = k.label;
      var val = document.createElement('div');
      val.className = 'kpi-value tabular-nums';
      val.textContent = String(k.value);
      var sub = document.createElement('div');
      sub.className = 'kpi-sub';
      sub.textContent = k.sub;
      card.appendChild(lbl);
      card.appendChild(val);
      card.appendChild(sub);
      kpiGrid.appendChild(card);
    });

    renderCategoryCanvasChart(active);

    // Top dùng nhiều nhất
    var topUsed = active
      .slice()
      .sort(function (a, b) { return (Number(b.clickCount) || 0) - (Number(a.clickCount) || 0); })
      .slice(0, 5);
    renderCompactDashboardList('dashboard-top-used', topUsed, function (it) {
      return (TYPE_LABELS[it.type] || it.type) + ' · ' + (Number(it.clickCount) || 0) + ' lượt mở';
    });

    // Thêm gần đây
    var recent = active
      .slice()
      .sort(function (a, b) {
        return new Date(b.createdAt || b.updatedAt || 0) - new Date(a.createdAt || a.updatedAt || 0);
      })
      .slice(0, 6);
    renderCompactDashboardList('dashboard-recent', recent, function (it) {
      return (TYPE_LABELS[it.type] || it.type) + ' · ' + formatDateVN(it.createdAt || it.updatedAt);
    });
  }

  function renderCompactDashboardList(containerId, items, metaFn) {
    var el = document.getElementById(containerId);
    el.innerHTML = '';
    if (items.length === 0) {
      var p = document.createElement('div');
      p.style.cssText = 'font-size:13px;color:var(--text-muted);padding:12px 0;';
      p.textContent = 'Chưa có dữ liệu.';
      el.appendChild(p);
      return;
    }
    items.forEach(function (it) {
      var row = document.createElement('div');
      row.className = 'compact-row';
      var main = document.createElement('div');
      main.className = 'compact-row-main';
      var t = document.createElement('div');
      t.className = 'compact-row-title';
      t.textContent = it.title || '(Chưa đặt tên)';
      var m = document.createElement('div');
      m.className = 'compact-row-meta tabular-nums';
      m.textContent = metaFn(it);
      main.appendChild(t);
      main.appendChild(m);
      row.appendChild(main);
      row.addEventListener('click', function () {
        openDetailModal(it.id);
      });
      el.appendChild(row);
    });
  }

  function renderCategoryCanvasChart(activeItems) {
    var canvas = document.getElementById('category-chart');
    var legend = document.getElementById('chart-legend');
    if (!canvas) return;

    var data = state.categories.map(function (cat) {
      return {
        name: cat.name,
        color: cat.color || '#2563EB',
        count: activeItems.filter(function (i) { return i.category === cat.id; }).length
      };
    });
    var uncatCount = activeItems.filter(function (i) { return !i.category; }).length;
    if (uncatCount > 0) {
      data.push({ name: 'Chưa phân loại', color: '#64748B', count: uncatCount });
    }

    legend.innerHTML = '';
    data.forEach(function (d) {
      var item = document.createElement('span');
      item.className = 'legend-item tabular-nums';
      var sw = document.createElement('span');
      sw.className = 'color-swatch';
      sw.style.backgroundColor = d.color;
      item.appendChild(sw);
      item.appendChild(document.createTextNode(d.name + ' (' + d.count + ')'));
      legend.appendChild(item);
    });

    var dpr = window.devicePixelRatio || 1;
    var cssWidth = canvas.parentElement.clientWidth || 520;
    var cssHeight = Math.max(200, Math.min(280, data.length * 42 + 24));
    canvas.style.height = cssHeight + 'px';
    canvas.width = Math.floor(cssWidth * dpr);
    canvas.height = Math.floor(cssHeight * dpr);

    var ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    var isDark = document.documentElement.classList.contains('dark');
    var textColor = isDark ? '#CBD5E1' : '#334155';
    var gridColor = isDark ? '#1F2937' : '#E2E8F0';
    var trackColor = isDark ? '#1E293B' : '#F1F5F9';

    if (data.length === 0) {
      ctx.fillStyle = textColor;
      ctx.font = '13px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Chưa có danh mục để thống kê.', 16, 40);
      return;
    }

    var maxCount = Math.max(1, Math.max.apply(null, data.map(function (d) { return d.count; })));
    var labelWidth = Math.min(150, cssWidth * 0.34);
    var rightPad = 42;
    var barAreaWidth = Math.max(80, cssWidth - labelWidth - rightPad - 16);
    var rowStep = (cssHeight - 20) / data.length;
    var barHeight = Math.min(22, rowStep * 0.54);

    // Đường lưới dọc nhẹ
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    [0.25, 0.5, 0.75, 1].forEach(function (frac) {
      var x = labelWidth + barAreaWidth * frac;
      ctx.beginPath();
      ctx.moveTo(x, 8);
      ctx.lineTo(x, cssHeight - 10);
      ctx.stroke();
    });

    data.forEach(function (d, idx) {
      var yCenter = 14 + idx * rowStep + rowStep / 2;
      var yBar = yCenter - barHeight / 2;

      // Nhãn danh mục
      ctx.fillStyle = textColor;
      ctx.font = '500 13px "Plus Jakarta Sans", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      var lbl = d.name.length > 18 ? d.name.slice(0, 17) + '…' : d.name;
      ctx.fillText(lbl, 4, yCenter);

      // Rãnh nền
      ctx.fillStyle = trackColor;
      roundRectPath(ctx, labelWidth, yBar, barAreaWidth, barHeight, 4);
      ctx.fill();

      // Thanh dữ liệu
      var w = (d.count / maxCount) * barAreaWidth;
      if (w > 0) {
        ctx.fillStyle = d.color;
        roundRectPath(ctx, labelWidth, yBar, Math.max(6, w), barHeight, 4);
        ctx.fill();
      }

      // Giá trị số
      ctx.fillStyle = textColor;
      ctx.font = '600 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(String(d.count), cssWidth - 6, yCenter);
    });
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  /* ==================== RENDER DANH SÁCH MỤC (GRID / LIST / TABLE) ==================== */

  function renderItemsWorkspace() {
    var filtered = getFilteredItems();
    var isTrash = state.view === 'trash';

    var showWelcome = state.view === 'all' && !state.filterType && !state.filterCategory && !state.filterProject && !state.filterTag && !state.searchQuery.trim() && !state.filterPriority && state.filterTaskState === 'all';
    document.getElementById('workspace-welcome').hidden = !showWelcome;
    document.getElementById('workspace-shortcuts').hidden = !showWelcome;
    document.getElementById('welcome-add').hidden = state.isReadOnly;
    ['all', 'today', 'pinned', 'favorite'].forEach(function (key) {
      setText('shortcut-count-' + key, document.getElementById('count-' + key).textContent);
    });
    setText('workspace-list-title', isTrash ? 'Thùng rác' : (showWelcome ? 'Thư viện của bạn' : document.getElementById('view-title').textContent));
    setText('workspace-result-count', filtered.length + ' mục');

    document.getElementById('quick-add-form').hidden = isTrash || state.isReadOnly;
    document.getElementById('btn-empty-trash').hidden = !isTrash || filtered.length === 0 || state.isReadOnly;
    document.getElementById('btn-undo').hidden = state.undoStack.length === 0 || state.isReadOnly;

    var hasActiveFilters = Boolean(
      state.filterType || state.filterCategory || state.filterProject ||
      state.filterTag || state.filterPriority || state.filterTaskState !== 'all' ||
      state.searchQuery.trim()
    );
    document.getElementById('btn-reset-filters').hidden = !hasActiveFilters;
    var taskFilterLabels = { today: 'Hôm nay', week: 'Tuần này', overdue: 'Quá hạn', open: 'Chưa xong', done: 'Đã xong' };
    setText('task-filter-label', taskFilterLabels[state.filterTaskState] ? 'Công việc: ' + taskFilterLabels[state.filterTaskState] : 'Lọc công việc');

    // Thanh két tài khoản khi lọc type=account
    var vaultBar = document.getElementById('vault-bar');
    vaultBar.hidden = state.isReadOnly || (state.filterType !== 'account' && state.view !== 'all' ? true : state.filterType !== 'account');
    if (!vaultBar.hidden) {
      document.getElementById('vault-status-text').textContent = state.masterPassword
        ? 'Két đang mở khóa trong phiên này (tự khóa khi tải lại trang).'
        : 'Đang khóa — nhấn "Mở khóa két" để xem hoặc sao chép nhanh mật khẩu.';
      document.getElementById('btn-vault-toggle').textContent = state.masterPassword ? 'Khóa két ngay' : 'Mở khóa két';
    }

    // Phân trang cho hiệu năng cao (> 1.000 mục)
    var pageSize = CFG.PAGE_SIZE || 36;
    var totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (state.page > totalPages) state.page = totalPages;
    var startIdx = (state.page - 1) * pageSize;
    var pageItems = filtered.slice(startIdx, startIdx + pageSize);

    var pagBar = document.getElementById('pagination-bar');
    if (filtered.length > pageSize) {
      pagBar.hidden = false;
      setText('pagination-info', 'Hiển thị ' + (startIdx + 1) + '–' + Math.min(filtered.length, startIdx + pageSize) + ' trên tổng ' + filtered.length + ' mục (Trang ' + state.page + '/' + totalPages + ')');
      document.getElementById('btn-prev-page').disabled = state.page <= 1;
      document.getElementById('btn-next-page').disabled = state.page >= totalPages;
    } else {
      pagBar.hidden = true;
    }

    var container = document.getElementById('items-container');
    container.innerHTML = '';

    if (pageItems.length === 0) {
      container.className = 'items-grid';
      container.appendChild(createEmptyState(isTrash, hasActiveFilters));
      return;
    }

    if (state.layout === 'table') {
      container.className = '';
      container.appendChild(renderItemsTable(pageItems, isTrash));
    } else {
      container.className = state.layout === 'list' ? 'items-list' : 'items-grid';
      pageItems.forEach(function (item) {
        container.appendChild(renderItemCard(item, isTrash));
      });
    }
  }

  function createEmptyState(isTrash, hasFilters) {
    var box = document.createElement('div');
    box.className = 'empty-state';
    var h = document.createElement('h3');
    var p = document.createElement('p');
    box.appendChild(h);
    box.appendChild(p);

    if (isTrash) {
      h.textContent = 'Thùng rác đang trống';
      p.textContent = 'Các mục bị xóa mềm sẽ nằm tại đây để bạn khôi phục khi cần.';
      return box;
    }

    if (hasFilters) {
      h.textContent = 'Không tìm thấy mục phù hợp';
      p.textContent = 'Thử xóa bớt bộ lọc hoặc tìm bằng từ khóa khác.';
      var clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'btn btn-secondary btn-sm';
      clearBtn.textContent = 'Xóa toàn bộ bộ lọc';
      clearBtn.addEventListener('click', resetAllFilters);
      box.appendChild(clearBtn);
      return box;
    }

    h.textContent = 'Kho lưu trữ chưa có mục nào';
    p.textContent = 'Dán một liên kết vào ô Thêm nhanh phía trên hoặc bấm nút để lưu mục đầu tiên.';
    if (!state.isReadOnly) {
      var addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn btn-primary btn-sm';
      addBtn.textContent = '+ Thêm mục đầu tiên';
      addBtn.addEventListener('click', function () { openItemModal(); });
      box.appendChild(addBtn);
    }
    return box;
  }

  function renderItemCard(item, isTrash) {
    var card = document.createElement('article');
    card.className = 'item-card';
    card.setAttribute('data-id', item.id);

    // Kéo thả sắp xếp khi ở chế độ mặc định
    if (!isTrash && !state.isReadOnly && state.sortBy === 'custom') {
      card.draggable = true;
      attachDragHandlers(card, item.id);
    }

    var top = document.createElement('div');
    top.className = 'item-card-top';
    top.appendChild(createItemIconNode(item));

    var titleBlock = document.createElement('div');
    titleBlock.className = 'item-title-block';

    var titleEl = document.createElement('h3');
    titleEl.className = 'item-title';
    titleEl.appendChild(createHighlightedFragment(item.title || '(Không tiêu đề)', state.searchQuery));
    titleEl.addEventListener('click', function () {
      openDetailModal(item.id);
    });
    titleBlock.appendChild(titleEl);

    // Metadata dùng dấu ngăn cách typographic (·), KHÔNG bọc pill
    var metaLine = document.createElement('div');
    metaLine.className = 'item-meta-line tabular-nums';
    var metaParts = [TYPE_LABELS[item.type] || item.type];
    if (item.category) metaParts.push(getCategoryName(item.category));
    if (item.project) metaParts.push(getProjectName(item.project));
    if (item.priority === 'urgent' || item.priority === 'high') {
      metaParts.push('Ưu tiên ' + (PRIORITY_LABELS[item.priority] || item.priority));
    }
    if (item.type === 'link' && item.clickCount > 0) {
      metaParts.push(item.clickCount + ' lượt mở');
    }
    if (item.pinned) metaParts.push('Đã ghim');

    metaLine.textContent = metaParts.join(' · ');

    // Nhắc hạn công việc
    if (item.type === 'task') {
      var taskInfo = evaluateTaskDeadline(item);
      if (taskInfo.label) {
        var sep = document.createTextNode(' · ');
        var stSpan = document.createElement('span');
        stSpan.className = taskInfo.cls;
        stSpan.textContent = taskInfo.label;
        metaLine.appendChild(sep);
        metaLine.appendChild(stSpan);
      }
    }

    titleBlock.appendChild(metaLine);
    top.appendChild(titleBlock);
    card.appendChild(top);

    if (item.url && isSafeHttpUrl(item.url)) {
      var urlDiv = document.createElement('div');
      urlDiv.className = 'item-url';
      urlDiv.appendChild(createHighlightedFragment(item.url, state.searchQuery));
      card.appendChild(urlDiv);
    }

    // Đoạn trích nội dung
    var snippetText = getSnippetText(item);
    if (snippetText) {
      var snip = document.createElement('div');
      snip.className = 'item-snippet';
      if (item.type === 'account') {
        snip.textContent = 'Thông tin đăng nhập được mã hóa AES-GCM';
      } else {
        snip.appendChild(createHighlightedFragment(snippetText, state.searchQuery));
      }
      card.appendChild(snip);
    }

    // Thẻ tags
    var tags = parseTags(item.tags);
    if (tags.length > 0) {
      var tagsLine = document.createElement('div');
      tagsLine.className = 'item-tags-line';
      tags.forEach(function (tag) {
        var tBtn = document.createElement('button');
        tBtn.type = 'button';
        tBtn.className = 'tag-inline-btn';
        tBtn.appendChild(createHighlightedFragment('#' + tag, state.searchQuery));
        tBtn.addEventListener('click', function () {
          state.filterTag = state.filterTag === tag ? '' : tag;
          state.page = 1;
          renderAll();
        });
        tagsLine.appendChild(tBtn);
      });
      card.appendChild(tagsLine);
    }

    // Thanh hành động
    card.appendChild(createItemActionsBar(item, isTrash));
    return card;
  }

  function renderItemsTable(items, isTrash) {
    var wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    var table = document.createElement('table');
    table.className = 'data-table';

    var thead = document.createElement('thead');
    var trH = document.createElement('tr');
    ['Tiêu đề', 'Loại', 'Danh mục / Dự án', 'Trạng thái / Hạn', 'Lượt mở', 'Cập nhật', 'Thao tác'].forEach(function (h, idx) {
      var th = document.createElement('th');
      th.textContent = h;
      if (idx === 4) th.className = 'num-col';
      trH.appendChild(th);
    });
    thead.appendChild(trH);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    items.forEach(function (item) {
      var tr = document.createElement('tr');
      if (!isTrash && !state.isReadOnly && state.sortBy === 'custom') {
        tr.draggable = true;
        attachDragHandlers(tr, item.id);
      }

      var tdTitle = document.createElement('td');
      var btnTitle = document.createElement('button');
      btnTitle.type = 'button';
      btnTitle.className = 'inline-link';
      btnTitle.style.textAlign = 'left';
      btnTitle.appendChild(createHighlightedFragment(item.title || '(Chưa đặt tên)', state.searchQuery));
      btnTitle.addEventListener('click', function () { openDetailModal(item.id); });
      tdTitle.appendChild(btnTitle);
      tr.appendChild(tdTitle);

      var tdType = document.createElement('td');
      tdType.textContent = TYPE_LABELS[item.type] || item.type;
      tr.appendChild(tdType);

      var tdCat = document.createElement('td');
      tdCat.textContent = [getCategoryName(item.category), getProjectName(item.project)].filter(Boolean).join(' / ') || '—';
      tr.appendChild(tdCat);

      var tdStatus = document.createElement('td');
      if (item.type === 'task') {
        var info = evaluateTaskDeadline(item);
        tdStatus.className = info.cls;
        tdStatus.textContent = (STATUS_LABELS[item.status] || item.status) + (info.label ? ' · ' + info.label : '');
      } else {
        tdStatus.textContent = PRIORITY_LABELS[item.priority] || item.priority;
      }
      tr.appendChild(tdStatus);

      var tdClicks = document.createElement('td');
      tdClicks.className = 'num-col tabular-nums';
      tdClicks.textContent = String(Number(item.clickCount) || 0);
      tr.appendChild(tdClicks);

      var tdDate = document.createElement('td');
      tdDate.className = 'tabular-nums';
      tdDate.textContent = formatDateVN(item.updatedAt || item.createdAt);
      tr.appendChild(tdDate);

      var tdAct = document.createElement('td');
      tdAct.appendChild(createItemActionsBar(item, isTrash, true));
      tr.appendChild(tdAct);

      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  }

  function createItemActionsBar(item, isTrash, compact) {
    var bar = document.createElement('div');
    bar.className = compact ? 'item-action-group' : 'item-card-actions';

    var left = document.createElement('div');
    left.className = 'item-action-group';

    if (isTrash) {
      if (!state.isReadOnly) {
        left.appendChild(makeMiniBtn('Khôi phục', '', function () { restoreItem(item.id); }));
        left.appendChild(makeMiniBtn('Xóa vĩnh viễn', 'danger', function () { confirmHardDelete(item); }));
      }
      bar.appendChild(left);
      return bar;
    }

    if (item.url && isSafeHttpUrl(item.url)) {
      var a = document.createElement('a');
      a.href = item.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'mini-btn active';
      a.textContent = 'Mở nhanh';
      a.addEventListener('click', function () {
        recordItemClick(item.id);
      });
      left.appendChild(a);
    }

    if (item.type === 'task' && !state.isReadOnly) {
      var nextStatus = item.status === 'done' ? 'todo' : (item.status === 'doing' ? 'done' : 'doing');
      var stLabel = item.status === 'done' ? 'Mở lại' : (item.status === 'doing' ? 'Xong' : 'Làm');
      left.appendChild(makeMiniBtn(stLabel, item.status === 'done' ? 'active' : '', function () {
        cycleTaskStatus(item.id, nextStatus);
      }));
    }

    if (item.type === 'file' && item.driveFileId) {
      left.appendChild(makeMiniBtn('Xem trước', 'active', function () { openDetailModal(item.id); }));
    } else if (item.type === 'account') {
      left.appendChild(makeMiniBtn('Giải mã', 'active', function () { openDetailModal(item.id); }));
    } else {
      left.appendChild(makeMiniBtn('Chi tiết', '', function () { openDetailModal(item.id); }));
    }

    bar.appendChild(left);

    if (!state.isReadOnly) {
      var right = document.createElement('div');
      right.className = 'item-action-group';
      right.appendChild(makeMiniBtn(item.pinned ? 'Bỏ ghim' : 'Ghim', item.pinned ? 'active' : '', function () {
        toggleItemFlag(item.id, 'pinned');
      }));
      right.appendChild(makeMiniBtn(item.favorite ? '★' : '☆', item.favorite ? 'active' : '', function () {
        toggleItemFlag(item.id, 'favorite');
      }, 'Yêu thích'));
      right.appendChild(makeMiniBtn('Sửa', '', function () { openItemModal(item); }));
      right.appendChild(makeMiniBtn('Xóa', 'danger', function () { softDeleteItem(item.id); }));
      bar.appendChild(right);
    }

    return bar;
  }

  function makeMiniBtn(label, extraClass, onClick, title) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini-btn' + (extraClass ? ' ' + extraClass : '');
    btn.textContent = label;
    if (title) btn.title = title;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  function createItemIconNode(item) {
    if (item.type === 'link' && item.url && isSafeHttpUrl(item.url)) {
      try {
        var host = new URL(item.url).hostname;
        var img = document.createElement('img');
        img.className = 'item-favicon';
        img.alt = '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.src = 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(host) + '&sz=64';
        img.addEventListener('error', function () {
          var fallback = makeGlyphIcon('L');
          if (img.parentNode) img.parentNode.replaceChild(fallback, img);
        });
        return img;
      } catch (e) {}
    }
    var glyphMap = { link: 'L', note: 'N', file: 'F', task: 'T', account: 'K' };
    return makeGlyphIcon(glyphMap[item.type] || '•');
  }

  function makeGlyphIcon(ch) {
    var span = document.createElement('span');
    span.className = 'item-type-glyph';
    span.textContent = ch;
    return span;
  }

  /* ==================== DRAG & DROP SẮP XẾP ==================== */

  function attachDragHandlers(el, itemId) {
    el.addEventListener('dragstart', function (e) {
      state.dragItemId = itemId;
      el.classList.add('dragging');
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    el.addEventListener('dragend', function () {
      state.dragItemId = null;
      el.classList.remove('dragging');
      document.querySelectorAll('.drag-over').forEach(function (n) { n.classList.remove('drag-over'); });
    });
    el.addEventListener('dragover', function (e) {
      e.preventDefault();
      if (state.dragItemId && state.dragItemId !== itemId) {
        el.classList.add('drag-over');
      }
    });
    el.addEventListener('dragleave', function () {
      el.classList.remove('drag-over');
    });
    el.addEventListener('drop', function (e) {
      e.preventDefault();
      el.classList.remove('drag-over');
      if (!state.dragItemId || state.dragItemId === itemId) return;
      reorderItems(state.dragItemId, itemId);
    });
  }

  function reorderItems(dragId, targetId) {
    var currentIds = getFilteredItems().map(function (i) { return i.id; });
    var allOrder = state.customOrder.slice();
    currentIds.forEach(function (id) {
      if (allOrder.indexOf(id) === -1) allOrder.push(id);
    });
    var fromIdx = allOrder.indexOf(dragId);
    var toIdx = allOrder.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    allOrder.splice(fromIdx, 1);
    allOrder.splice(toIdx, 0, dragId);
    state.customOrder = allOrder;
    persistLocalState();
    renderItemsWorkspace();
  }

  /* ==================== CRUD MỤC, QUICK ADD, UNDO & UPLOAD DRIVE ==================== */

  function pushUndoSnapshot(label, itemSnapshot) {
    state.undoStack.push({
      label: label,
      snapshot: JSON.parse(JSON.stringify(itemSnapshot)),
      time: Date.now()
    });
    if (state.undoStack.length > 15) state.undoStack.shift();
  }

  async function undoLastAction() {
    if (state.undoStack.length === 0 || state.isReadOnly) return;
    var entry = state.undoStack.pop();
    var snap = entry.snapshot;
    var idx = state.items.findIndex(function (i) { return i.id === snap.id; });
    if (idx >= 0) {
      state.items[idx] = snap;
    } else {
      state.items.unshift(snap);
    }
    persistLocalState();
    renderAll();
    showToast('Đã hoàn tác: ' + entry.label, 'success');
    await enqueueOrRun('upsertItem', snap, true);
  }

  async function recordItemClick(id) {
    var item = state.items.find(function (i) { return i.id === id; });
    if (!item) return;
    item.clickCount = (Number(item.clickCount) || 0) + 1;
    item.updatedAt = new Date().toISOString();
    persistLocalState();
    if (state.view === 'dashboard') renderDashboard();
    else renderItemsWorkspace();

    if (!state.isReadOnly) {
      await enqueueOrRun('incrementClick', { id: id }, true);
    }
  }

  async function toggleItemFlag(id, flag) {
    var item = state.items.find(function (i) { return i.id === id; });
    if (!item || state.isReadOnly) return;
    pushUndoSnapshot('Đổi trạng thái ' + item.title, item);
    item[flag] = !item[flag];
    item.updatedAt = new Date().toISOString();
    persistLocalState();
    renderAll();
    await enqueueOrRun('upsertItem', item, true);
  }

  async function cycleTaskStatus(id, nextStatus) {
    var item = state.items.find(function (i) { return i.id === id; });
    if (!item || state.isReadOnly) return;
    pushUndoSnapshot('Đổi trạng thái công việc', item);
    item.status = nextStatus;
    item.updatedAt = new Date().toISOString();
    persistLocalState();
    renderAll();
    await enqueueOrRun('upsertItem', item, true);
  }

  async function softDeleteItem(id) {
    var item = state.items.find(function (i) { return i.id === id; });
    if (!item || state.isReadOnly) return;
    pushUndoSnapshot('Xóa "' + item.title + '"', item);
    item.deleted = true;
    item.updatedAt = new Date().toISOString();
    persistLocalState();
    renderAll();
    showToast('Đã chuyển vào thùng rác.', '', {
      label: 'Hoàn tác',
      onClick: undoLastAction
    });
    await enqueueOrRun('softDeleteItem', { id: id }, true);
  }

  async function restoreItem(id) {
    var item = state.items.find(function (i) { return i.id === id; });
    if (!item || state.isReadOnly) return;
    item.deleted = false;
    item.updatedAt = new Date().toISOString();
    persistLocalState();
    renderAll();
    showToast('Đã khôi phục mục.', 'success');
    await enqueueOrRun('restoreItem', { id: id }, true);
  }

  function confirmHardDelete(item) {
    openConfirmDialog(
      'Xóa vĩnh viễn "' + (item.title || item.id) + '"? Nếu mục có tệp trên Google Drive, tệp cũng sẽ được chuyển vào thùng rác Drive.',
      async function () {
        state.items = state.items.filter(function (i) { return i.id !== item.id; });
        persistLocalState();
        renderAll();
        showToast('Đã xóa vĩnh viễn.', 'success');
        await enqueueOrRun('hardDeleteItem', { id: item.id }, true);
      }
    );
  }

  async function handleQuickAddSubmit(e) {
    e.preventDefault();
    if (state.isReadOnly) return;
    var input = document.getElementById('quick-add-input');
    var raw = input.value.trim();
    if (!raw) return;

    var now = new Date().toISOString();
    var item = {
      id: genId('itm'),
      type: 'note',
      title: raw,
      url: '',
      content: '',
      category: state.filterCategory || (state.categories[0] ? state.categories[0].id : ''),
      tags: state.filterTag || '',
      project: state.filterProject || '',
      priority: 'medium',
      status: 'todo',
      pinned: false,
      favorite: false,
      clickCount: 0,
      driveFileId: '',
      createdAt: now,
      updatedAt: now,
      deleted: false
    };

    if (/^https?:\/\/\S+$/i.test(raw)) {
      item.type = 'link';
      item.url = raw;
      var dup = findDuplicateLink(raw);
      if (dup) {
        showToast('Cảnh báo: Link này đã tồn tại ở mục "' + dup.title + '"!', 'error');
      }
      try {
        item.title = new URL(raw).hostname.replace(/^www\./, '');
      } catch (err) {
        item.title = raw;
      }
      // Tự lấy tiêu đề từ Apps Script nền
      if (state.apiUrl && navigator.onLine) {
        callApi('fetchUrlMeta', { url: raw }).then(function (meta) {
          if (meta && meta.title) {
            item.title = meta.title;
            if (!item.content && meta.description) item.content = meta.description;
            persistLocalState();
            renderAll();
            enqueueOrRun('upsertItem', item, true);
          }
        }).catch(function () {});
      }
    } else if (/^t:\s*/i.test(raw)) {
      item.type = 'task';
      item.title = raw.replace(/^t:\s*/i, '');
      item.content = JSON.stringify({ dueDate: getLocalDateStr(new Date()), notes: '' });
    } else if (/^n:\s*/i.test(raw)) {
      item.type = 'note';
      item.title = raw.replace(/^n:\s*/i, '').slice(0, 60);
      item.content = raw.replace(/^n:\s*/i, '');
    } else {
      item.type = 'note';
      item.title = raw.slice(0, 60);
      item.content = raw;
    }

    input.value = '';
    state.items.unshift(item);
    persistLocalState();
    renderAll();
    showToast('Đã lưu nhanh "' + item.title + '".', 'success');
    await enqueueOrRun('upsertItem', item, true);
  }

  /* ==================== MODAL THÊM / SỬA MỤC ==================== */

  function openItemModal(existingItem, prefill) {
    if (state.isReadOnly) return;
    var form = document.getElementById('item-form');
    form.reset();
    state.pendingUploadFile = null;
    document.getElementById('selected-file-info').hidden = true;
    document.getElementById('duplicate-url-warning').hidden = true;

    populateCategoryProjectSelects();
    populateTagsDatalist();

    var data = existingItem || prefill || {};
    var type = data.type || state.filterType || 'link';

    document.getElementById('item-id').value = existingItem ? existingItem.id : '';
    document.getElementById('item-modal-title').textContent = existingItem ? 'Chỉnh sửa mục' : 'Thêm mục mới';
    document.getElementById('item-title').value = data.title || '';
    document.getElementById('item-url').value = data.url || '';
    document.getElementById('item-category').value = data.category || state.filterCategory || '';
    document.getElementById('item-project').value = data.project || state.filterProject || '';
    document.getElementById('item-priority').value = data.priority || 'medium';
    document.getElementById('item-tags').value = data.tags || state.filterTag || '';
    document.getElementById('item-pinned').checked = Boolean(data.pinned);
    document.getElementById('item-favorite').checked = Boolean(data.favorite);
    document.getElementById('item-drive-file-id').value = data.driveFileId || '';

    document.getElementById('acc-username').value = '';
    document.getElementById('acc-password').value = '';
    document.getElementById('acc-secret').value = '';

    if (type === 'task') {
      var tMeta = getTaskMeta(data);
      document.getElementById('item-due-date').value = tMeta.dueDate || '';
      document.getElementById('item-status').value = data.status || 'todo';
      document.getElementById('item-content').value = tMeta.notes || '';
    } else if (type === 'account') {
      document.getElementById('item-content').value = '';
      if (existingItem && existingItem.content && state.masterPassword) {
        decryptAccountData(existingItem.content, state.masterPassword)
          .then(function (acc) {
            document.getElementById('acc-username').value = acc.username || '';
            document.getElementById('acc-password').value = acc.password || '';
            document.getElementById('acc-secret').value = acc.secret || '';
          })
          .catch(function () {});
      }
    } else {
      document.getElementById('item-content').value = data.content || '';
    }

    if (existingItem && existingItem.driveFileId) {
      var infoEl = document.getElementById('selected-file-info');
      infoEl.hidden = false;
      infoEl.textContent = 'Đang gắn tệp Drive ID: ' + existingItem.driveFileId;
    }

    setItemModalType(type);
    switchMarkdownTab('write');
    openModal('item-modal');
    setTimeout(function () {
      var focusEl = type === 'link' ? document.getElementById('item-url') : document.getElementById('item-title');
      focusEl.focus();
    }, 40);
  }

  function setItemModalType(type) {
    document.getElementById('item-type').value = type;
    document.querySelectorAll('#item-type-selector .seg-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-item-type') === type);
    });

    document.getElementById('field-url-wrap').hidden = !(type === 'link' || type === 'account' || type === 'file');
    document.getElementById('btn-fetch-meta').hidden = type !== 'link';
    document.getElementById('field-file-wrap').hidden = type !== 'file';
    document.getElementById('field-task-wrap').hidden = type !== 'task';
    document.getElementById('field-account-wrap').hidden = type !== 'account';
    document.getElementById('field-content-wrap').hidden = type === 'account';
  }

  async function handleSaveItemSubmit(e) {
    e.preventDefault();
    if (state.isReadOnly) return;

    var editId = document.getElementById('item-id').value;
    var existing = editId ? state.items.find(function (i) { return i.id === editId; }) : null;
    var type = document.getElementById('item-type').value;
    var title = document.getElementById('item-title').value.trim();
    var url = document.getElementById('item-url').value.trim();

    if (!title) {
      showToast('Vui lòng nhập tiêu đề.', 'error');
      return;
    }
    if (url && !isSafeHttpUrl(url)) {
      showToast('URL phải bắt đầu bằng http:// hoặc https://', 'error');
      return;
    }

    var contentVal = document.getElementById('item-content').value;
    var statusVal = type === 'task' ? document.getElementById('item-status').value : 'active';
    var driveFileId = document.getElementById('item-drive-file-id').value.trim();

    if (type === 'task') {
      contentVal = JSON.stringify({
        dueDate: document.getElementById('item-due-date').value || '',
        notes: contentVal
      });
    }

    if (type === 'account') {
      var accObj = {
        username: document.getElementById('acc-username').value.trim(),
        password: document.getElementById('acc-password').value,
        secret: document.getElementById('acc-secret').value.trim()
      };
      if (!state.masterPassword) {
        requestVaultUnlock(function () {
          document.getElementById('item-form').requestSubmit();
        });
        return;
      }
      contentVal = await encryptAccountData(accObj, state.masterPassword);
    }

    var saveBtn = document.getElementById('btn-save-item');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Đang lưu...';

    try {
      // Nếu có file mới chọn để upload lên Google Drive
      if (type === 'file' && state.pendingUploadFile) {
        if (!state.apiUrl || !navigator.onLine) {
          throw new Error('Cần kết nối Google Apps Script và có mạng để tải tệp lên Google Drive.');
        }
        saveBtn.textContent = 'Đang tải tệp lên Drive...';
        var base64 = await readFileAsBase64(state.pendingUploadFile);
        var uploadRes = await callApi('uploadFile', {
          fileName: state.pendingUploadFile.name,
          mimeType: state.pendingUploadFile.type || 'application/octet-stream',
          base64Data: base64
        });
        driveFileId = uploadRes.driveFileId;
        if (!url && uploadRes.fileUrl) url = uploadRes.fileUrl;
      }

      var now = new Date().toISOString();
      var itemObj = {
        id: existing ? existing.id : genId('itm'),
        type: type,
        title: title,
        url: url,
        content: contentVal,
        category: document.getElementById('item-category').value,
        tags: document.getElementById('item-tags').value.trim(),
        project: document.getElementById('item-project').value,
        priority: document.getElementById('item-priority').value,
        status: statusVal,
        pinned: document.getElementById('item-pinned').checked,
        favorite: document.getElementById('item-favorite').checked,
        clickCount: existing ? (Number(existing.clickCount) || 0) : 0,
        driveFileId: driveFileId,
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now,
        deleted: existing ? Boolean(existing.deleted) : false
      };

      if (existing) {
        pushUndoSnapshot('Sửa "' + existing.title + '"', existing);
        var idx = state.items.findIndex(function (i) { return i.id === existing.id; });
        if (idx >= 0) state.items[idx] = itemObj;
      } else {
        state.items.unshift(itemObj);
      }

      persistLocalState();
      closeModal('item-modal');
      renderAll();
      showToast(existing ? 'Đã cập nhật mục.' : 'Đã thêm mục mới.', 'success');
      await enqueueOrRun('upsertItem', itemObj, true);
    } catch (err) {
      showToast((err && err.message) || 'Không thể lưu mục.', 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Lưu mục';
    }
  }

  /* ==================== MODAL CHI TIẾT, XEM TRƯỚC DRIVE & GIẢI MÃ TÀI KHOẢN ==================== */

  function openDetailModal(itemId) {
    var item = state.items.find(function (i) { return i.id === itemId; });
    if (!item) return;

    document.getElementById('detail-kicker').textContent =
      [TYPE_LABELS[item.type] || item.type, getCategoryName(item.category), getProjectName(item.project)]
        .filter(Boolean)
        .join(' · ');
    document.getElementById('detail-modal-title').textContent = item.title || '(Chưa đặt tên)';

    var body = document.getElementById('detail-modal-body');
    var footer = document.getElementById('detail-modal-footer');
    body.innerHTML = '';
    footer.innerHTML = '';

    if (item.url && isSafeHttpUrl(item.url)) {
      var urlBox = document.createElement('div');
      urlBox.className = 'secret-field-row';
      var a = document.createElement('a');
      a.href = item.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'mono';
      a.style.cssText = 'color:var(--accent);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      a.textContent = item.url;
      a.addEventListener('click', function () { recordItemClick(item.id); });
      var copyUrlBtn = makeMiniBtn('Sao chép', '', function () { copyText(item.url, 'Đã sao chép đường dẫn.'); });
      urlBox.appendChild(a);
      urlBox.appendChild(copyUrlBtn);
      body.appendChild(urlBox);
    }

    if (item.type === 'account') {
      renderAccountDetailBody(body, item);
    } else if (item.type === 'file' && item.driveFileId) {
      renderDriveFilePreviewBody(body, item);
    } else if (item.type === 'task') {
      var meta = getTaskMeta(item);
      var statusRow = document.createElement('div');
      statusRow.style.cssText = 'font-size:13px;color:var(--text-secondary);';
      var deadlineInfo = evaluateTaskDeadline(item);
      statusRow.textContent = 'Trạng thái: ' + (STATUS_LABELS[item.status] || item.status) +
        (meta.dueDate ? ' · Hạn: ' + meta.dueDate : '') +
        (deadlineInfo.label ? ' (' + deadlineInfo.label + ')' : '');
      body.appendChild(statusRow);

      var mdBox = document.createElement('div');
      mdBox.className = 'markdown-body';
      renderSafeMarkdown(mdBox, meta.notes || '', function (lineIdx, checked) {
        if (state.isReadOnly) return;
        toggleMarkdownChecklist(item, lineIdx, checked, true);
      });
      body.appendChild(mdBox);
    } else {
      var mdContainer = document.createElement('div');
      mdContainer.className = 'markdown-body';
      renderSafeMarkdown(mdContainer, item.content || '', function (lineIdx, checked) {
        if (state.isReadOnly) return;
        toggleMarkdownChecklist(item, lineIdx, checked, false);
      });
      body.appendChild(mdContainer);
    }

    // Footer buttons
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-ghost';
    closeBtn.textContent = 'Đóng';
    closeBtn.addEventListener('click', function () { closeModal('detail-modal'); });
    footer.appendChild(closeBtn);

    if (!state.isReadOnly && !item.deleted) {
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-primary';
      editBtn.textContent = 'Chỉnh sửa';
      editBtn.addEventListener('click', function () {
        closeModal('detail-modal');
        openItemModal(item);
      });
      footer.appendChild(editBtn);
    }

    openModal('detail-modal');
  }

  function toggleMarkdownChecklist(item, lineIdx, checked, isTaskNotes) {
    var raw = isTaskNotes ? (getTaskMeta(item).notes || '') : (item.content || '');
    var lines = raw.replace(/\r\n/g, '\n').split('\n');
    if (lines[lineIdx] !== undefined) {
      lines[lineIdx] = lines[lineIdx].replace(/\[([ xX])\]/, checked ? '[x]' : '[ ]');
      var nextText = lines.join('\n');
      if (isTaskNotes) {
        var meta = getTaskMeta(item);
        item.content = JSON.stringify({ dueDate: meta.dueDate || '', notes: nextText });
      } else {
        item.content = nextText;
      }
      item.updatedAt = new Date().toISOString();
      persistLocalState();
      enqueueOrRun('upsertItem', item, true);
    }
  }

  function renderAccountDetailBody(body, item) {
    if (state.isReadOnly) {
      var msg = document.createElement('p');
      msg.textContent = 'Không thể xem thông tin tài khoản ở chế độ chỉ xem.';
      body.appendChild(msg);
      return;
    }

    if (!state.masterPassword) {
      var lockedBox = document.createElement('div');
      lockedBox.className = 'account-box';
      var p = document.createElement('p');
      p.style.margin = '0';
      p.textContent = 'Dữ liệu tài khoản đang được mã hóa bằng AES-GCM. Nhập Master Password để giải mã tại trình duyệt.';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary btn-sm';
      btn.style.alignSelf = 'flex-start';
      btn.textContent = 'Nhập Master Password để mở';
      btn.addEventListener('click', function () {
        requestVaultUnlock(function () {
          openDetailModal(item.id);
        });
      });
      lockedBox.appendChild(p);
      lockedBox.appendChild(btn);
      body.appendChild(lockedBox);
      return;
    }

    var statusDiv = document.createElement('div');
    statusDiv.textContent = 'Đang giải mã AES-GCM...';
    body.appendChild(statusDiv);

    decryptAccountData(item.content, state.masterPassword)
      .then(function (acc) {
        statusDiv.remove();
        [
          { label: 'Tên đăng nhập', value: acc.username || '', secret: false },
          { label: 'Mật khẩu', value: acc.password || '', secret: true },
          { label: 'Mã 2FA / Ghi chú mật', value: acc.secret || '', secret: false }
        ].forEach(function (field) {
          if (!field.value) return;
          var wrap = document.createElement('div');
          wrap.className = 'form-row';
          var lbl = document.createElement('span');
          lbl.className = 'form-label';
          lbl.textContent = field.label;
          var row = document.createElement('div');
          row.className = 'secret-field-row';
          var valSpan = document.createElement('span');
          valSpan.className = 'mono';
          valSpan.textContent = field.secret ? '••••••••••••' : field.value;
          var btns = document.createElement('div');
          btns.className = 'item-action-group';
          if (field.secret) {
            var revealed = false;
            var toggleBtn = makeMiniBtn('Hiện', '', function () {
              revealed = !revealed;
              valSpan.textContent = revealed ? field.value : '••••••••••••';
              toggleBtn.textContent = revealed ? 'Ẩn' : 'Hiện';
            });
            btns.appendChild(toggleBtn);
          }
          btns.appendChild(makeMiniBtn('Sao chép', 'active', function () {
            copyText(field.value, 'Đã sao chép ' + field.label.toLowerCase() + '.');
          }));
          row.appendChild(valSpan);
          row.appendChild(btns);
          wrap.appendChild(lbl);
          wrap.appendChild(row);
          body.appendChild(wrap);
        });
      })
      .catch(function (err) {
        statusDiv.style.color = 'var(--danger)';
        statusDiv.textContent = err.message + ' ';
        var retryBtn = makeMiniBtn('Nhập lại Master Password', 'active', function () {
          state.masterPassword = null;
          requestVaultUnlock(function () { openDetailModal(item.id); });
        });
        statusDiv.appendChild(retryBtn);
      });
  }

  function renderDriveFilePreviewBody(body, item) {
    if (item.content) {
      var md = document.createElement('div');
      md.className = 'markdown-body';
      renderSafeMarkdown(md, item.content);
      body.appendChild(md);
    }

    var previewContainer = document.createElement('div');
    previewContainer.textContent = 'Đang tải bản xem trước từ Google Drive...';
    previewContainer.style.fontSize = '13px';
    body.appendChild(previewContainer);

    if (state.apiUrl && navigator.onLine) {
      callApi('getFilePreview', { driveFileId: item.driveFileId })
        .then(function (res) {
          previewContainer.innerHTML = '';
          if (!res.tooLargeForInline && res.base64Data) {
            var dataUri = 'data:' + (res.mimeType || 'application/octet-stream') + ';base64,' + res.base64Data;
            if ((res.mimeType || '').indexOf('image/') === 0) {
              var img = document.createElement('img');
              img.className = 'drive-preview-img';
              img.src = dataUri;
              img.alt = res.fileName || item.title;
              previewContainer.appendChild(img);
              return;
            }
            if (res.mimeType === 'application/pdf') {
              var obj = document.createElement('iframe');
              obj.className = 'drive-preview-frame';
              obj.src = dataUri;
              obj.title = res.fileName || item.title;
              previewContainer.appendChild(obj);
              return;
            }
          }
          // Fallback sang Google Drive preview iframe
          var iframe = document.createElement('iframe');
          iframe.className = 'drive-preview-frame';
          iframe.src = 'https://drive.google.com/file/d/' + encodeURIComponent(item.driveFileId) + '/preview';
          iframe.title = item.title;
          previewContainer.appendChild(iframe);
        })
        .catch(function () {
          previewContainer.innerHTML = '';
          var iframe = document.createElement('iframe');
          iframe.className = 'drive-preview-frame';
          iframe.src = 'https://drive.google.com/file/d/' + encodeURIComponent(item.driveFileId) + '/preview';
          iframe.title = item.title;
          previewContainer.appendChild(iframe);
        });
    } else {
      previewContainer.textContent = 'Cần kết nối mạng và Google Apps Script để xem trước tệp Drive.';
    }
  }

  /* ==================== EXPORT / IMPORT / BACKUP / TRIGGERS / SHARE ==================== */

  function exportJSON() {
    var payload = {
      exportedAt: new Date().toISOString(),
      items: state.items,
      categories: state.categories,
      projects: state.projects
    };
    downloadBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }),
      'kho-luu-tru-' + getLocalDateStr(new Date()) + '.json'
    );
    showToast('Đã xuất tệp JSON.', 'success');
  }

  function exportCSV() {
    var headers = ['id', 'type', 'title', 'url', 'content', 'category', 'tags', 'project', 'priority', 'status', 'pinned', 'favorite', 'clickCount', 'driveFileId', 'createdAt', 'updatedAt', 'deleted'];
    var lines = [headers.join(',')];
    state.items.forEach(function (it) {
      var row = headers.map(function (h) {
        var val = it[h] !== undefined && it[h] !== null ? String(it[h]) : '';
        return '"' + val.replace(/"/g, '""') + '"';
      });
      lines.push(row.join(','));
    });
    // UTF-8 BOM để mở tiếng Việt chuẩn trên Microsoft Excel
    var csvContent = '\uFEFF' + lines.join('\r\n');
    downloadBlob(
      new Blob([csvContent], { type: 'text/csv;charset=utf-8' }),
      'kho-luu-tru-' + getLocalDateStr(new Date()) + '.csv'
    );
    showToast('Đã xuất tệp CSV.', 'success');
  }

  async function handleImportFile(file) {
    if (!file) return;
    var text = await file.text();
    var importedItems = [];
    var importedCats = [];
    var importedProjs = [];

    try {
      if (file.name.toLowerCase().endsWith('.json')) {
        var data = JSON.parse(text);
        if (Array.isArray(data)) importedItems = data;
        else {
          importedItems = Array.isArray(data.items) ? data.items : [];
          importedCats = Array.isArray(data.categories) ? data.categories : [];
          importedProjs = Array.isArray(data.projects) ? data.projects : [];
        }
      } else {
        importedItems = parseCSVToItems(text);
      }
    } catch (err) {
      showToast('Không thể đọc tệp nhập: định dạng không hợp lệ.', 'error');
      return;
    }

    if (importedItems.length === 0) {
      showToast('Tệp không có mục nào để nhập.', 'error');
      return;
    }

    openConfirmDialog('Nhập ' + importedItems.length + ' mục từ tệp "' + file.name + '" vào kho?', async function () {
      var map = {};
      state.items.forEach(function (i) { map[i.id] = i; });
      importedItems.forEach(function (it) {
        if (!it.id) it.id = genId('itm');
        map[it.id] = Object.assign({
          type: 'link',
          priority: 'medium',
          status: 'todo',
          pinned: false,
          favorite: false,
          clickCount: 0,
          deleted: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }, it);
      });
      state.items = Object.values(map);

      if (importedCats.length) state.categories = mergeById(state.categories, importedCats);
      if (importedProjs.length) state.projects = mergeById(state.projects, importedProjs);

      persistLocalState();
      renderAll();
      showToast('Đã nhập ' + importedItems.length + ' mục.', 'success');

      if (state.apiUrl && navigator.onLine) {
        try {
          await callApi('importData', { items: importedItems, categories: importedCats, projects: importedProjs });
        } catch (err) {
          handleApiError(err, false);
        }
      }
    });
  }

  function parseCSVToItems(csvText) {
    var clean = csvText.replace(/^\uFEFF/, '');
    var rows = [];
    var cur = '';
    var inQuotes = false;
    var row = [];
    for (var i = 0; i < clean.length; i++) {
      var ch = clean[i];
      if (inQuotes) {
        if (ch === '"' && clean[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ',') { row.push(cur); cur = ''; }
        else if (ch === '\n' || ch === '\r') {
          if (ch === '\r' && clean[i + 1] === '\n') i++;
          row.push(cur);
          if (row.some(function (c) { return c.length > 0; })) rows.push(row);
          row = [];
          cur = '';
        } else {
          cur += ch;
        }
      }
    }
    if (cur.length > 0 || row.length > 0) {
      row.push(cur);
      rows.push(row);
    }
    if (rows.length < 2) return [];
    var headers = rows[0];
    return rows.slice(1).map(function (r) {
      var obj = {};
      headers.forEach(function (h, idx) { obj[h] = r[idx] || ''; });
      obj.pinned = String(obj.pinned).toLowerCase() === 'true';
      obj.favorite = String(obj.favorite).toLowerCase() === 'true';
      obj.deleted = String(obj.deleted).toLowerCase() === 'true';
      obj.clickCount = Number(obj.clickCount) || 0;
      return obj;
    });
  }

  /* ==================== GẮN SỰ KIỆN TĨNH & PHÍM TẮT ==================== */

  function bindStaticEvents() {
    // Online / Offline
    window.addEventListener('online', function () {
      state.isOnline = true;
      renderStatusBanners();
      if (state.syncQueue.length > 0) flushSyncQueue(false);
    });
    window.addEventListener('offline', function () {
      state.isOnline = false;
      renderStatusBanners();
    });

    // Resize canvas chart
    window.addEventListener('resize', function () {
      if (state.view === 'dashboard') renderDashboard();
    });

    // Mobile sidebar
    document.getElementById('btn-open-sidebar').addEventListener('click', function () {
      document.getElementById('sidebar').classList.add('open');
      document.getElementById('sidebar-backdrop').hidden = false;
    });
    document.getElementById('btn-close-sidebar').addEventListener('click', closeMobileSidebar);
    document.getElementById('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

    // Sidebar views
    document.querySelectorAll('.nav-item[data-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.view = btn.getAttribute('data-view');
        state.filterType = '';
        state.filterCategory = '';
        state.filterProject = '';
        state.filterTag = '';
        state.page = 1;
        closeMobileSidebar();
        renderAll();
      });
    });

    document.querySelectorAll('.nav-item[data-type]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var t = btn.getAttribute('data-type');
        state.view = 'all';
        state.filterType = state.filterType === t ? '' : t;
        state.page = 1;
        closeMobileSidebar();
        renderAll();
      });
    });

    document.getElementById('brand-home-link').addEventListener('click', function (e) {
      e.preventDefault();
      state.view = 'dashboard';
      resetAllFilters();
    });
    document.getElementById('btn-dashboard-view-all').addEventListener('click', function () {
      state.view = 'all';
      renderAll();
    });
    document.getElementById('welcome-add').addEventListener('click', function () { openItemModal(); });
    document.getElementById('welcome-dashboard').addEventListener('click', function () {
      state.view = 'dashboard';
      renderAll();
    });
    document.querySelectorAll('[data-shortcut]').forEach(function (button) {
      button.addEventListener('click', function () {
        var target = document.querySelector('.nav-item[data-view="' + button.getAttribute('data-shortcut') + '"]');
        if (target) target.click();
      });
    });

    // Tìm kiếm debounce
    var searchInput = document.getElementById('search-input');
    var clearSearchBtn = document.getElementById('btn-clear-search');
    searchInput.addEventListener('input', function () {
      clearSearchBtn.hidden = !searchInput.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        state.searchQuery = searchInput.value;
        if (state.view === 'dashboard' && state.searchQuery.trim()) {
          state.view = 'all';
        }
        state.page = 1;
        renderAll();
      }, CFG.SEARCH_DEBOUNCE_MS || 140);
    });
    clearSearchBtn.addEventListener('click', function () {
      searchInput.value = '';
      clearSearchBtn.hidden = true;
      state.searchQuery = '';
      state.page = 1;
      renderAll();
    });

    // Toolbar lọc & sắp xếp
    document.querySelectorAll('#task-filter-group .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('#task-filter-group .seg-btn').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        state.filterTaskState = b.getAttribute('data-task-filter');
        document.getElementById('task-filter-details').open = false;
        state.page = 1;
        renderAll();
      });
    });

    document.getElementById('filter-priority').addEventListener('change', function (e) {
      state.filterPriority = e.target.value;
      state.page = 1;
      renderAll();
    });

    document.getElementById('sort-select').addEventListener('change', function (e) {
      state.sortBy = e.target.value;
      renderAll();
    });

    document.querySelectorAll('[data-layout]').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('[data-layout]').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        state.layout = b.getAttribute('data-layout');
        renderItemsWorkspace();
      });
    });

    document.getElementById('btn-reset-filters').addEventListener('click', resetAllFilters);
    document.getElementById('btn-undo').addEventListener('click', undoLastAction);
    document.getElementById('btn-empty-trash').addEventListener('click', function () {
      openConfirmDialog('Dọn sạch toàn bộ thùng rác? Hành động này không thể hoàn tác.', async function () {
        state.items = state.items.filter(function (i) { return !i.deleted; });
        persistLocalState();
        renderAll();
        showToast('Đã dọn sạch thùng rác.', 'success');
        await enqueueOrRun('emptyTrash', {}, true);
      });
    });

    // Phân trang
    document.getElementById('btn-prev-page').addEventListener('click', function () {
      if (state.page > 1) { state.page--; renderItemsWorkspace(); window.scrollTo(0, 0); }
    });
    document.getElementById('btn-next-page').addEventListener('click', function () {
      state.page++;
      renderItemsWorkspace();
      window.scrollTo(0, 0);
    });

    // Quick add & nút thêm mới
    document.getElementById('quick-add-form').addEventListener('submit', handleQuickAddSubmit);
    document.getElementById('btn-new-item').addEventListener('click', function () { openItemModal(); });
    document.getElementById('mobile-fab-add').addEventListener('click', function () { openItemModal(); });
    document.getElementById('btn-sync-now').addEventListener('click', function () { syncFromServer(false); });
    document.getElementById('btn-theme-toggle').addEventListener('click', toggleTheme);

    // Két tài khoản
    document.getElementById('btn-vault-toggle').addEventListener('click', function () {
      if (state.masterPassword) {
        state.masterPassword = null;
        renderItemsWorkspace();
        showToast('Đã khóa két tài khoản.', 'success');
      } else {
        requestVaultUnlock(function () {
          renderItemsWorkspace();
          showToast('Đã mở khóa két tài khoản.', 'success');
        });
      }
    });

    document.getElementById('vault-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var p1 = document.getElementById('vault-master-input').value;
      var confirmWrap = document.getElementById('vault-confirm-wrap');
      if (!confirmWrap.hidden) {
        var p2 = document.getElementById('vault-master-confirm').value;
        if (p1 !== p2) {
          showToast('Master Password xác nhận không khớp.', 'error');
          return;
        }
      }
      state.masterPassword = p1;
      closeModal('vault-modal');
      var cb = state.pendingVaultAction;
      state.pendingVaultAction = null;
      if (typeof cb === 'function') cb(p1);
    });

    // Item Modal events
    document.querySelectorAll('#item-type-selector .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        setItemModalType(b.getAttribute('data-item-type'));
      });
    });

    var urlInput = document.getElementById('item-url');
    urlInput.addEventListener('input', checkDuplicateUrlInput);
    urlInput.addEventListener('blur', function () {
      var val = urlInput.value.trim();
      var titleEl = document.getElementById('item-title');
      if (val && isSafeHttpUrl(val) && !titleEl.value.trim() && document.getElementById('item-type').value === 'link') {
        fetchMetaForUrlInput(val);
      }
    });
    document.getElementById('btn-fetch-meta').addEventListener('click', function () {
      var val = urlInput.value.trim();
      if (val) fetchMetaForUrlInput(val);
    });

    document.getElementById('item-form').addEventListener('submit', handleSaveItemSubmit);

    // Markdown toolbar & tabs
    document.querySelectorAll('#md-editor-tabs .tiny-tab').forEach(function (b) {
      b.addEventListener('click', function () {
        switchMarkdownTab(b.getAttribute('data-md-tab'));
      });
    });
    document.querySelectorAll('#md-toolbar button').forEach(function (b) {
      b.addEventListener('click', function () {
        insertMarkdownSnippet(b.getAttribute('data-md-insert'));
      });
    });

    // Account password helpers
    document.getElementById('btn-gen-pass').addEventListener('click', function () {
      var passInput = document.getElementById('acc-password');
      passInput.value = generateStrongPassword(16);
      passInput.type = 'text';
      document.getElementById('btn-toggle-acc-pass').textContent = 'Ẩn';
    });
    document.getElementById('btn-toggle-acc-pass').addEventListener('click', function () {
      var passInput = document.getElementById('acc-password');
      var show = passInput.type === 'password';
      passInput.type = show ? 'text' : 'password';
      this.textContent = show ? 'Ẩn' : 'Hiện';
    });

    // File upload dropzone
    var fileInput = document.getElementById('item-file-input');
    var dropzone = document.getElementById('file-dropzone');
    document.getElementById('btn-choose-file').addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) selectUploadFile(fileInput.files[0]);
    });
    dropzone.addEventListener('dragover', function (e) { e.preventDefault(); dropzone.classList.add('dragover'); });
    dropzone.addEventListener('dragleave', function () { dropzone.classList.remove('dragover'); });
    dropzone.addEventListener('drop', function (e) {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        selectUploadFile(e.dataTransfer.files[0]);
      }
    });

    // Taxonomy & Logs & Settings
    document.getElementById('btn-manage-categories').addEventListener('click', function () { openTaxonomyModal('categories'); });
    document.getElementById('btn-manage-projects').addEventListener('click', function () { openTaxonomyModal('projects'); });
    document.getElementById('btn-open-logs').addEventListener('click', openLogsModal);
    document.getElementById('btn-open-settings').addEventListener('click', function () { openSettingsModal('connection'); });

    document.querySelectorAll('[data-tax-tab]').forEach(function (b) {
      b.addEventListener('click', function () { openTaxonomyModal(b.getAttribute('data-tax-tab')); });
    });
    document.getElementById('taxonomy-form').addEventListener('submit', handleSaveTaxonomy);
    document.getElementById('btn-tax-cancel-edit').addEventListener('click', resetTaxonomyForm);

    document.querySelectorAll('[data-settings-tab]').forEach(function (b) {
      b.addEventListener('click', function () { switchSettingsTab(b.getAttribute('data-settings-tab')); });
    });

    document.getElementById('btn-toggle-token').addEventListener('click', function () {
      var el = document.getElementById('cfg-secret-token');
      var show = el.type === 'password';
      el.type = show ? 'text' : 'password';
      this.textContent = show ? 'Ẩn' : 'Hiện';
    });

    document.getElementById('btn-test-connection').addEventListener('click', testApiConnection);
    document.getElementById('connection-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      state.apiUrl = document.getElementById('cfg-api-url').value.trim();
      state.token = document.getElementById('cfg-secret-token').value.trim();
      safeSetStorage(STORAGE_KEYS.API_URL, state.apiUrl);
      safeSetStorage(STORAGE_KEYS.TOKEN, state.token);
      closeModal('settings-modal');
      await syncFromServer(false);
    });

    document.getElementById('btn-copy-magic-link').addEventListener('click', function () {
      var apiUrl = document.getElementById('cfg-api-url').value.trim() || state.apiUrl;
      var token = document.getElementById('cfg-secret-token').value.trim() || state.token;
      if (!apiUrl) {
        showToast('Vui lòng nhập URL Web App trước.', 'error');
        return;
      }
      var payload = JSON.stringify({ apiUrl: apiUrl, token: token || '' });
      var b64 = btoa(unescape(encodeURIComponent(payload)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      var magicUrl = window.location.origin + window.location.pathname + '#connect=' + b64;
      copyText(magicUrl, 'Đã sao chép Link kết nối đa thiết bị (hãy lưu vào Bookmark đồng bộ).');
    });

    document.getElementById('btn-seed-demo').addEventListener('click', function () {
      seedDemoData();
      closeModal('settings-modal');
    });

    document.getElementById('btn-clear-local').addEventListener('click', function () {
      openConfirmDialog('Xóa toàn bộ cache cục bộ trên trình duyệt (dữ liệu trên Google Sheets vẫn giữ nguyên)?', function () {
        Object.values(STORAGE_KEYS).forEach(function (k) {
          try { localStorage.removeItem(k); } catch (e) {}
        });
        state.items = [];
        state.projects = [];
        state.logs = [];
        state.syncQueue = [];
        state.categories = DEFAULT_CATEGORIES.slice();
        renderAll();
        showToast('Đã xóa cache cục bộ.', 'success');
      });
    });

    document.getElementById('btn-backup-now').addEventListener('click', async function () {
      try {
        showToast('Đang tạo bản sao lưu trên Google Drive...');
        var res = await callApi('backupNow', {});
        state.settings.lastBackupAt = res.createdAt;
        persistLocalState();
        setText('last-backup-label', 'Sao lưu gần nhất: ' + formatDateTimeVN(res.createdAt));
        showToast('Đã sao lưu: ' + res.backupName, 'success');
      } catch (err) {
        handleApiError(err, false);
      }
    });

    document.getElementById('btn-save-triggers').addEventListener('click', async function () {
      try {
        var res = await callApi('configureTriggers', {
          dailyReminder: document.getElementById('cfg-trigger-daily').checked,
          weeklyBackup: document.getElementById('cfg-trigger-weekly').checked,
          reminderEmail: document.getElementById('cfg-reminder-email').value.trim()
        });
        state.triggers = res.triggers || state.triggers;
        showToast('Đã cập nhật cấu hình tự động hóa trên Apps Script.', 'success');
      } catch (err) {
        handleApiError(err, false);
      }
    });

    document.getElementById('btn-send-test-email').addEventListener('click', async function () {
      try {
        await callApi('sendTestDigest', {
          email: document.getElementById('cfg-reminder-email').value.trim()
        });
        showToast('Đã gửi email nhắc việc (nếu có việc quá hạn hoặc đến hạn hôm nay).', 'success');
      } catch (err) {
        handleApiError(err, false);
      }
    });

    document.getElementById('btn-export-json').addEventListener('click', exportJSON);
    document.getElementById('btn-export-csv').addEventListener('click', exportCSV);
    document.getElementById('import-file-input').addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) {
        handleImportFile(e.target.files[0]);
        e.target.value = '';
      }
    });

    document.getElementById('btn-copy-share-link').addEventListener('click', function () {
      var roToken = document.getElementById('cfg-readonly-token').value.trim();
      if (!roToken) {
        showToast('Vui lòng nhập READONLY_TOKEN trước.', 'error');
        return;
      }
      safeSetStorage(STORAGE_KEYS.READONLY_TOKEN, roToken);
      var baseUrl = window.location.origin + window.location.pathname;
      var url = baseUrl + '?share=' + encodeURIComponent(roToken) +
        (state.apiUrl ? '&api=' + encodeURIComponent(state.apiUrl) : '');
      copyText(url, 'Đã sao chép liên kết chế độ chỉ xem.');
    });

    document.getElementById('btn-copy-bookmarklet').addEventListener('click', function () {
      var href = document.getElementById('bookmarklet-link').getAttribute('href');
      copyText(href, 'Đã sao chép mã Bookmarklet.');
    });

    document.getElementById('btn-copy-codegs').addEventListener('click', async function () {
      try {
        var resp = await fetch('./Code.gs');
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        var code = await resp.text();
        copyText(code, 'Đã sao chép toàn bộ nội dung Code.gs.');
      } catch (err) {
        showToast('Không tải được Code.gs (nếu mở file:// trực tiếp hãy mở file Code.gs cùng thư mục).', 'error');
      }
    });

    // Đóng modal chung
    document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeModal(btn.getAttribute('data-close-modal'));
      });
    });
    document.querySelectorAll('.modal-overlay').forEach(function (overlay) {
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) closeModal(overlay.id);
      });
    });

    // Command Palette
    document.getElementById('btn-open-palette').addEventListener('click', openCommandPalette);
    document.getElementById('palette-input').addEventListener('input', function (e) {
      renderCommandPaletteResults(e.target.value);
    });

    // Phím tắt toàn cục: /, N, Esc, Ctrl+K / Cmd+K
    document.addEventListener('keydown', function (e) {
      var tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
      var isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openCommandPalette();
        return;
      }

      if (e.key === 'Escape') {
        var openModals = Array.from(document.querySelectorAll('.modal-overlay:not([hidden])'));
        if (openModals.length > 0) {
          closeModal(openModals[openModals.length - 1].id);
        }
        return;
      }

      if (isTyping) return;

      if (e.key === '/') {
        e.preventDefault();
        document.getElementById('search-input').focus();
      } else if (e.key.toLowerCase() === 'n' && !state.isReadOnly) {
        e.preventDefault();
        openItemModal();
      }
    });
  }

  /* ==================== CÁC MODAL PHỤ TRỢ & TIỆN ÍCH ==================== */

  async function fetchMetaForUrlInput(url) {
    if (!isSafeHttpUrl(url)) return;
    var btn = document.getElementById('btn-fetch-meta');
    btn.disabled = true;
    btn.textContent = 'Đang lấy...';
    try {
      if (state.apiUrl && navigator.onLine) {
        var meta = await callApi('fetchUrlMeta', { url: url });
        if (meta && meta.title) {
          document.getElementById('item-title').value = meta.title;
          if (!document.getElementById('item-content').value && meta.description) {
            document.getElementById('item-content').value = meta.description;
          }
          showToast('Đã tự động điền tiêu đề từ trang web.', 'success');
          return;
        }
      }
      var host = new URL(url).hostname.replace(/^www\./, '');
      if (!document.getElementById('item-title').value) {
        document.getElementById('item-title').value = host;
      }
    } catch (err) {
      showToast('Không lấy được tiêu đề tự động — bạn có thể nhập tay.', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Lấy tiêu đề';
    }
  }

  function checkDuplicateUrlInput() {
    var val = document.getElementById('item-url').value.trim();
    var editId = document.getElementById('item-id').value;
    var warnEl = document.getElementById('duplicate-url-warning');
    var dup = findDuplicateLink(val, editId);
    if (dup) {
      warnEl.hidden = false;
      warnEl.innerHTML = '';
      var span = document.createElement('span');
      span.textContent = 'Phát hiện link trùng với mục: "' + dup.title + '"';
      var openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'inline-link';
      openBtn.textContent = 'Xem mục trùng';
      openBtn.addEventListener('click', function () {
        closeModal('item-modal');
        openDetailModal(dup.id);
      });
      warnEl.appendChild(span);
      warnEl.appendChild(openBtn);
    } else {
      warnEl.hidden = true;
    }
  }

  function findDuplicateLink(url, excludeId) {
    var norm = normalizeUrlForDup(url);
    if (!norm) return null;
    return state.items.find(function (it) {
      return !it.deleted && it.id !== excludeId && it.url && normalizeUrlForDup(it.url) === norm;
    }) || null;
  }

  function normalizeUrlForDup(rawUrl) {
    if (!rawUrl || !isSafeHttpUrl(rawUrl)) return '';
    try {
      var u = new URL(rawUrl.trim());
      var params = new URLSearchParams(u.search);
      ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid'].forEach(function (k) {
        params.delete(k);
      });
      var q = params.toString();
      var path = u.pathname.replace(/\/+$/, '');
      return u.protocol + '//' + u.hostname.toLowerCase() + path + (q ? '?' + q : '');
    } catch (e) {
      return '';
    }
  }

  function selectUploadFile(file) {
    var maxBytes = (CFG.MAX_UPLOAD_MB || 20) * 1024 * 1024;
    if (file.size > maxBytes) {
      showToast('Tệp vượt quá giới hạn ' + (CFG.MAX_UPLOAD_MB || 20) + 'MB của Google Apps Script.', 'error');
      return;
    }
    state.pendingUploadFile = file;
    var info = document.getElementById('selected-file-info');
    info.hidden = false;
    info.textContent = 'Đã chọn: ' + file.name + ' (' + formatBytes(file.size) + ')';
    var titleEl = document.getElementById('item-title');
    if (!titleEl.value.trim()) {
      titleEl.value = file.name;
    }
  }

  function readFileAsBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var result = String(reader.result || '');
        var commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = function () { reject(new Error('Không thể đọc tệp từ thiết bị.')); };
      reader.readAsDataURL(file);
    });
  }

  function switchMarkdownTab(tab) {
    document.querySelectorAll('#md-editor-tabs .tiny-tab').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-md-tab') === tab);
    });
    var textarea = document.getElementById('item-content');
    var toolbar = document.getElementById('md-toolbar');
    var preview = document.getElementById('md-preview-box');
    if (tab === 'preview') {
      textarea.hidden = true;
      toolbar.hidden = true;
      preview.hidden = false;
      renderSafeMarkdown(preview, textarea.value);
    } else {
      textarea.hidden = false;
      toolbar.hidden = false;
      preview.hidden = true;
    }
  }

  function insertMarkdownSnippet(snippet) {
    var ta = document.getElementById('item-content');
    var start = ta.selectionStart || 0;
    var end = ta.selectionEnd || 0;
    var val = ta.value;
    ta.value = val.slice(0, start) + snippet + val.slice(end);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = start + snippet.length;
  }

  function openTaxonomyModal(tab) {
    state.taxonomyTab = tab || 'categories';
    document.querySelectorAll('[data-tax-tab]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tax-tab') === state.taxonomyTab);
    });
    document.getElementById('tax-desc-wrap').hidden = state.taxonomyTab !== 'projects';
    resetTaxonomyForm();
    renderTaxonomyList();
    openModal('taxonomy-modal');
  }

  function resetTaxonomyForm() {
    document.getElementById('tax-edit-id').value = '';
    document.getElementById('tax-name').value = '';
    document.getElementById('tax-desc').value = '';
    document.getElementById('tax-color').value = '#2563EB';
    document.getElementById('btn-tax-save').textContent = 'Thêm mới';
    document.getElementById('btn-tax-cancel-edit').hidden = true;
  }

  function renderTaxonomyList() {
    var list = document.getElementById('taxonomy-list');
    list.innerHTML = '';
    var rows = state.taxonomyTab === 'categories' ? state.categories : state.projects;
    if (rows.length === 0) {
      var p = document.createElement('p');
      p.style.cssText = 'color:var(--text-muted);font-size:13px;';
      p.textContent = 'Chưa có mục nào.';
      list.appendChild(p);
      return;
    }
    rows.forEach(function (row) {
      var el = document.createElement('div');
      el.className = 'taxonomy-row';
      var left = document.createElement('div');
      left.className = 'taxonomy-row-left';
      var sw = document.createElement('span');
      sw.className = 'color-swatch';
      sw.style.backgroundColor = row.color || '#2563EB';
      var name = document.createElement('span');
      name.textContent = row.name + (row.description ? ' — ' + row.description : '');
      left.appendChild(sw);
      left.appendChild(name);

      var actions = document.createElement('div');
      actions.className = 'item-action-group';
      actions.appendChild(makeMiniBtn('Sửa', '', function () {
        document.getElementById('tax-edit-id').value = row.id;
        document.getElementById('tax-name').value = row.name;
        document.getElementById('tax-color').value = row.color || '#2563EB';
        document.getElementById('tax-desc').value = row.description || '';
        document.getElementById('btn-tax-save').textContent = 'Cập nhật';
        document.getElementById('btn-tax-cancel-edit').hidden = false;
      }));
      actions.appendChild(makeMiniBtn('Xóa', 'danger', function () {
        deleteTaxonomyRow(row.id);
      }));

      el.appendChild(left);
      el.appendChild(actions);
      list.appendChild(el);
    });
  }

  async function handleSaveTaxonomy(e) {
    e.preventDefault();
    var editId = document.getElementById('tax-edit-id').value;
    var name = document.getElementById('tax-name').value.trim();
    var color = document.getElementById('tax-color').value;
    var desc = document.getElementById('tax-desc').value.trim();
    if (!name) return;

    if (state.taxonomyTab === 'categories') {
      var cat = { id: editId || genId('cat'), name: name, color: color, icon: 'folder' };
      state.categories = mergeById(state.categories, [cat]);
      persistLocalState();
      resetTaxonomyForm();
      renderTaxonomyList();
      renderAll();
      await enqueueOrRun('upsertCategory', cat, true);
    } else {
      var proj = { id: editId || genId('prj'), name: name, description: desc, color: color };
      state.projects = mergeById(state.projects, [proj]);
      persistLocalState();
      resetTaxonomyForm();
      renderTaxonomyList();
      renderAll();
      await enqueueOrRun('upsertProject', proj, true);
    }
    showToast('Đã lưu thay đổi.', 'success');
  }

  async function deleteTaxonomyRow(id) {
    if (state.taxonomyTab === 'categories') {
      state.categories = state.categories.filter(function (c) { return c.id !== id; });
      persistLocalState();
      renderTaxonomyList();
      renderAll();
      await enqueueOrRun('deleteCategory', { id: id }, true);
    } else {
      state.projects = state.projects.filter(function (p) { return p.id !== id; });
      persistLocalState();
      renderTaxonomyList();
      renderAll();
      await enqueueOrRun('deleteProject', { id: id }, true);
    }
  }

  function openSettingsModal(defaultTab) {
    document.getElementById('cfg-api-url').value = state.apiUrl || '';
    document.getElementById('cfg-secret-token').value = state.token || '';
    document.getElementById('cfg-readonly-token').value = state.readonlyToken || '';
    document.getElementById('cfg-reminder-email').value = state.settings.reminderEmail || '';
    document.getElementById('cfg-trigger-daily').checked = Boolean(state.triggers.dailyReminder);
    document.getElementById('cfg-trigger-weekly').checked = Boolean(state.triggers.weeklyBackup);
    document.getElementById('connection-test-result').hidden = true;

    if (state.settings.lastBackupAt) {
      setText('last-backup-label', 'Sao lưu gần nhất: ' + formatDateTimeVN(state.settings.lastBackupAt));
    } else {
      setText('last-backup-label', '');
    }

    // Cập nhật Bookmarklet theo địa chỉ triển khai hiện tại
    var appBase = window.location.origin + window.location.pathname;
    var bmCode = "javascript:(function(){var u=encodeURIComponent(location.href),t=encodeURIComponent(document.title);window.open('" +
      appBase.replace(/'/g, "\\'") + "?quickUrl='+u+'&quickTitle='+t,'_blank');})();";
    document.getElementById('bookmarklet-link').setAttribute('href', bmCode);

    switchSettingsTab(defaultTab || 'connection');
    openModal('settings-modal');
  }

  function switchSettingsTab(tab) {
    document.querySelectorAll('[data-settings-tab]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-settings-tab') === tab);
    });
    document.querySelectorAll('[data-settings-pane]').forEach(function (p) {
      p.hidden = p.getAttribute('data-settings-pane') !== tab;
    });
  }

  async function testApiConnection() {
    var tempUrl = document.getElementById('cfg-api-url').value.trim();
    var tempToken = document.getElementById('cfg-secret-token').value.trim();
    var resBox = document.getElementById('connection-test-result');
    resBox.hidden = false;
    resBox.className = 'connection-result';
    resBox.textContent = 'Đang kiểm tra kết nối tới Google Apps Script...';

    var prevUrl = state.apiUrl;
    var prevToken = state.token;
    state.apiUrl = tempUrl;
    state.token = tempToken;
    try {
      var res = await callApi('ping', {});
      state.triggers = res.triggers || state.triggers;
      resBox.className = 'connection-result ok';
      resBox.textContent = 'Kết nối thành công! Bảng tính: "' + (res.spreadsheetName || 'Google Sheet') + '" · Quyền: ' + (res.mode || 'admin');
    } catch (err) {
      state.apiUrl = prevUrl;
      state.token = prevToken;
      resBox.className = 'connection-result err';
      resBox.textContent = (err && err.message) || 'Kết nối thất bại.';
    }
  }

  function openLogsModal() {
    var list = document.getElementById('logs-list');
    list.innerHTML = '';
    if (state.logs.length === 0) {
      var p = document.createElement('p');
      p.style.cssText = 'color:var(--text-muted);font-size:13px;';
      p.textContent = 'Chưa có nhật ký thay đổi (nhật ký được ghi khi đồng bộ với Google Sheets).';
      list.appendChild(p);
    } else {
      state.logs.slice(0, 80).forEach(function (lg) {
        var row = document.createElement('div');
        row.className = 'log-row';
        var act = document.createElement('span');
        act.textContent = lg.action || '';
        var tm = document.createElement('span');
        tm.className = 'mono';
        tm.style.color = 'var(--text-muted)';
        tm.textContent = formatDateTimeVN(lg.time);
        row.appendChild(act);
        row.appendChild(tm);
        list.appendChild(row);
      });
    }
    openModal('logs-modal');
  }

  /* ==================== COMMAND PALETTE (CTRL+K) ==================== */

  function openCommandPalette() {
    var input = document.getElementById('palette-input');
    input.value = '';
    renderCommandPaletteResults('');
    openModal('palette-modal');
    setTimeout(function () { input.focus(); }, 30);
  }

  function renderCommandPaletteResults(query) {
    var container = document.getElementById('palette-results');
    container.innerHTML = '';
    var q = removeVietnameseTones(query.trim());

    var commands = [
      { title: 'Chuyển tới Tổng quan (Dashboard)', hint: 'Chế độ xem', run: function () { state.view = 'dashboard'; renderAll(); } },
      { title: 'Xem Tất cả mục', hint: 'Chế độ xem', run: function () { state.view = 'all'; resetAllFilters(); } },
      { title: 'Đổi giao diện Sáng / Tối', hint: 'Giao diện', run: toggleTheme }
    ];
    if (!state.isReadOnly) {
      commands.unshift(
        { title: 'Thêm mục mới (Link, Ghi chú, Tệp, Công việc...)', hint: 'Phím N', run: function () { openItemModal(); } },
        { title: 'Đồng bộ ngay với Google Sheets', hint: 'Dữ liệu', run: function () { syncFromServer(false); } },
        { title: 'Mở Cài đặt & Sao lưu', hint: 'Hệ thống', run: function () { openSettingsModal('connection'); } }
      );
    }

    state.categories.forEach(function (c) {
      commands.push({
        title: 'Lọc danh mục: ' + c.name,
        hint: 'Danh mục',
        run: function () { state.view = 'all'; state.filterCategory = c.id; renderAll(); }
      });
    });

    state.items.forEach(function (it) {
      if (it.deleted || (state.isReadOnly && it.type === 'account')) return;
      commands.push({
        title: it.title || '(Chưa đặt tên)',
        hint: TYPE_LABELS[it.type] || it.type,
        run: function () { openDetailModal(it.id); }
      });
    });

    var matched = commands.filter(function (c) {
      return !q || removeVietnameseTones(c.title + ' ' + c.hint).indexOf(q) !== -1;
    }).slice(0, 12);

    if (matched.length === 0) {
      var empty = document.createElement('div');
      empty.style.cssText = 'padding:16px;text-align:center;color:var(--text-muted);font-size:13px;';
      empty.textContent = 'Không có lệnh hoặc mục nào khớp.';
      container.appendChild(empty);
      return;
    }

    matched.forEach(function (cmd) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'palette-item';
      var t = document.createElement('span');
      t.textContent = cmd.title;
      var h = document.createElement('span');
      h.style.cssText = 'font-size:12px;color:var(--text-muted);';
      h.textContent = cmd.hint;
      btn.appendChild(t);
      btn.appendChild(h);
      btn.addEventListener('click', function () {
        closeModal('palette-modal');
        cmd.run();
      });
      container.appendChild(btn);
    });
  }

  /* ==================== DỮ LIỆU MẪU DÙNG THỬ & CÁC HÀM PHỤ TRỢ ==================== */

  function seedDemoData() {
    var now = new Date().toISOString();
    var today = getLocalDateStr(new Date());
    var yesterday = getLocalDateStr(new Date(Date.now() - 86400000));
    var samples = [
      {
        id: genId('itm'),
        type: 'link',
        title: 'MDN Web Docs — Tài liệu Web Crypto API',
        url: 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API',
        content: 'Tài liệu tham khảo chuẩn AES-GCM và PBKDF2 ngay trên trình duyệt.',
        category: 'cat-study',
        tags: 'bao-mat, web-api, tai-lieu',
        project: '',
        priority: 'high',
        status: 'active',
        pinned: true,
        favorite: true,
        clickCount: 14,
        driveFileId: '',
        createdAt: now,
        updatedAt: now,
        deleted: false
      },
      {
        id: genId('itm'),
        type: 'note',
        title: 'Checklist triển khai Google Apps Script',
        url: '',
        content: '## Các bước kiểm tra\n- [x] Tạo 5 sheet chuẩn trong Google Sheets\n- [x] Đặt `SECRET_TOKEN` trong Script Properties\n- [ ] Triển khai Web App ở chế độ **Anyone**',
        category: 'cat-work',
        tags: 'apps-script, huong-dan',
        project: '',
        priority: 'medium',
        status: 'active',
        pinned: false,
        favorite: true,
        clickCount: 6,
        driveFileId: '',
        createdAt: now,
        updatedAt: now,
        deleted: false
      },
      {
        id: genId('itm'),
        type: 'task',
        title: 'Sao lưu dữ liệu định kỳ tháng này',
        url: '',
        content: JSON.stringify({ dueDate: today, notes: '- [ ] Kiểm tra thư mục Backup trên Google Drive' }),
        category: 'cat-work',
        tags: 'nhac-viec, backup',
        project: '',
        priority: 'urgent',
        status: 'doing',
        pinned: false,
        favorite: false,
        clickCount: 2,
        driveFileId: '',
        createdAt: now,
        updatedAt: now,
        deleted: false
      },
      {
        id: genId('itm'),
        type: 'task',
        title: 'Rà soát lại các đường dẫn tài liệu cũ',
        url: '',
        content: JSON.stringify({ dueDate: yesterday, notes: 'Kiểm tra các link hết hạn.' }),
        category: 'cat-personal',
        tags: 'don-dep',
        project: '',
        priority: 'medium',
        status: 'todo',
        pinned: false,
        favorite: false,
        clickCount: 1,
        driveFileId: '',
        createdAt: now,
        updatedAt: now,
        deleted: false
      }
    ];
    state.items = mergeById(state.items, samples);
    persistLocalState();
    renderAll();
    showToast('Đã tạo 4 mục mẫu dùng thử.', 'success');
  }

  function populateCategoryProjectSelects() {
    var catSel = document.getElementById('item-category');
    catSel.innerHTML = '<option value="">-- Không chọn --</option>';
    state.categories.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      catSel.appendChild(opt);
    });

    var projSel = document.getElementById('item-project');
    projSel.innerHTML = '<option value="">-- Không chọn --</option>';
    state.projects.forEach(function (p) {
      var opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      projSel.appendChild(opt);
    });
  }

  function populateTagsDatalist() {
    var dl = document.getElementById('tags-datalist');
    dl.innerHTML = '';
    var seen = {};
    state.items.forEach(function (it) {
      parseTags(it.tags).forEach(function (t) {
        if (!seen[t]) {
          seen[t] = true;
          var opt = document.createElement('option');
          opt.value = t;
          dl.appendChild(opt);
        }
      });
    });
  }

  function resetAllFilters() {
    state.filterType = '';
    state.filterCategory = '';
    state.filterProject = '';
    state.filterTag = '';
    state.filterPriority = '';
    state.filterTaskState = 'all';
    state.searchQuery = '';
    state.page = 1;
    document.getElementById('search-input').value = '';
    document.getElementById('btn-clear-search').hidden = true;
    document.getElementById('filter-priority').value = '';
    document.querySelectorAll('#task-filter-group .seg-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-task-filter') === 'all');
    });
    renderAll();
  }

  function toggleTheme() {
    var isDark = document.documentElement.classList.toggle('dark');
    safeSetStorage(STORAGE_KEYS.THEME, isDark ? 'dark' : 'light');
    updateThemeIcons();
    if (state.view === 'dashboard') renderDashboard();
  }

  function updateThemeIcons() {
    var isDark = document.documentElement.classList.contains('dark');
    document.getElementById('icon-sun').hidden = !isDark;
    document.getElementById('icon-moon').hidden = isDark;
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }
  }

  function setupPWAInstall() {
    var btn = document.getElementById('btn-pwa-install');
    var isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (isStandalone) {
      btn.hidden = true;
      return;
    }

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      btn.hidden = false;
    });

    window.addEventListener('appinstalled', function () {
      state.deferredInstallPrompt = null;
      btn.hidden = true;
    });

    btn.addEventListener('click', async function () {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      var choice = await state.deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        btn.hidden = true;
      }
      state.deferredInstallPrompt = null;
    });
  }

  function openConfirmDialog(message, onOk) {
    document.getElementById('confirm-message').textContent = message;
    var okBtn = document.getElementById('btn-confirm-ok');
    var cancelBtn = document.getElementById('btn-confirm-cancel');
    var newOk = okBtn.cloneNode(true);
    okBtn.parentNode.replaceChild(newOk, okBtn);
    newOk.addEventListener('click', function () {
      closeModal('confirm-modal');
      onOk();
    });
    cancelBtn.onclick = function () { closeModal('confirm-modal'); };
    openModal('confirm-modal');
  }

  function openModal(id) {
    document.getElementById(id).hidden = false;
  }

  function closeModal(id) {
    document.getElementById(id).hidden = true;
  }

  function closeMobileSidebar() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebar-backdrop').hidden = true;
  }

  function showToast(message, type, action) {
    var container = document.getElementById('toast-container');
    var toast = document.createElement('div');
    toast.className = 'toast' + (type ? ' ' + type : '');
    var msg = document.createElement('span');
    msg.textContent = message;
    toast.appendChild(msg);

    if (action && action.label) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = action.label;
      btn.addEventListener('click', function () {
        toast.remove();
        action.onClick();
      });
      toast.appendChild(btn);
    }

    container.appendChild(toast);
    setTimeout(function () {
      if (toast.parentNode) toast.remove();
    }, 4500);
  }

  function copyText(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(function () { showToast(successMsg || 'Đã sao chép.', 'success'); })
        .catch(function () { showToast('Không thể truy cập clipboard.', 'error'); });
    } else {
      showToast('Trình duyệt không hỗ trợ sao chép tự động.', 'error');
    }
  }

  function downloadBlob(blob, fileName) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* ==================== CÁC HÀM TIỆN ÍCH DỮ LIỆU ==================== */

  function getTaskMeta(item) {
    if (!item || !item.content) return { dueDate: '', notes: '' };
    try {
      var parsed = JSON.parse(item.content);
      if (parsed && typeof parsed === 'object') {
        return { dueDate: parsed.dueDate || '', notes: parsed.notes || '' };
      }
    } catch (e) {}
    return { dueDate: '', notes: String(item.content || '') };
  }

  function evaluateTaskDeadline(item) {
    if (item.status === 'done') return { label: 'Đã xong', cls: 'state-text-done' };
    var due = getTaskMeta(item).dueDate;
    if (!due) return { label: STATUS_LABELS[item.status] || 'Cần làm', cls: '' };

    var todayStr = getLocalDateStr(new Date());
    if (due < todayStr) {
      var diffDays = Math.round((new Date(todayStr) - new Date(due)) / 86400000);
      return { label: 'Quá hạn ' + diffDays + ' ngày', cls: 'state-text-overdue' };
    }
    if (due === todayStr) return { label: 'Hạn hôm nay', cls: 'state-text-today' };
    return { label: 'Hạn ' + formatDateVN(due), cls: '' };
  }

  function getSnippetText(item) {
    if (item.type === 'account') return 'Đã mã hóa';
    if (item.type === 'task') return getTaskMeta(item).notes;
    return (item.content || '').replace(/[#*`>\[\]]/g, '').trim();
  }

  function getCategoryName(id) {
    var c = state.categories.find(function (x) { return x.id === id; });
    return c ? c.name : '';
  }

  function getProjectName(id) {
    var p = state.projects.find(function (x) { return x.id === id; });
    return p ? p.name : '';
  }

  function parseTags(str) {
    return String(str || '')
      .split(',')
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }

  function isSafeHttpUrl(url) {
    return /^https?:\/\/.+/i.test(String(url || '').trim());
  }

  function getLocalDateStr(d) {
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function formatDateVN(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return String(d.getDate()).padStart(2, '0') + '/' +
      String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
  }

  function formatDateTimeVN(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return formatDateVN(iso) + ' ' +
      String(d.getHours()).padStart(2, '0') + ':' +
      String(d.getMinutes()).padStart(2, '0');
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }

  function genId(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

  function mergeById(baseArr, incomingArr) {
    var map = {};
    baseArr.forEach(function (x) { if (x && x.id) map[x.id] = x; });
    incomingArr.forEach(function (x) { if (x && x.id) map[x.id] = x; });
    return Object.values(map);
  }

  function setText(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = String(val);
  }

  function safeGetStorage(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function safeSetStorage(key, val) {
    try { localStorage.setItem(key, val); } catch (e) {}
  }

  function safeParseJSON(raw, fallback) {
    if (!raw) return fallback;
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }

  function bytesToBase64(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
})();
