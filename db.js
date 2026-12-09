/* ==========================================================================
   Pingmote — db.js
   Async IndexedDB wrapper (pingmote_db_v1) with a seamless localStorage
   fallback (pingmote_ls_ prefix), local-timezone-safe date helpers,
   first-run seed data and JSON / Markdown import-export handlers.
   No network. No analytics. No accounts.
   ========================================================================== */
'use strict';

var DB = (function () {

  /* ------------------------------------------------------------------
     Constants
     ------------------------------------------------------------------ */
  var DB_NAME = 'pingmote_db_v1';
  var DB_VERSION = 1;
  var STORES = ['pings', 'journal', 'notes', 'settings'];
  var LS_PREFIX = 'pingmote_ls_';
  var SETTINGS_ID = 'app';

  var _db = null;
  var _mode = 'indexeddb';   // 'indexeddb' | 'localstorage'
  var _readyPromise = null;

  /* ------------------------------------------------------------------
     Low-level IndexedDB plumbing
     ------------------------------------------------------------------ */
  function openIDB() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined' || indexedDB === null) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      var req;
      try {
        req = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      req.onupgradeneeded = function (ev) {
        var db = ev.target.result;
        STORES.forEach(function (name) {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath: 'id' });
          }
        });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB open failed')); };
      req.onblocked = function () { reject(new Error('IndexedDB blocked')); };
    });
  }

  function tx(store, mode) {
    return _db.transaction(store, mode).objectStore(store);
  }

  function wrap(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error('IndexedDB request failed')); };
    });
  }

  function idbAll(store) {
    return wrap(tx(store, 'readonly').getAll()).then(function (rows) {
      return rows || [];
    });
  }

  function idbPut(store, obj) {
    return wrap(tx(store, 'readwrite').put(obj));
  }

  function idbDelete(store, id) {
    return wrap(tx(store, 'readwrite').delete(id));
  }

  /* Atomic clear + bulk put inside a single readwrite transaction */
  function idbReplaceAll(store, rows) {
    return new Promise(function (resolve, reject) {
      var transaction;
      try {
        transaction = _db.transaction(store, 'readwrite');
      } catch (err) {
        reject(err);
        return;
      }
      var objectStore = transaction.objectStore(store);
      objectStore.clear();
      (rows || []).forEach(function (row) {
        if (row && row.id) objectStore.put(row);
      });
      transaction.oncomplete = function () { resolve(); };
      transaction.onerror = function () { reject(transaction.error || new Error('Transaction failed')); };
      transaction.onabort = function () { reject(transaction.error || new Error('Transaction aborted')); };
    });
  }

  /* ------------------------------------------------------------------
     localStorage fallback
     ------------------------------------------------------------------ */
  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function lsRead(store) {
    try {
      var raw = window.localStorage.getItem(LS_PREFIX + store);
      if (raw === null || raw === undefined) return store === 'settings' ? null : [];
      var parsed = JSON.parse(raw);
      if (store === 'settings') return isPlainObject(parsed) ? parsed : null;
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return store === 'settings' ? null : [];
    }
  }

  function lsWrite(store, value) {
    try {
      window.localStorage.setItem(LS_PREFIX + store, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function lsAll(store) {
    if (store === 'settings') {
      var s = lsRead('settings');
      return s ? [s] : [];
    }
    var v = lsRead(store);
    return Array.isArray(v) ? v : [];
  }

  /* ------------------------------------------------------------------
     Readiness
     ------------------------------------------------------------------ */
  function ready() {
    if (_readyPromise) return _readyPromise;
    _readyPromise = openIDB().then(function (db) {
      _db = db;
      _mode = 'indexeddb';
      return _mode;
    }).catch(function () {
      _mode = 'localstorage';
      return _mode;
    });
    return _readyPromise;
  }

  /* ------------------------------------------------------------------
     Public CRUD
     ------------------------------------------------------------------ */
  function getAll(store) {
    return ready().then(function () {
      if (_mode === 'indexeddb') return idbAll(store);
      return lsAll(store);
    }).catch(function () {
      return lsAll(store);
    });
  }

  function save(store, obj) {
    return ready().then(function () {
      if (store === 'settings') {
        var payload = Object.assign({}, obj);
        payload.id = SETTINGS_ID;
        lsWrite('settings', payload);
        if (_mode === 'indexeddb') return idbPut('settings', payload).then(function () { return payload; });
        return payload;
      }
      if (_mode === 'indexeddb') return idbPut(store, obj).then(function () { return obj; });
      var list = lsAll(store).filter(function (row) { return row.id !== obj.id; });
      list.push(obj);
      lsWrite(store, list);
      return obj;
    }).catch(function () {
      if (store === 'settings') {
        var p = Object.assign({}, obj, { id: SETTINGS_ID });
        lsWrite('settings', p);
        return p;
      }
      var list = lsAll(store).filter(function (row) { return row.id !== obj.id; });
      list.push(obj);
      lsWrite(store, list);
      return obj;
    });
  }

  function remove(store, id) {
    return ready().then(function () {
      if (_mode === 'indexeddb') return idbDelete(store, id);
      var list = lsAll(store).filter(function (row) { return row.id !== id; });
      lsWrite(store, list);
    }).catch(function () {
      var list = lsAll(store).filter(function (row) { return row.id !== id; });
      lsWrite(store, list);
    });
  }

  function replaceAll(store, rows) {
    return ready().then(function () {
      if (_mode === 'indexeddb') return idbReplaceAll(store, rows);
      lsWrite(store, rows || []);
    }).catch(function () {
      lsWrite(store, rows || []);
    });
  }

  /* ------------------------------------------------------------------
     Aggregate load
     ------------------------------------------------------------------ */
  function load() {
    return Promise.all([getAll('pings'), getAll('journal'), getAll('notes'), getAll('settings')])
      .then(function (res) {
        var settings = {};
        if (res[3] && res[3].length && isPlainObject(res[3][0])) {
          settings = Object.assign({}, res[3][0]);
        } else {
          var cached = lsRead('settings');
          if (isPlainObject(cached)) settings = Object.assign({}, cached);
        }
        delete settings.id;
        return {
          pings: (res[0] || []).filter(isPlainObject),
          journal: (res[1] || []).filter(isPlainObject),
          notes: (res[2] || []).filter(isPlainObject),
          settings: settings,
          mode: _mode
        };
      });
  }

  function saveSettings(settings) {
    var payload = Object.assign({}, settings);
    payload.id = SETTINGS_ID;
    lsWrite('settings', payload);
    return ready().then(function () {
      if (_mode === 'indexeddb') {
        return idbPut('settings', payload);
      }
    }).catch(function () {
      /* Mirror already saved to localStorage */
    });
  }

  /* ------------------------------------------------------------------
     Local-timezone-safe date helpers
     ------------------------------------------------------------------ */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function dateKey(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function keyToDate(key) {
    var now = new Date();
    if (!key) return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var parts = String(key).split('-');
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    var d = parseInt(parts[2], 10);
    if (!y || !m || !d) return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return new Date(y, m - 1, d);
  }

  function todayKey() { return dateKey(new Date()); }

  function addDays(date, n) {
    var x = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    x.setDate(x.getDate() + n);
    return x;
  }

  function addMonthsClamped(date, n) {
    var target = new Date(date.getFullYear(), date.getMonth() + n, 1);
    var lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(date.getDate(), lastDay));
    return target;
  }

  function isSameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  /* ------------------------------------------------------------------
     Seed data (first run only)
     ------------------------------------------------------------------ */
  function uid(prefix) {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function seedData() {
    var now = new Date();
    var today = todayKey();

    var note = {
      id: uid('note'),
      title: 'Welcome to Pingmote',
      body: 'Your calm, offline-first workspace is ready:\n\n- [x] Schedule time-sensitive reminders\n- [x] Capture quick notes offline\n- [ ] Write a line in today\'s journal',
      tags: ['personal', 'ideas'],
      color: 'emerald',
      pinned: true,
      archived: false,
      trashed: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    var due = new Date(now.getTime() + 45 * 60 * 1000);
    if (due.getDate() !== now.getDate()) {
      due = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0);
    }
    var ping = {
      id: uid('ping'),
      title: 'Try completing or snoozing this sample reminder',
      notes: 'Tap the checkbox to complete, or Snooze to push it back.',
      dueDate: dateKey(due),
      dueTime: pad2(due.getHours()) + ':' + pad2(due.getMinutes()),
      priority: 'medium',
      recurrence: 'none',
      completed: false,
      completedAt: null,
      notified: false,
      missed: false,
      history: [],
      tags: ['personal'],
      createdAt: new Date().toISOString()
    };

    var journal = {
      id: uid('jr'),
      date: today,
      content: 'A quiet space to clear your head. Everything autosaves locally on this device.',
      mood: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    return { notes: [note], pings: [ping], journal: [journal] };
  }

  function needsSeed() {
    return ready().then(function () {
      return Promise.all([getAll('pings'), getAll('journal'), getAll('notes'), getAll('settings')]).then(function (r) {
        var lsSettings = lsRead('settings');
        var idbSettings = (r[3] && r[3].length && isPlainObject(r[3][0])) ? r[3][0] : null;
        if ((lsSettings && lsSettings.seeded) || (idbSettings && idbSettings.seeded)) return false;
        if (!r[0].length && !r[1].length && !r[2].length) return true;
        return false;
      });
    });
  }

  function applySeed() {
    var seed = seedData();
    return replaceAll('pings', seed.pings)
      .then(function () { return replaceAll('journal', seed.journal); })
      .then(function () { return replaceAll('notes', seed.notes); })
      .then(function () {
        var s = lsRead('settings') || {};
        s.seeded = true;
        return saveSettings(s);
      })
      .then(function () { return seed; });
  }

  /* ------------------------------------------------------------------
     Export / import
     ------------------------------------------------------------------ */
  function exportBackup() {
    return load().then(function (data) {
      return {
        app: 'Pingmote',
        version: 2,
        exportedAt: new Date().toISOString(),
        data: {
          pings: data.pings,
          journal: data.journal,
          notes: data.notes,
          settings: data.settings
        }
      };
    });
  }

  function validateBackup(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: 'That file is not a Pingmote backup (not a JSON object).' };
    }
    if (payload.app && payload.app !== 'Pingmote' && payload.app !== 'PagePing') {
      return { ok: false, error: 'That backup belongs to "' + payload.app + '", not Pingmote.' };
    }
    var data = payload.data && typeof payload.data === 'object' ? payload.data : payload;
    var keys = ['pings', 'journal', 'notes'];
    for (var i = 0; i < keys.length; i++) {
      if (data[keys[i]] !== undefined && !Array.isArray(data[keys[i]])) {
        return { ok: false, error: 'Section "' + keys[i] + '" must be an array.' };
      }
    }
    if (data.settings !== undefined && (typeof data.settings !== 'object' || Array.isArray(data.settings) || data.settings === null)) {
      return { ok: false, error: 'Section "settings" must be an object.' };
    }
    var pings = data.pings || [];
    var journal = data.journal || [];
    var notes = data.notes || [];
    for (var p = 0; p < pings.length; p++) {
      if (!pings[p] || typeof pings[p] !== 'object' || !pings[p].id) {
        return { ok: false, error: 'Reminder #' + (p + 1) + ' is missing an id.' };
      }
    }
    for (var j = 0; j < journal.length; j++) {
      if (!journal[j] || typeof journal[j] !== 'object' || !journal[j].id || !journal[j].date) {
        return { ok: false, error: 'Journal entry #' + (j + 1) + ' is missing an id or date.' };
      }
    }
    for (var n = 0; n < notes.length; n++) {
      if (!notes[n] || typeof notes[n] !== 'object' || !notes[n].id) {
        return { ok: false, error: 'Note #' + (n + 1) + ' is missing an id.' };
      }
    }
    return {
      ok: true,
      data: { pings: pings, journal: journal, notes: notes, settings: data.settings || {} }
    };
  }

  function mergeById(current, incoming) {
    var map = {};
    current.forEach(function (row) { map[row.id] = row; });
    incoming.forEach(function (row) { map[row.id] = row; });
    return Object.keys(map).map(function (k) { return map[k]; });
  }

  function importBackup(data, mode) {
    mode = mode === 'merge' ? 'merge' : 'replace';
    return load().then(function (cur) {
      var next = {
        pings: mode === 'merge' ? mergeById(cur.pings, data.pings) : data.pings,
        journal: mode === 'merge' ? mergeById(cur.journal, data.journal) : data.journal,
        notes: mode === 'merge' ? mergeById(cur.notes, data.notes) : data.notes,
        settings: mode === 'merge' ? Object.assign({}, cur.settings, data.settings) : data.settings
      };
      return replaceAll('pings', next.pings)
        .then(function () { return replaceAll('journal', next.journal); })
        .then(function () { return replaceAll('notes', next.notes); })
        .then(function () {
          var s = Object.assign({}, next.settings);
          s.seeded = true;
          return saveSettings(s);
        })
        .then(function () { return next; });
    });
  }

  /* ------------------------------------------------------------------
     Markdown journal book
     ------------------------------------------------------------------ */
  function exportJournalMarkdown(authorName) {
    return getAll('journal').then(function (entries) {
      var list = entries.slice().sort(function (a, b) {
        if (a.date === b.date) return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
        return String(a.date).localeCompare(String(b.date));
      });
      var stamp = new Date();
      var lines = [];
      lines.push('# ' + (authorName ? authorName + ' — Journal Book' : 'Pingmote — Journal Book'));
      lines.push('');
      lines.push('_' + list.length + ' entr' + (list.length === 1 ? 'y' : 'ies') + ' · exported ' +
        stamp.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) +
        ' ' + stamp.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) + '_');
      lines.push('');
      lines.push('---');
      lines.push('');
      if (!list.length) {
        lines.push('_No journal entries yet._');
      }
      list.forEach(function (entry) {
        var d = keyToDate(entry.date);
        lines.push('## ' + d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }));
        lines.push('');
        lines.push(entry.content && entry.content.trim() ? entry.content.trim() : '_Empty entry._');
        lines.push('');
        lines.push('---');
        lines.push('');
      });
      lines.push('');
      lines.push('Pingmote • Offline-First Productivity Suite');
      return lines.join('\n');
    });
  }

  /* ------------------------------------------------------------------
     Storage estimate + reset
     ------------------------------------------------------------------ */
  function estimate() {
    var lsBytes = 0;
    try {
      for (var i = 0; i < window.localStorage.length; i++) {
        var k = window.localStorage.key(i);
        if (k && k.indexOf(LS_PREFIX) === 0) {
          lsBytes += (k.length + (window.localStorage.getItem(k) || '').length) * 2;
        }
      }
    } catch (e) { lsBytes = 0; }

    if (navigator.storage && navigator.storage.estimate) {
      return navigator.storage.estimate().then(function (est) {
        return {
          quota: est.quota || 0,
          usage: Math.max(est.usage || 0, lsBytes),
          localBytes: lsBytes
        };
      }).catch(function () {
        return { quota: 0, usage: lsBytes, localBytes: lsBytes };
      });
    }
    return Promise.resolve({ quota: 0, usage: lsBytes, localBytes: lsBytes });
  }

  function reset(keepSettings) {
    var preserved = keepSettings ? lsRead('settings') : null;
    return ready().then(function () {
      if (_mode === 'indexeddb') {
        return Promise.all(STORES.map(function (s) { return idbReplaceAll(s, []); }));
      }
      STORES.forEach(function (s) {
        try { window.localStorage.removeItem(LS_PREFIX + s); } catch (e) {}
      });
    }).then(function () {
      var s = preserved ? Object.assign({}, preserved) : {};
      s.seeded = false;
      return saveSettings(s);
    });
  }

  /* ------------------------------------------------------------------
     Public surface
     ------------------------------------------------------------------ */
  return {
    ready: ready,
    getMode: function () { return _mode; },
    load: load,
    save: save,
    remove: remove,
    replaceAll: replaceAll,
    saveSettings: saveSettings,
    needsSeed: needsSeed,
    applySeed: applySeed,
    exportBackup: exportBackup,
    validateBackup: validateBackup,
    importBackup: importBackup,
    exportJournalMarkdown: exportJournalMarkdown,
    estimate: estimate,
    reset: reset,
    uid: uid,
    dates: {
      pad2: pad2,
      dateKey: dateKey,
      keyToDate: keyToDate,
      todayKey: todayKey,
      addDays: addDays,
      addMonthsClamped: addMonthsClamped,
      isSameDay: isSameDay
    }
  };
})();
