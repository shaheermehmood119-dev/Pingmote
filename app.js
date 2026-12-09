/* ==========================================================================
   Pingmote — app.js
   Offline-first daily notes, reminders ("Pings") and daily journal.
   Modular vanilla JS. No build step. No network calls at runtime.
   ========================================================================== */
'use strict';

(function () {

  /* ==================================================================
     1. DOM HELPERS
     ================================================================== */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  };

  function appendAll(node, children) {
    if (children === null || children === undefined) return;
    var list = Array.isArray(children) ? children : [children];
    list.forEach(function (child) {
      if (child === null || child === undefined || child === false || child === '') return;
      if (Array.isArray(child)) { appendAll(node, child); return; }
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else if (child instanceof Node) {
        node.appendChild(child);
      }
    });
  }

  /* Safe element factory. All user text is inserted through textContent. */
  function h(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value === null || value === undefined || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = String(value);
        else if (key === 'style' && typeof value === 'object') {
          Object.keys(value).forEach(function (prop) { node.style.setProperty(prop, value[prop]); });
        } else if (key === 'dataset' && typeof value === 'object') {
          Object.keys(value).forEach(function (prop) { node.dataset[prop] = value[prop]; });
        } else if (key.indexOf('on') === 0 && typeof value === 'function') {
          node.addEventListener(key.slice(2).toLowerCase(), value);
        } else {
          node.setAttribute(key, value === true ? '' : String(value));
        }
      });
    }
    appendAll(node, Array.prototype.slice.call(arguments, 2));
    return node;
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XLINK_NS = 'http://www.w3.org/1999/xlink';

  function icon(name, cls) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'icon' + (cls ? ' ' + cls : ''));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#i-' + name);
    use.setAttributeNS(XLINK_NS, 'xlink:href', '#i-' + name);
    svg.appendChild(use);
    return svg;
  }

  function art(name) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'art empty-art');
    svg.setAttribute('viewBox', '0 0 120 90');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#art-' + name);
    use.setAttributeNS(XLINK_NS, 'xlink:href', '#art-' + name);
    svg.appendChild(use);
    return svg;
  }

  function setIcon(el, name) {
    if (!el) return;
    while (el.firstChild) el.removeChild(el.firstChild);
    if (name) el.appendChild(icon(name));
  }

  function clear(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function highlight(text, query) {
    var frag = document.createDocumentFragment();
    var str = String(text === null || text === undefined ? '' : text);
    if (!query) {
      frag.appendChild(document.createTextNode(str));
      return frag;
    }
    var hay = str.toLowerCase();
    var needle = String(query).toLowerCase();
    var from = 0;
    var at = hay.indexOf(needle);
    while (at >= 0) {
      if (at > from) frag.appendChild(document.createTextNode(str.slice(from, at)));
      var mark = document.createElement('mark');
      mark.textContent = str.slice(at, at + needle.length);
      frag.appendChild(mark);
      from = at + needle.length;
      at = hay.indexOf(needle, from);
    }
    if (from < str.length) frag.appendChild(document.createTextNode(str.slice(from)));
    return frag;
  }

  function stripMarkdownPreview(text) {
    return String(text || '')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^\s*[-*]\s*\[[ xX]\]\s*/gm, '')
      .replace(/^\s*[-*]\s+/gm, '')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/\*(.+?)\*/g, '$1')
      .trim();
  }

  /* ==================================================================
     2. FORMATTING HELPERS
     ================================================================== */
  var D = DB.dates;

  function fmtDateShort(key) {
    return D.keyToDate(key).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  function fmtDateLong(key) {
    return D.keyToDate(key).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  }
  function fmtDateFull(key) {
    return D.keyToDate(key).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  }
  function fmtTime(hhmm) {
    if (!hhmm) return '';
    var parts = String(hhmm).split(':');
    var hour = parseInt(parts[0], 10);
    var minute = parseInt(parts[1] || '0', 10);
    if (isNaN(hour)) return hhmm;
    if (state.settings.timeFormat === '24h') {
      return D.pad2(hour) + ':' + D.pad2(minute);
    }
    var suffix = hour >= 12 ? 'PM' : 'AM';
    var display = hour % 12 === 0 ? 12 : hour % 12;
    return display + ':' + (minute < 10 ? '0' : '') + minute + ' ' + suffix;
  }
  function fmtBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }
  function relTime(iso) {
    if (!iso) return '—';
    var then = new Date(iso);
    if (isNaN(then.getTime())) return '—';
    var diff = Date.now() - then.getTime();
    var abs = Math.abs(diff);
    var mins = Math.round(abs / 60000);
    var future = diff < 0;
    var out;
    if (mins < 1) out = 'just now';
    else if (mins < 60) out = mins + 'm';
    else if (mins < 60 * 24) out = Math.round(mins / 60) + 'h';
    else if (mins < 60 * 24 * 7) out = Math.round(mins / (60 * 24)) + 'd';
    else out = fmtDateShort(D.dateKey(then));
    if (out === 'just now') return out;
    return future ? 'in ' + out : out + ' ago';
  }
  function plural(count, one, many) {
    return count + ' ' + (count === 1 ? one : (many || one + 's'));
  }
  function words(text) {
    var t = String(text || '').trim();
    if (!t) return 0;
    return t.split(/\s+/).filter(Boolean).length;
  }
  function titleCase(value) {
    var s = String(value || '');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function slugTag(value) {
    return String(value || '').toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  }

  function debounce(fn, wait) {
    var timer = null;
    var wrapped = function () {
      var args = arguments;
      var self = this;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () { timer = null; fn.apply(self, args); }, wait);
    };
    wrapped.cancel = function () {
      if (timer) { clearTimeout(timer); timer = null; }
    };
    return wrapped;
  }

  /* ==================================================================
     3. APPLICATION STATE & PERSONALIZATION DEFAULTS
     ================================================================== */
  var DEFAULT_SETTINGS = {
    theme: 'light',
    accent: 'emerald',
    bgPattern: 'dots',
    density: 'comfortable',
    fontStyle: 'sans',
    radiusStyle: 'balanced',

    userName: '',
    workspaceName: 'Pingmote',
    tagline: '',
    startView: 'today',
    activePreset: 'original',

    showMetrics: true,
    showStreak: true,
    showTodayJournal: true,
    showTodayNotes: true,
    showShortcuts: true,
    enableJournal: true,
    enableNotes: true,

    defaultLeadMinutes: 60,
    defaultPriority: 'medium',
    timeFormat: '12h',

    sound: 'gentle',
    muted: false,
    notificationsAsked: false,
    notifyCardDismissed: false,
    personalizationComplete: false,
    seeded: false
  };

  var PRESETS = {
    original: {
      label: 'Calm Green (Default)',
      desc: 'Luxury off-white paper canvas, Calm Green accent, all tools active.',
      values: {
        theme: 'light',
        accent: 'emerald',
        bgPattern: 'dots',
        density: 'comfortable',
        fontStyle: 'sans',
        radiusStyle: 'balanced',
        startView: 'today',
        showMetrics: true,
        showStreak: true,
        showTodayJournal: true,
        showTodayNotes: true,
        showShortcuts: true,
        enableJournal: true,
        enableNotes: true
      }
    },
    focus: {
      label: 'Focus Tasks',
      desc: 'Clean task-first setup with compact spacing and Reminders front and center.',
      values: {
        accent: 'blue',
        bgPattern: 'dots',
        density: 'compact',
        fontStyle: 'sans',
        radiusStyle: 'balanced',
        startView: 'today',
        showMetrics: true,
        showStreak: true,
        showTodayJournal: false,
        showTodayNotes: true,
        showShortcuts: false
      }
    },
    writer: {
      label: 'Calm Writer',
      desc: 'Warm editorial serif font, lined paper canvas, and spacious margins.',
      values: {
        accent: 'emerald',
        bgPattern: 'lines',
        density: 'spacious',
        fontStyle: 'serif',
        radiusStyle: 'soft',
        startView: 'today',
        showMetrics: false,
        showStreak: true,
        showTodayJournal: true,
        showTodayNotes: true,
        showShortcuts: false
      }
    },
    minimal: {
      label: 'Minimalist',
      desc: 'Pure off-white paper, hidden metrics & keycaps, ultra-clean view.',
      values: {
        accent: 'emerald',
        bgPattern: 'solid',
        density: 'comfortable',
        fontStyle: 'sans',
        radiusStyle: 'sharp',
        startView: 'today',
        showMetrics: false,
        showStreak: false,
        showTodayJournal: false,
        showTodayNotes: false,
        showShortcuts: false
      }
    }
  };

  var state = {
    view: 'today',
    pings: [],
    journal: [],
    notes: [],
    settings: Object.assign({}, DEFAULT_SETTINGS),
    pingTab: 'today',
    journalDate: D.todayKey(),
    noteTag: 'all',
    noteQuery: '',
    searchQuery: '',
    captureMode: 'ping',
    captureSchedule: null,
    captureImportant: false,
    zen: false,
    dbMode: 'indexeddb',
    storage: { usage: 0, quota: 0, localBytes: 0 },
    promptCategory: 'clarity',
    promptsOpen: false,
    paletteIndex: 0,
    paletteItems: [],
    activeAlertId: null,
    alertQueue: [],
    deferredInstallPrompt: null,
    isStandalone: false
  };

  function resolveTheme(themeSetting) {
    if (themeSetting === 'system') {
      return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    }
    return themeSetting === 'dark' ? 'dark' : 'light';
  }

  function persistSettings() {
    DB.saveSettings(state.settings).then(function () {
      applySettings();
      renderStoragePill();
    });
  }

  function applySettings() {
    var root = document.documentElement;
    var resolvedTheme = resolveTheme(state.settings.theme);
    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-density', state.settings.density || 'comfortable');
    root.setAttribute('data-accent', state.settings.accent || 'emerald');
    root.setAttribute('data-bg', state.settings.bgPattern || 'dots');
    root.setAttribute('data-font', state.settings.fontStyle || 'sans');
    root.setAttribute('data-radius', state.settings.radiusStyle || 'balanced');
    if (state.settings.showShortcuts === false) root.setAttribute('data-shortcuts', 'hidden');
    else root.removeAttribute('data-shortcuts');

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolvedTheme === 'dark' ? '#0C0D10' : '#F8F6F1');

    setIcon($('#theme-toggle-top'), resolvedTheme === 'dark' ? 'sun' : 'moon');
    setIcon($('#theme-toggle-rail'), resolvedTheme === 'dark' ? 'sun' : 'moon');

    var brandEl = $('#brand-name');
    if (brandEl) brandEl.textContent = (state.settings.workspaceName || 'Pingmote').trim() || 'Pingmote';

    var navJournal = $('#nav-journal');
    var bnJournal = $('#bn-journal');
    if (navJournal) navJournal.hidden = state.settings.enableJournal === false;
    if (bnJournal) bnJournal.hidden = state.settings.enableJournal === false;

    var navNotes = $('#nav-notes');
    var bnNotes = $('#bn-notes');
    if (navNotes) navNotes.hidden = state.settings.enableNotes === false;
    if (bnNotes) bnNotes.hidden = state.settings.enableNotes === false;

    if (state.captureMode === 'journal' && state.settings.enableJournal === false) state.captureMode = 'ping';
    if (state.captureMode === 'note' && state.settings.enableNotes === false) state.captureMode = 'ping';
  }

  function applyPreset(presetKey, silent) {
    var preset = PRESETS[presetKey];
    if (!preset) return;
    Object.assign(state.settings, preset.values, { activePreset: presetKey });
    persistSettings();
    render();
    if (!silent) {
      toast({ title: 'Style applied: ' + preset.label, text: 'You can tweak any detail anytime.', tone: 'done' });
    }
  }

  function resetCustomizationToOriginal() {
    var keepMeta = {
      seeded: state.settings.seeded,
      notificationsAsked: state.settings.notificationsAsked,
      personalizationComplete: true
    };
    state.settings = Object.assign({}, DEFAULT_SETTINGS, keepMeta);
    persistSettings();
    render();
    toast({
      title: 'Reset to original Pingmote',
      text: 'All appearance & layout settings restored. Your data was untouched.',
      tone: 'done'
    });
  }

  /* ==================================================================
     4. WEB AUDIO SYNTHESIZER — zero audio files
     ================================================================== */
  var Sound = {
    ctx: null,
    ensure: function () {
      try {
        if (!this.ctx) {
          var Ctor = window.AudioContext || window.webkitAudioContext;
          if (!Ctor) return null;
          this.ctx = new Ctor();
        }
        if (this.ctx.state === 'suspended' && this.ctx.resume) this.ctx.resume();
        return this.ctx;
      } catch (e) {
        return null;
      }
    },
    tone: function (ctx, freq, start, dur, peak, type) {
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    },
    gentle: function () {
      var ctx = this.ensure();
      if (!ctx) return;
      var t = ctx.currentTime + 0.01;
      this.tone(ctx, 523.25, t, 0.35, 0.17, 'sine');
      this.tone(ctx, 783.99, t + 0.085, 0.35, 0.12, 'sine');
      this.tone(ctx, 1046.50, t + 0.085, 0.16, 0.028, 'triangle');
    },
    urgent: function () {
      var ctx = this.ensure();
      if (!ctx) return;
      var t = ctx.currentTime + 0.01;
      var notes = [659.25, 987.77, 1318.51];
      for (var i = 0; i < notes.length; i++) {
        var at = t + i * 0.155;
        this.tone(ctx, notes[i], at, 0.26, 0.15, 'triangle');
        this.tone(ctx, notes[i] * 2, at, 0.12, 0.035, 'sine');
      }
    },
    marimba: function () {
      var ctx = this.ensure();
      if (!ctx) return;
      var t = ctx.currentTime + 0.01;
      var notes = [440, 554.37, 659.25, 880];
      for (var i = 0; i < notes.length; i++) {
        this.tone(ctx, notes[i], t + i * 0.07, 0.28, 0.13, 'sine');
      }
    },
    tick: function () {
      var ctx = this.ensure();
      if (!ctx) return;
      var t = ctx.currentTime;
      var len = Math.floor(ctx.sampleRate * 0.05);
      var buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = buffer.getChannelData(0);
      for (var i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 6);
      }
      var src = ctx.createBufferSource();
      src.buffer = buffer;
      var filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1700;
      filter.Q.value = 1.1;
      var gain = ctx.createGain();
      gain.gain.value = 0.15;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(t);
      this.tone(ctx, 1320, t, 0.045, 0.07, 'sine');
    },
    play: function (profile) {
      if (state.settings.muted) return;
      var name = profile || state.settings.sound || 'gentle';
      if (name === 'urgent') this.urgent();
      else if (name === 'tick') this.tick();
      else if (name === 'marimba') this.marimba();
      else this.gentle();
    }
  };

  /* ==================================================================
     5. RECURRENCE ENGINE
     ================================================================== */
  function advanceDate(date, recurrence, anchorDay) {
    if (recurrence === 'daily') return D.addDays(date, 1);
    if (recurrence === 'weekdays') {
      var next = D.addDays(date, 1);
      var guard = 0;
      while ((next.getDay() === 0 || next.getDay() === 6) && guard < 20) {
        next = D.addDays(next, 1);
        guard++;
      }
      return next;
    }
    if (recurrence === 'weekly') return D.addDays(date, 7);
    if (recurrence === 'monthly') {
      var anchor = anchorDay || date.getDate();
      var target = new Date(date.getFullYear(), date.getMonth() + 1, 1);
      var lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
      target.setDate(Math.min(anchor, lastDay));
      return target;
    }
    return null;
  }

  function nextOccurrence(ping) {
    if (!ping.recurrence || ping.recurrence === 'none') return null;
    var current = D.keyToDate(ping.dueDate);
    var today = D.keyToDate(D.todayKey());
    var next = advanceDate(current, ping.recurrence, ping.anchorDay);
    var guard = 0;
    while (next && next < today && guard < 500) {
      next = advanceDate(next, ping.recurrence, ping.anchorDay);
      guard++;
    }
    return next;
  }

  /* ==================================================================
     6. PING / JOURNAL / NOTE HELPERS
     ================================================================== */
  function pingDateTime(ping) {
    if (!ping || !ping.dueDate) return null;
    var d = D.keyToDate(ping.dueDate);
    var parts = String(ping.dueTime || '09:00').split(':');
    var hour = parseInt(parts[0], 10);
    var minute = parseInt(parts[1] || '0', 10);
    if (isNaN(hour)) hour = 9;
    if (isNaN(minute)) minute = 0;
    d.setHours(hour, minute, 0, 0);
    return d;
  }

  function isOverdue(ping) {
    var due = pingDateTime(ping);
    if (!due) return false;
    return due.getTime() < Date.now() && !ping.completed;
  }

  function pingIsDone(ping) {
    return !!ping.completed;
  }

  function todayUnifiedPings() {
    var today = D.todayKey();
    var map = {};
    state.pings.forEach(function (ping) {
      var completedToday = ping.completed && ping.completedAt && D.dateKey(new Date(ping.completedAt)) === today;
      if (!pingIsDone(ping) && (isOverdue(ping) || ping.dueDate === today)) {
        map[ping.id] = ping;
      } else if (completedToday || (pingIsDone(ping) && ping.dueDate === today)) {
        map[ping.id] = ping;
      }
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
      var ad = pingIsDone(a) ? 1 : 0;
      var bd = pingIsDone(b) ? 1 : 0;
      if (ad !== bd) return ad - bd;
      var ao = isOverdue(a) ? 0 : 1;
      var bo = isOverdue(b) ? 0 : 1;
      if (ao !== bo) return ao - bo;
      return pingDateTime(a) - pingDateTime(b);
    });
  }

  function upcomingPings() {
    var today = D.todayKey();
    var now = Date.now();
    return state.pings.filter(function (ping) {
      if (pingIsDone(ping)) return false;
      var due = pingDateTime(ping);
      if (!due) return false;
      return due.getTime() >= now && ping.dueDate > today;
    }).sort(function (a, b) {
      return pingDateTime(a) - pingDateTime(b);
    });
  }

  function completedPings() {
    return state.pings.filter(function (ping) {
      if (ping.completed) return true;
      return Array.isArray(ping.history) && ping.history.length > 0;
    }).sort(function (a, b) {
      var ta = a.completedAt || (a.history && a.history[0] && a.history[0].at) || '';
      var tb = b.completedAt || (b.history && b.history[0] && b.history[0].at) || '';
      return String(tb).localeCompare(String(ta));
    });
  }

  function journalEntry(key) {
    for (var i = 0; i < state.journal.length; i++) {
      if (state.journal[i].date === key) return state.journal[i];
    }
    return null;
  }

  function journalWordsToday() {
    var entry = journalEntry(D.todayKey());
    return entry ? words(entry.content) : 0;
  }

  function clearedToday() {
    var today = D.todayKey();
    var count = 0;
    state.pings.forEach(function (ping) {
      if (ping.completed && ping.completedAt) {
        if (D.dateKey(new Date(ping.completedAt)) === today) count++;
        return;
      }
      if (Array.isArray(ping.history)) {
        for (var i = 0; i < ping.history.length; i++) {
          if (ping.history[i] && ping.history[i].date === today) { count++; break; }
        }
      }
    });
    return count;
  }

  function consistencyStreak() {
    var active = {};
    state.pings.forEach(function (ping) {
      if (ping.completed && ping.completedAt) {
        active[D.dateKey(new Date(ping.completedAt))] = true;
      }
      if (Array.isArray(ping.history)) {
        ping.history.forEach(function (entry) {
          if (entry && entry.date) active[entry.date] = true;
        });
      }
    });
    state.journal.forEach(function (entry) {
      if (entry.content && entry.content.trim() && entry.date) active[entry.date] = true;
    });
    var cursor = new Date();
    if (!active[D.dateKey(cursor)]) {
      cursor = D.addDays(cursor, -1);
      if (!active[D.dateKey(cursor)]) return 0;
    }
    var streak = 0;
    var guard = 0;
    while (active[D.dateKey(cursor)] && guard < 400) {
      streak++;
      cursor = D.addDays(cursor, -1);
      guard++;
    }
    return streak;
  }

  function noteTags(note) {
    return Array.isArray(note.tags) ? note.tags : [];
  }

  function allNoteTags() {
    var counts = {};
    state.notes.forEach(function (note) {
      if (note.archived || note.trashed) return;
      noteTags(note).forEach(function (tag) { counts[tag] = (counts[tag] || 0) + 1; });
    });
    return counts;
  }

  /* ==================================================================
     7. SMART CAPTURE PARSER
     ================================================================== */
  function clampHour(h) {
    return Math.max(0, Math.min(23, isNaN(h) ? 9 : h));
  }
  function clampMinute(m) {
    return Math.max(0, Math.min(59, isNaN(m) ? 0 : m));
  }

  function applyMeridiem(hour, mer) {
    if (!mer) return clampHour(hour);
    var m = mer.toLowerCase();
    if (m === 'pm' && hour < 12) hour += 12;
    if (m === 'am' && hour === 12) hour = 0;
    return clampHour(hour);
  }

  function parseCapture(raw) {
    var defaultPrio = state.settings.defaultPriority || 'medium';
    var result = { title: '', notes: '', priority: defaultPrio, tags: [], dueDate: null, dueTime: null };
    var rest = String(raw || '').trim();
    if (!rest) return result;

    var pm = rest.match(/(^|\s)!(high|med|medium|low)\b/i);
    if (pm) {
      var p = pm[2].toLowerCase();
      result.priority = p === 'high' ? 'high' : (p === 'low' ? 'low' : 'medium');
      rest = rest.replace(pm[0], ' ');
    }

    rest = rest.replace(/(^|\s)#([\w-]+)/g, function (match, lead, tag) {
      var clean = slugTag(tag);
      if (clean && result.tags.indexOf(clean) === -1) result.tags.push(clean);
      return ' ';
    });

    var m;
    var schedule = null;

    m = rest.match(/\btomorrow\b\s*(?:at\s*)?(\d{1,2})?(?::(\d{2}))?\s*(am|pm)?\b/i);
    if (m) {
      var th = m[1] ? parseInt(m[1], 10) : 9;
      var tm = m[2] ? parseInt(m[2], 10) : 0;
      th = applyMeridiem(th, m[3]);
      schedule = { date: D.addDays(new Date(), 1), hour: th, minute: clampMinute(tm) };
      rest = rest.replace(m[0], ' ');
    }

    if (!schedule) {
      m = rest.match(/\btonight\b\s*(?:at\s*)?(\d{1,2})?(?::(\d{2}))?\s*(am|pm)?\b/i);
      if (m) {
        var nh = m[1] ? applyMeridiem(parseInt(m[1], 10), m[3]) : 20;
        var nm = m[2] ? parseInt(m[2], 10) : 0;
        schedule = { date: new Date(), hour: nh, minute: clampMinute(nm) };
        rest = rest.replace(m[0], ' ');
      }
    }

    if (!schedule) {
      m = rest.match(/\btoday\b\s*(?:at\s*)?(\d{1,2})?(?::(\d{2}))?\s*(am|pm)?\b/i);
      if (m) {
        var now = new Date();
        var dh = m[1] ? applyMeridiem(parseInt(m[1], 10), m[3]) : now.getHours();
        var dm = m[2] ? parseInt(m[2], 10) : 0;
        schedule = { date: new Date(), hour: dh, minute: clampMinute(dm) };
        rest = rest.replace(m[0], ' ');
      }
    }

    if (!schedule) {
      m = rest.match(/\+(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)\b/i);
      if (m) {
        var amount = parseInt(m[1], 10);
        var unit = m[2].toLowerCase();
        var ms = unit.charAt(0) === 'm' ? amount * 60000
          : (unit.charAt(0) === 'h' ? amount * 3600000
            : amount * 86400000);
        var rel = new Date(Date.now() + ms);
        schedule = { date: rel, hour: rel.getHours(), minute: rel.getMinutes() };
        rest = rest.replace(m[0], ' ');
      }
    }

    if (!schedule) {
      m = rest.match(/\b(?:at\s*)?(\d{1,2}):(\d{2})\s*(am|pm)?\b/i);
      if (m) {
        schedule = {
          date: new Date(),
          hour: applyMeridiem(parseInt(m[1], 10), m[3]),
          minute: clampMinute(parseInt(m[2], 10))
        };
        rest = rest.replace(m[0], ' ');
      }
    }

    if (!schedule) {
      m = rest.match(/\b(?:at\s*)?(\d{1,2})\s*(am|pm)\b/i);
      if (m) {
        schedule = {
          date: new Date(),
          hour: applyMeridiem(parseInt(m[1], 10), m[2]),
          minute: 0
        };
        rest = rest.replace(m[0], ' ');
      }
    }

    if (schedule) {
      result.dueDate = D.dateKey(schedule.date);
      result.dueTime = D.pad2(schedule.hour) + ':' + D.pad2(schedule.minute);
    }

    result.title = rest.replace(/\s+/g, ' ').trim();
    return result;
  }

  /* ==================================================================
     8. TOASTS
     ================================================================== */
  function toast(options) {
    var opts = options || {};
    var stack = $('#toast-stack');
    if (!stack) return;
    var node = h('div', { class: 'toast' + (opts.tone === 'done' ? ' is-done' : ''), role: 'status' },
      h('span', { class: 'toast-ico' }, icon(opts.tone === 'done' ? 'check' : (opts.icon || 'sparkle'))),
      h('div', { class: 'toast-body' },
        h('div', { class: 'toast-title', text: opts.title || '' }),
        opts.text ? h('div', { class: 'toast-text', text: opts.text }) : null
      ),
      opts.actionLabel ? h('button', {
        class: 'toast-action',
        type: 'button',
        onclick: function () { dismiss(); if (opts.onAction) opts.onAction(); }
      }, opts.actionLabel) : null
    );
    var timer = null;
    function dismiss() {
      if (timer) clearTimeout(timer);
      if (!node.parentNode) return;
      node.classList.add('is-out');
      setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 200);
    }
    stack.appendChild(node);
    timer = setTimeout(dismiss, opts.timeout || 4800);
    return dismiss;
  }

  /* ==================================================================
     9. MODAL PLUMBING
     ================================================================== */
  var openStack = [];
  var focusStack = [];
  var confirmCleanup = null;

  function openModal(id) {
    var node = document.getElementById(id);
    if (!node) return;
    if (openStack.indexOf(id) === -1) {
      focusStack.push(document.activeElement);
      openStack.push(id);
    }
    node.hidden = false;
    document.body.style.overflow = 'hidden';
    var focusTarget = node.querySelector('input:not([type="hidden"]), textarea, select, button.btn-primary');
    if (focusTarget) setTimeout(function () { focusTarget.focus(); }, 30);
  }

  function closeModal(id) {
    var node = document.getElementById(id);
    if (!node) return;
    if (id === 'modal-note') {
      flushNoteSave();
      editingNoteId = null;
      draftNote = null;
    }
    if (id === 'modal-confirm' && confirmCleanup) {
      var cb = confirmCleanup;
      confirmCleanup = null;
      cb('cancel');
    }
    node.hidden = true;
    var idx = openStack.indexOf(id);
    var prevFocus = null;
    if (idx !== -1) {
      openStack.splice(idx, 1);
      prevFocus = focusStack.splice(idx, 1)[0] || null;
    }
    if (!openStack.length) document.body.style.overflow = '';
    if (prevFocus && typeof prevFocus.focus === 'function') {
      try { prevFocus.focus(); } catch (e) {}
    }
  }

  function closeTopModal() {
    if (!openStack.length) return false;
    closeModal(openStack[openStack.length - 1]);
    return true;
  }

  function confirmDialog(options) {
    var opts = options || {};
    var title = $('#confirm-title');
    var text = $('#confirm-text');
    var note = $('#confirm-note');
    var ok = $('#confirm-ok');
    var secondary = $('#confirm-secondary');
    var cancel = $('#confirm-cancel');

    title.textContent = opts.title || 'Confirm';
    text.textContent = opts.text || '';
    note.textContent = opts.note || '';
    note.hidden = !opts.note;
    ok.textContent = opts.confirmLabel || 'Confirm';
    ok.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
    cancel.textContent = opts.cancelLabel || 'Cancel';

    if (opts.secondaryLabel) {
      secondary.textContent = opts.secondaryLabel;
      secondary.hidden = false;
    } else {
      secondary.hidden = true;
    }

    var resolver;
    var promise = new Promise(function (resolve) { resolver = resolve; });

    function removeListeners() {
      ok.removeEventListener('click', onOk);
      secondary.removeEventListener('click', onSecondary);
      cancel.removeEventListener('click', onCancel);
    }
    function finish(result) {
      confirmCleanup = null;
      removeListeners();
      closeModal('modal-confirm');
      resolver(result);
    }
    confirmCleanup = function (result) {
      removeListeners();
      resolver(result || 'cancel');
    };
    function onOk() { finish('confirm'); }
    function onSecondary() { finish('secondary'); }
    function onCancel() { finish('cancel'); }

    ok.addEventListener('click', onOk);
    secondary.addEventListener('click', onSecondary);
    cancel.addEventListener('click', onCancel);

    openModal('modal-confirm');
    return promise;
  }

  /* ==================================================================
     10. STATIC CHROME & PWA INSTALL HANDLER
     ================================================================== */
  var BRAND_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="4" y="6" width="17.5" height="22" rx="3.5" stroke="currentColor" stroke-width="1.75"/>' +
    '<path d="M8.2 12.5h8.5M8.2 16.8h8.5M8.2 21.1h5.2" stroke="currentColor" stroke-width="1.75"/>' +
    '<circle cx="23" cy="9" r="3.1" fill="var(--accent)" stroke="none"/>' +
    '<path d="M23 3.4A5.6 5.6 0 0 1 28.6 9" stroke="var(--accent)" stroke-width="1.75"/>' +
    '<path d="M23 0.8A8.2 8.2 0 0 1 31.2 9" stroke="var(--accent)" stroke-width="1.5" opacity="0.55"/></svg>';

  var NAV_ICONS = { today: 'today', pings: 'bell', journal: 'journal', notes: 'notes', search: 'search', settings: 'sliders' };
  var BOTTOM_ICONS = { today: 'today', pings: 'ping', journal: 'journal', notes: 'notes' };

  function updateInstallUI() {
    var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
                     (window.navigator && window.navigator.standalone === true);
    state.isStandalone = !!standalone;
    var showBtn = !standalone && !!state.deferredInstallPrompt;
    var railBtn = $('#install-btn-rail');
    var topBtn = $('#install-btn-top');
    if (railBtn) railBtn.hidden = !showBtn;
    if (topBtn) topBtn.hidden = !showBtn;
  }

  function triggerPWAInstall() {
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      state.deferredInstallPrompt.userChoice.then(function (choice) {
        if (choice && choice.outcome === 'accepted') {
          toast({ title: 'Installing Pingmote…', text: 'Look for Pingmote on your home screen or desktop.', tone: 'done' });
        }
        state.deferredInstallPrompt = null;
        updateInstallUI();
        if (state.view === 'settings') render();
      }).catch(function () {});
      return;
    }
    navigate('settings');
    toast({ title: 'Install instructions', text: 'Use your browser menu → “Add to Home Screen” or “Install App”.' });
  }

  function renderChrome() {
    var mark = $('#brand-mark');
    if (mark) {
      clear(mark);
      mark.innerHTML = BRAND_SVG;
    }
    $$('.nav-item').forEach(function (item) {
      var key = item.getAttribute('data-nav');
      var slot = item.querySelector('.nav-ico');
      if (slot) { clear(slot); slot.appendChild(icon(NAV_ICONS[key] || 'today')); }
    });
    $$('.bn-item').forEach(function (item) {
      var key = item.getAttribute('data-nav');
      var slot = item.querySelector('.bn-ico');
      if (slot) { clear(slot); slot.appendChild(icon(BOTTOM_ICONS[key] || 'today')); }
    });
    setIcon($('#topbar-search'), 'search');
    setIcon($('#topbar-settings'), 'sliders');
    setIcon($('#palette-ico'), 'search');
    setIcon($('#ping-alert-dismiss'), 'x');
    setIcon($('#note-pin'), 'pin');
    setIcon($('#note-trash'), 'trash');
    setIcon($('#bn-fab'), 'plus');
    setIcon($('#install-ico-rail'), 'install');
    $$('[data-close]').forEach(function (btn) {
      if (!btn.querySelector('.icon')) btn.appendChild(icon('x'));
    });
    try {
      if (localStorage.getItem('pingmote_rail_collapsed') === '1') {
        document.body.classList.add('rail-collapsed');
      }
    } catch (e) {}
    applySettings();
    updateInstallUI();
  }

  function setActiveNav(view) {
    $$('.nav-item, .bn-item').forEach(function (item) {
      if (item.getAttribute('data-nav') === view) item.classList.add('is-active');
      else item.classList.remove('is-active');
    });
  }

  function renderStoragePill() {
    var label = $('#storage-label');
    var sub = $('#storage-sub');
    var dot = $('#storage-pill .pill-dot');
    if (!label) return;
    var mode = state.dbMode === 'localstorage' ? 'LocalStorage' : 'IndexedDB';
    label.textContent = mode;
    sub.textContent = fmtBytes(state.storage.usage) + ' used';
    if (dot) dot.classList.toggle('is-ls', state.dbMode === 'localstorage');
  }

  function refreshStorage() {
    return DB.estimate().then(function (est) {
      state.storage = est;
      renderStoragePill();
    });
  }

  /* ==================================================================
     11. SHARED VIEW BUILDERS
     ================================================================== */
  function emptyState(artName, title, text, actions) {
    return h('div', { class: 'empty' },
      art(artName),
      h('p', { class: 'empty-title', text: title }),
      text ? h('p', { class: 'empty-text', text: text }) : null,
      (actions && actions.length) ? h('div', { class: 'empty-actions' }, actions) : null
    );
  }

  var PRIORITY_LABEL = { high: 'IMPORTANT', medium: 'NORMAL', low: 'LOW' };

  function priorityPill(priority) {
    var key = priority || 'medium';
    if (key === 'medium') return null;
    return h('span', { class: 'pill pill-' + key, text: PRIORITY_LABEL[key] || '' });
  }

  function recurrenceLabel(value) {
    if (value === 'daily') return 'Daily';
    if (value === 'weekdays') return 'Weekdays';
    if (value === 'weekly') return 'Weekly';
    if (value === 'monthly') return 'Monthly';
    return '';
  }

  function pingRow(ping) {
    var due = pingDateTime(ping);
    var overdue = isOverdue(ping);
    var done = pingIsDone(ping);
    var urgent = !done && ping.priority === 'high';

    var check = h('button', {
      class: 'check' + (done ? ' is-done' : ''),
      type: 'button',
      'aria-label': (done ? 'Reopen reminder: ' : 'Complete reminder: ') + ping.title
    }, icon('check'));
    check.addEventListener('click', function (event) {
      event.stopPropagation();
      if (done) reopenPing(ping.id);
      else completePing(ping.id);
    });

    var meta = h('div', { class: 'ping-meta' });
    if (due) {
      var sameDay = ping.dueDate === D.todayKey();
      var timeText = (sameDay ? 'Today' : fmtDateShort(ping.dueDate)) + ' · ' + fmtTime(ping.dueTime);
      meta.appendChild(h('span', {
        class: 'ping-time' + (overdue ? ' is-late' : ''),
        text: timeText
      }));
    }
    if (overdue) {
      meta.appendChild(h('span', { class: 'pill pill-high', text: 'Overdue' }));
    } else if (ping.missed && !done) {
      meta.appendChild(h('span', { class: 'pill pill-medium', text: 'Missed' }));
    }
    var pPill = priorityPill(ping.priority);
    if (pPill) meta.appendChild(pPill);
    var rec = recurrenceLabel(ping.recurrence);
    if (rec) meta.appendChild(h('span', { class: 'pill', text: rec }));
    (ping.tags || []).forEach(function (tag) {
      meta.appendChild(h('span', { class: 'pill' }, '#' + tag));
    });

    var actions = h('div', { class: 'ping-actions' });
    if (!done) {
      var snoozeWrap = h('div', { class: 'menu-wrap' });
      var snoozeBtn = h('button', {
        class: 'row-pill-btn', type: 'button',
        'aria-label': 'Snooze reminder', title: 'Snooze'
      }, 'Snooze');
      var menu = h('div', { class: 'menu', role: 'menu' },
        h('button', { class: 'menu-item', type: 'button', role: 'menuitem', onclick: function (e) { e.stopPropagation(); closeMenus(); snoozePing(ping.id, 15); } }, '+15 minutes'),
        h('button', { class: 'menu-item', type: 'button', role: 'menuitem', onclick: function (e) { e.stopPropagation(); closeMenus(); snoozePing(ping.id, 60); } }, '+1 hour'),
        h('button', { class: 'menu-item', type: 'button', role: 'menuitem', onclick: function (e) { e.stopPropagation(); closeMenus(); snoozePing(ping.id, 15, true); } }, 'Tomorrow 9 AM'),
        h('div', { class: 'menu-sep' }),
        h('button', { class: 'menu-item', type: 'button', role: 'menuitem', onclick: function (e) { e.stopPropagation(); closeMenus(); openPingModal(ping.id); } }, 'Edit details')
      );
      snoozeBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        var wasOpen = menu.classList.contains('is-open');
        closeMenus();
        if (!wasOpen) menu.classList.add('is-open');
      });
      snoozeWrap.appendChild(snoozeBtn);
      snoozeWrap.appendChild(menu);
      actions.appendChild(snoozeWrap);
    }

    var main = h('div', {
      class: 'ping-main',
      onclick: function () { openPingModal(ping.id); }
    },
      h('p', { class: 'ping-title', text: ping.title }),
      ping.notes ? h('p', { class: 'ping-notes', text: ping.notes }) : null,
      meta
    );

    return h('div', { class: 'ping-row' + (done ? ' is-done' : '') + (urgent ? ' is-urgent' : '') },
      check,
      main,
      actions
    );
  }

  function closeMenus() {
    $$('.menu.is-open').forEach(function (menu) { menu.classList.remove('is-open'); });
  }

  /* ==================================================================
     12. PERSONALIZE WIZARD MODAL
     ================================================================== */
  function openPersonalizeModal() {
    var body = $('#personalize-body');
    if (!body) return;
    clear(body);

    var nameInput = h('input', {
      class: 'input',
      type: 'text',
      placeholder: 'e.g. Alex, Sam, Maya…',
      value: state.settings.userName || '',
      autocomplete: 'off'
    });

    var presetGrid = h('div', { class: 'preset-grid' });
    Object.keys(PRESETS).forEach(function (key) {
      var p = PRESETS[key];
      var card = h('button', {
        class: 'preset-card' + (state.settings.activePreset === key ? ' is-active' : ''),
        type: 'button',
        onclick: function () {
          applyPreset(key, true);
          $$('.preset-card', presetGrid).forEach(function (el) { el.classList.remove('is-active'); });
          card.classList.add('is-active');
        }
      },
        h('span', { class: 'preset-title', text: p.label }),
        h('span', { class: 'preset-desc', text: p.desc })
      );
      presetGrid.appendChild(card);
    });

    var themeSeg = segmented([
      { value: 'light', label: 'Light' },
      { value: 'dark', label: 'Dark' },
      { value: 'system', label: 'Auto' }
    ], state.settings.theme, function (val) {
      state.settings.theme = val;
      $$('.seg-btn', themeSeg).forEach(function (btn, idx) {
        var active = ['light', 'dark', 'system'][idx] === val;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      persistSettings();
      render();
    });

    var ACCENTS = [
      { id: 'emerald', hex: '#059669', label: 'Calm Green (Main)' },
      { id: 'blue', hex: '#2563EB', label: 'Ocean Blue' },
      { id: 'violet', hex: '#7C3AED', label: 'Royal Violet' },
      { id: 'rose', hex: '#E11D48', label: 'Crimson Rose' },
      { id: 'orange', hex: '#FF5500', label: 'Signal Orange' }
    ];
    var accentRow = h('div', { class: 'accent-swatches' });
    ACCENTS.forEach(function (acc) {
      var dot = h('button', {
        class: 'accent-dot' + ((state.settings.accent || 'emerald') === acc.id ? ' is-active' : ''),
        type: 'button',
        title: acc.label,
        'aria-label': acc.label,
        style: { background: acc.hex },
        onclick: function () {
          state.settings.accent = acc.id;
          $$('.accent-dot', accentRow).forEach(function (el) { el.classList.remove('is-active'); });
          dot.classList.add('is-active');
          persistSettings();
          render();
        }
      });
      accentRow.appendChild(dot);
    });

    body.appendChild(
      h('div', null,
        h('label', { class: 'field' },
          h('span', { class: 'field-label', text: 'Your name (for a personal greeting)' }),
          nameInput
        ),
        h('div', { class: 'field' },
          h('span', { class: 'field-label', text: 'Choose a starting layout style' }),
          presetGrid
        ),
        h('div', { class: 'field-row' },
          h('div', { class: 'field' },
            h('span', { class: 'field-label', text: 'Theme' }),
            themeSeg
          ),
          h('div', { class: 'field' },
            h('span', { class: 'field-label', text: 'Accent colour' }),
            accentRow
          )
        ),
        h('footer', { class: 'modal-foot' },
          h('button', {
            class: 'btn btn-ghost', type: 'button',
            onclick: function () {
              state.settings.personalizationComplete = true;
              persistSettings();
              closeModal('modal-personalize');
              render();
            }
          }, 'Keep Original'),
          h('span', { class: 'spacer' }),
          h('button', {
            class: 'btn btn-primary', type: 'button',
            onclick: function () {
              state.settings.userName = nameInput.value.trim();
              state.settings.personalizationComplete = true;
              persistSettings();
              closeModal('modal-personalize');
              render();
              toast({ title: 'Workspace personalized!', text: 'Fine-tune anything anytime in Customize.', tone: 'done' });
            }
          }, 'Save My Setup')
        )
      )
    );

    openModal('modal-personalize');
  }

  /* ==================================================================
     13. TODAY — CALM COMMAND CENTER
     ================================================================== */
  function captureCard() {
    var modes = [{ id: 'ping', label: 'Reminder' }];
    if (state.settings.enableNotes !== false) modes.push({ id: 'note', label: 'Quick Note' });
    if (state.settings.enableJournal !== false) modes.push({ id: 'journal', label: 'Journal Line' });

    var tabs = h('div', { class: 'capture-tabs', role: 'tablist', 'aria-label': 'Capture mode' },
      modes.map(function (mode) {
        return h('button', {
          class: 'capture-tab' + (state.captureMode === mode.id ? ' is-active' : ''),
          type: 'button',
          role: 'tab',
          'aria-selected': state.captureMode === mode.id ? 'true' : 'false',
          dataset: { mode: mode.id },
          onclick: function () {
            var existingInput = $('#capture-input');
            var preserved = existingInput ? existingInput.value : '';
            state.captureMode = mode.id;
            state.captureSchedule = null;
            state.captureImportant = false;
            render();
            var nextInput = $('#capture-input');
            if (nextInput) {
              nextInput.value = preserved;
              nextInput.focus();
            }
          }
        }, mode.label);
      })
    );

    var input = h('input', {
      class: 'capture-input',
      id: 'capture-input',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'true',
      'aria-label': 'Quick capture',
      placeholder: state.captureMode === 'ping'
        ? 'Add a reminder… (e.g. Call Mom at 6pm)'
        : (state.captureMode === 'note' ? 'Write a quick note…'
          : 'Write a line for today’s journal…')
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        handleCapture();
      }
    });

    var submit = h('button', { class: 'capture-submit', type: 'button', onclick: handleCapture },
      icon('plus'), state.captureMode === 'ping' ? 'Add Reminder' : (state.captureMode === 'note' ? 'Save Note' : 'Add Line'));

    var chips = h('div', { class: 'capture-chips' });
    if (state.captureMode === 'ping') {
      chips.appendChild(h('span', { class: 'chip-group-label', text: 'When:' }));
      var scheduleChips = [];
      [
        { label: '+30m', date: null, minutes: 30 },
        { label: '+1 hr', date: null, minutes: 60 },
        { label: 'Tonight 8 PM', date: 'today', hour: 20, minute: 0 },
        { label: 'Tomorrow 9 AM', date: 'tomorrow', hour: 9, minute: 0 }
      ].forEach(function (chip) {
        var active = state.captureSchedule && state.captureSchedule.label === chip.label;
        var button = h('button', {
          class: 'chip' + (active ? ' is-active' : ''),
          type: 'button',
          onclick: function () {
            var isCurrentlyActive = state.captureSchedule && state.captureSchedule.label === chip.label;
            scheduleChips.forEach(function (c) { c.classList.remove('is-active'); });
            if (isCurrentlyActive) {
              state.captureSchedule = null;
            } else {
              var date = new Date();
              var hour = chip.hour;
              var minute = chip.minute;
              if (chip.minutes) {
                date = new Date(Date.now() + chip.minutes * 60000);
                hour = date.getHours();
                minute = date.getMinutes();
              } else if (chip.date === 'tomorrow') {
                date = D.addDays(date, 1);
              }
              state.captureSchedule = {
                label: chip.label,
                dueDate: D.dateKey(date),
                dueTime: D.pad2(hour) + ':' + D.pad2(minute)
              };
              button.classList.add('is-active');
            }
            var field = $('#capture-input');
            if (field) field.focus();
          }
        }, chip.label);
        scheduleChips.push(button);
        chips.appendChild(button);
      });

      var impBtn = h('button', {
        class: 'chip' + (state.captureImportant ? ' is-active' : ''),
        type: 'button',
        onclick: function () {
          state.captureImportant = !state.captureImportant;
          impBtn.classList.toggle('is-active', state.captureImportant);
          impBtn.textContent = state.captureImportant ? '★ Important' : '☆ Important';
          var field = $('#capture-input');
          if (field) field.focus();
        }
      }, state.captureImportant ? '★ Important' : '☆ Important');
      chips.appendChild(impBtn);
    } else if (state.captureMode === 'note') {
      chips.appendChild(h('span', { class: 'chip-group-label', text: 'Tag:' }));
      ['personal', 'work', 'ideas', 'lists'].forEach(function (tag) {
        chips.appendChild(h('button', {
          class: 'chip', type: 'button',
          onclick: function () {
            var field = $('#capture-input');
            if (!field) return;
            field.value = field.value.replace(/\s*$/, '') + (field.value.trim() ? ' #' : '#') + tag;
            field.focus();
          }
        }, '#' + tag));
      });
    }

    return h('section', { class: 'card capture' },
      h('div', { class: 'capture-top' },
        tabs,
        state.captureMode === 'ping'
          ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { openPingModal(null); } }, 'More options…')
          : null
      ),
      h('div', { class: 'capture-row' }, input, submit),
      chips.childNodes.length ? chips : null
    );
  }

  function metricCard(label, value, sub, tone) {
    return h('div', { class: 'metric' + (tone ? ' is-' + tone : '') },
      h('p', { class: 'metric-label', text: label }),
      h('p', { class: 'metric-value', text: String(value) }),
      sub ? h('p', { class: 'metric-sub', text: sub }) : null
    );
  }

  function welcomePersonalizeNotice() {
    if (state.settings.personalizationComplete) return null;
    return h('div', { class: 'notice-card' },
      h('span', { class: 'notice-icon' }, icon('sparkle', 'icon-lg')),
      h('div', { style: { 'flex': '1', 'min-width': '0' } },
        h('p', { class: 'notice-title', text: 'Make Pingmote feel like yours' }),
        h('p', { class: 'notice-text', text: 'Add your name, pick a calm layout preset, or choose your favorite accent colour. Everything stays 100% private on this device.' }),
        h('div', { class: 'notice-actions' },
          h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: openPersonalizeModal }, 'Personalize (30 sec)'),
          h('button', {
            class: 'btn btn-ghost btn-sm', type: 'button',
            onclick: function () {
              state.settings.personalizationComplete = true;
              persistSettings();
              render();
            }
          }, 'Keep Original')
        )
      )
    );
  }

  function notificationNotice() {
    if (!state.settings.personalizationComplete) return null;
    if (!('Notification' in window)) return null;
    if (Notification.permission !== 'default') return null;
    if (state.settings.notifyCardDismissed) return null;
    return h('div', { class: 'notice-card' },
      h('span', { class: 'notice-icon' }, icon('bell', 'icon-lg')),
      h('div', { style: { 'flex': '1', 'min-width': '0' } },
        h('p', { class: 'notice-title', text: 'Get reminded even when this tab is closed' }),
        h('p', { class: 'notice-text', text: 'Enable browser notifications so reminders can pop up with a chime in the background.' }),
        h('div', { class: 'notice-actions' },
          h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: requestNotifications }, 'Enable Notifications'),
          h('button', {
            class: 'btn btn-ghost btn-sm', type: 'button',
            onclick: function () {
              state.settings.notifyCardDismissed = true;
              persistSettings();
              render();
            }
          }, 'Maybe Later')
        )
      )
    );
  }

  function renderToday() {
    var view = $('#view');
    clear(view);
    var today = D.todayKey();
    var now = new Date();
    var hour = now.getHours();
    var baseGreeting = hour < 12 ? 'Good Morning' : (hour < 18 ? 'Good Afternoon' : 'Good Evening');
    var name = (state.settings.userName || '').trim();
    var greeting = name ? baseGreeting + ', ' + name : baseGreeting;
    var subtitle = (state.settings.tagline || '').trim() || fmtDateFull(today);
    var streak = consistencyStreak();

    view.appendChild(h('header', { class: 'page-head' },
      h('div', null,
        h('h2', { class: 'page-greet', text: greeting }),
        h('p', { class: 'page-date', text: subtitle })
      ),
      h('span', { class: 'spacer' }),
      state.settings.showStreak !== false
        ? h('span', { class: 'streak-badge' + (streak ? '' : ' is-cold') },
            icon('flame'), plural(streak, 'day') + ' streak')
        : null
    ));

    var welcome = welcomePersonalizeNotice();
    if (welcome) view.appendChild(welcome);

    var notice = notificationNotice();
    if (notice) view.appendChild(notice);

    if (state.settings.showMetrics !== false) {
      var unifiedCount = todayUnifiedPings().filter(function (p) { return !pingIsDone(p); }).length;
      var activeNotes = state.notes.filter(function (n) { return !n.archived && !n.trashed; }).length;
      view.appendChild(h('div', { class: 'metric-bar' },
        metricCard('Up Next', unifiedCount, unifiedCount ? 'tasks to handle' : 'all clear today', 'accent'),
        metricCard('Completed', clearedToday(), 'done today', 'done'),
        metricCard('Journal Words', journalWordsToday(), 'written today'),
        metricCard('Saved Notes', activeNotes, 'on your board')
      ));
    }

    view.appendChild(captureCard());

    var showRightJournal = state.settings.showTodayJournal !== false && state.settings.enableJournal !== false;
    var showRightNotes = state.settings.showTodayNotes !== false && state.settings.enableNotes !== false;
    var hasRightCol = showRightJournal || showRightNotes;

    var left = h('div', { class: 'bento-col' });
    var right = h('div', { class: 'bento-col' });

    var focusItems = todayUnifiedPings();
    var upNextCard = h('section', { class: 'card card-pad' },
      h('div', { class: 'card-head' },
        h('h3', { class: 'card-title', text: 'Today’s Focus' }),
        h('span', { class: 'spacer' }),
        (function () {
          var activeCount = focusItems.filter(function (p) { return !pingIsDone(p); }).length;
          return activeCount ? h('span', { class: 'badge-count is-accent', text: String(activeCount) }) : null;
        })(),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { openPingModal(null); } }, icon('plus'), 'New')
      )
    );
    if (focusItems.length) {
      var list = h('div', { class: 'ping-list' });
      focusItems.forEach(function (ping) { list.appendChild(pingRow(ping)); });
      upNextCard.appendChild(list);
    } else {
      upNextCard.appendChild(emptyState('empty-pings', 'All clear for today',
        'Use the quick bar above whenever you want a gentle reminder.',
        [h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: function () { openPingModal(null); } }, icon('plus'), 'New Reminder')]));
    }
    left.appendChild(upNextCard);

    if (showRightJournal) {
      var jEntry = journalEntry(today);
      var jText = jEntry && jEntry.content ? stripMarkdownPreview(jEntry.content) : '';
      var jSnippet = jText.length > 180 ? jText.slice(0, 180).replace(/\s+\S*$/, '') + '…' : jText;
      right.appendChild(h('section', { class: 'card card-pad' },
        h('div', { class: 'card-head' },
          h('h3', { class: 'card-title', text: 'Today’s Journal' }),
          h('span', { class: 'spacer' }),
          h('button', {
            class: 'btn btn-ghost btn-sm', type: 'button',
            onclick: function () { state.journalDate = today; navigate('journal'); }
          }, jText ? 'Continue' : 'Write')
        ),
        jText
          ? h('p', { class: 'journal-preview', text: jSnippet })
          : h('p', { class: 'journal-preview is-empty', text: 'Nothing written yet today.' })
      ));
    }

    if (showRightNotes) {
      var pinned = state.notes.filter(function (note) { return note.pinned && !note.archived && !note.trashed; })
        .sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')); });
      var notesCard = h('section', { class: 'card card-pad' },
        h('div', { class: 'card-head' },
          h('h3', { class: 'card-title', text: 'Pinned Notes' }),
          h('span', { class: 'spacer' }),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { navigate('notes'); } }, 'All notes')
        )
      );
      if (pinned.length) {
        var compactList = h('div', { class: 'note-compact-list' });
        pinned.slice(0, 3).forEach(function (note) {
          var color = note.color && note.color !== 'default' ? ' accent-' + note.color : '';
          var rawSnippet = (note.body || '').trim().split('\n')[0] || 'Empty note';
          compactList.appendChild(h('button', {
            class: 'note-compact-item' + color,
            type: 'button',
            onclick: function () { openNoteModal(note.id); }
          },
            h('span', { class: 'note-compact-title', text: note.title || 'Untitled note' }),
            h('span', { class: 'note-compact-snippet', text: rawSnippet })
          ));
        });
        notesCard.appendChild(compactList);
      } else {
        notesCard.appendChild(emptyState('empty-notes', 'No pinned notes',
          'Pin an important note so it stays handy right here.',
          [h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { openNoteModal(null); } }, icon('plus'), 'New Note')]));
      }
      right.appendChild(notesCard);
    }

    var bento = h('div', { class: 'bento' + (hasRightCol ? '' : ' is-single') }, left, hasRightCol ? right : null);
    view.appendChild(bento);
  }

  /* ==================================================================
     14. REMINDERS (CALM & UNCLUTTERED)
     ================================================================== */
  function renderPings() {
    var view = $('#view');
    clear(view);

    var activeItems = todayUnifiedPings();
    var upcomingItems = upcomingPings();
    var completedItems = completedPings();

    var activePendingCount = activeItems.filter(function (p) { return !pingIsDone(p); }).length;

    if (state.pingTab === 'overdue' || state.pingTab === 'repeating') {
      state.pingTab = 'today';
    }

    var tabs = [
      { id: 'today', label: 'Active', count: activePendingCount },
      { id: 'upcoming', label: 'Upcoming', count: upcomingItems.length },
      { id: 'completed', label: 'Completed', count: completedItems.length }
    ];

    var items;
    if (state.pingTab === 'upcoming') items = upcomingItems;
    else if (state.pingTab === 'completed') items = completedItems;
    else items = activeItems;

    view.appendChild(h('header', { class: 'page-head' },
      h('div', null,
        h('h2', { class: 'page-greet', text: 'Reminders' }),
        h('p', { class: 'page-date', text: activePendingCount ? plural(activePendingCount, 'reminder') + ' active' : 'Everything caught up' })
      ),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { openPingModal(null); } }, icon('plus'), 'New Reminder')
    ));

    var quickInput = h('input', {
      class: 'capture-input',
      type: 'text',
      autocomplete: 'off',
      'aria-label': 'Quick add reminder',
      placeholder: 'Add a reminder… (e.g. Call dentist at 5pm)'
    });
    function submitQuickReminder() {
      var raw = quickInput.value.trim();
      if (!raw) { openPingModal(null); return; }
      var parsed = parseCapture(raw);
      if (!parsed.title) return;
      var due = parsed.dueDate && parsed.dueTime
        ? { dueDate: parsed.dueDate, dueTime: parsed.dueTime }
        : defaultSchedule();
      var ping = {
        id: DB.uid('ping'),
        title: parsed.title,
        notes: '',
        dueDate: due.dueDate,
        dueTime: due.dueTime,
        priority: parsed.priority,
        recurrence: 'none',
        completed: false,
        completedAt: null,
        notified: false,
        missed: false,
        history: [],
        tags: parsed.tags,
        createdAt: new Date().toISOString()
      };
      state.pings.push(ping);
      DB.save('pings', ping).then(function () {
        refreshStorage();
        render();
        toast({
          title: 'Reminder added',
          text: fmtDateShort(ping.dueDate) + ' at ' + fmtTime(ping.dueTime),
          tone: 'done'
        });
      });
    }
    quickInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitQuickReminder();
      }
    });

    view.appendChild(h('div', { class: 'capture-row', style: { 'margin-bottom': 'var(--gap)' } },
      quickInput,
      h('button', { class: 'capture-submit', type: 'button', onclick: submitQuickReminder }, icon('plus'), 'Add')
    ));

    var tabBar = h('div', { class: 'tabs', role: 'tablist' },
      tabs.map(function (tab) {
        return h('button', {
          class: 'tab' + (state.pingTab === tab.id ? ' is-active' : ''),
          type: 'button',
          role: 'tab',
          'aria-selected': state.pingTab === tab.id ? 'true' : 'false',
          onclick: function () { state.pingTab = tab.id; render(); }
        }, tab.label, h('span', { class: 'tab-count', text: String(tab.count) }));
      }),
      h('span', { class: 'spacer' }),
      (state.pingTab === 'completed' && completedItems.length)
        ? h('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', onclick: clearCompletedPings }, 'Clear')
        : null
    );

    var card = h('section', { class: 'card card-pad' }, tabBar);
    if (items.length) {
      var list = h('div', { class: 'ping-list' });
      items.forEach(function (ping) { list.appendChild(pingRow(ping)); });
      card.appendChild(list);
    } else {
      var msgs = {
        today: ['No active reminders', 'You are completely free right now.'],
        upcoming: ['Nothing scheduled ahead', 'Reminders for tomorrow and beyond will appear here.'],
        completed: ['No completed reminders', 'Checked-off reminders stay archived here.']
      };
      var pair = msgs[state.pingTab] || msgs.today;
      card.appendChild(emptyState('empty-pings', pair[0], pair[1]));
    }
    view.appendChild(card);
  }

  /* ==================================================================
     15. JOURNAL (SIMPLE, SERENE & DISTRACTION-FREE)
     ================================================================== */
  var PROMPTS = {
    clarity: [
      'What actually matters today — if nothing else gets done?',
      'What am I avoiding that would take less than 15 minutes?',
      'What would make today feel calm and worthwhile?',
      'What can I drop or delegate without consequence?'
    ],
    gratitude: [
      'Three small things that went quietly right today.',
      'Someone who made my week slightly easier.',
      'A comfort in my daily routine I usually take for granted.',
      'Something I handled better than I would have a year ago.'
    ],
    evening: [
      'One moment from today worth remembering.',
      'What drained my energy today, and what restored it?',
      'What did I learn or notice today?',
      'One simple thing to focus on tomorrow.'
    ]
  };

  function promptCard() {
    var categories = [
      { id: 'clarity', label: 'Clarity' },
      { id: 'gratitude', label: 'Gratitude' },
      { id: 'evening', label: 'Evening' }
    ];
    var list = PROMPTS[state.promptCategory] || PROMPTS.clarity;
    var items = h('div', { class: 'prompt-list' },
      list.map(function (prompt) {
        return h('div', { class: 'prompt-item' },
          h('p', { style: { flex: '1', margin: '0' }, text: prompt }),
          h('button', {
            class: 'btn btn-ghost btn-sm', type: 'button',
            onclick: function () { insertIntoJournal('\n\n' + prompt + '\n'); }
          }, 'Insert')
        );
      })
    );
    return h('section', { class: 'card card-pad' },
      h('div', { class: 'card-head' },
        h('h3', { class: 'card-title', text: 'Writing Prompts' }),
        h('span', { class: 'spacer' }),
        h('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          onclick: function () {
            var pick = list[Math.floor(Math.random() * list.length)];
            insertIntoJournal('\n\n' + pick + '\n');
          }
        }, icon('shuffle', 'icon-sm'), 'Random')
      ),
      h('div', { class: 'tabs tabs-wrap' },
        categories.map(function (cat) {
          return h('button', {
            class: 'tab' + (state.promptCategory === cat.id ? ' is-active' : ''),
            type: 'button',
            onclick: function () { state.promptCategory = cat.id; render(); }
          }, cat.label);
        })
      ),
      items
    );
  }

  function renderJournal() {
    var view = $('#view');
    clear(view);
    if (state.settings.enableJournal === false) {
      view.appendChild(emptyState('empty-journal', 'Journal is turned off',
        'You can re-enable the daily journal anytime in Customize.',
        [h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: function () { navigate('settings'); } }, 'Open Customize')]));
      return;
    }

    var key = state.journalDate || D.todayKey();
    var today = D.todayKey();
    var isToday = key === today;
    var entry = journalEntry(key);
    var content = entry ? (entry.content || '') : '';

    var saveBadge = h('span', { class: 'save-badge is-saved', id: 'journal-save-badge', text: entry ? 'Saved' : '' });
    var wordSpan = h('span', { id: 'journal-words', text: plural(words(content), 'word') });

    var textarea = h('textarea', {
      class: 'editor-area',
      id: 'journal-editor',
      placeholder: 'Write freely…',
      'aria-label': 'Journal entry for ' + fmtDateFull(key)
    });
    textarea.value = content;

    var saveDebounced = debounce(function () {
      saveJournalContent(key, textarea.value, saveBadge);
    }, 350);

    textarea.addEventListener('input', function () {
      saveBadge.textContent = 'Saving…';
      saveBadge.className = 'save-badge is-saving';
      wordSpan.textContent = plural(words(textarea.value), 'word');
      saveDebounced();
    });

    textarea.addEventListener('blur', function () {
      saveDebounced.cancel();
      saveJournalContent(key, textarea.value, saveBadge);
    });

    var prevBtn = h('button', {
      class: 'icon-btn', type: 'button', 'aria-label': 'Previous day',
      onclick: function () {
        saveDebounced.cancel();
        saveJournalContent(key, textarea.value);
        state.journalDate = D.dateKey(D.addDays(D.keyToDate(key), -1));
        render();
      }
    }, icon('chevron-left'));

    var nextBtn = h('button', {
      class: 'icon-btn', type: 'button', 'aria-label': 'Next day',
      onclick: function () {
        saveDebounced.cancel();
        saveJournalContent(key, textarea.value);
        state.journalDate = D.dateKey(D.addDays(D.keyToDate(key), 1));
        render();
      }
    }, icon('chevron-right'));

    var dateDisplay = isToday ? 'Today · ' + fmtDateShort(key) : fmtDateLong(key);

    var topBar = h('div', { class: 'journal-topbar' },
      h('div', { class: 'journal-nav' },
        prevBtn,
        h('span', { class: 'journal-date-label', text: dateDisplay }),
        nextBtn,
        !isToday ? h('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          onclick: function () {
            saveDebounced.cancel();
            saveJournalContent(key, textarea.value);
            state.journalDate = today;
            render();
          }
        }, 'Today') : null
      ),
      h('div', { class: 'journal-tools-right' },
        !state.zen ? h('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          onclick: function () { state.promptsOpen = !state.promptsOpen; render(); }
        }, state.promptsOpen ? 'Hide Prompts' : 'Prompts') : null,
        h('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          onclick: toggleZen
        }, state.zen ? 'Exit Focus' : 'Focus')
      )
    );

    var toolbar = h('div', { class: 'editor-toolbar', role: 'toolbar', 'aria-label': 'Formatting' },
      toolbarButton('h2', 'Heading', function () { applyFormat(textarea, 'h2', saveDebounced, saveBadge, wordSpan); }),
      toolbarButton('bold', 'Bold', function () { applyFormat(textarea, 'bold', saveDebounced, saveBadge, wordSpan); }),
      toolbarButton('italic', 'Italic', function () { applyFormat(textarea, 'italic', saveDebounced, saveBadge, wordSpan); }),
      toolbarButton('checklist', 'Checklist item', function () { applyFormat(textarea, 'checklist', saveDebounced, saveBadge, wordSpan); }),
      toolbarButton('bullet', 'Bullet item', function () { applyFormat(textarea, 'bullet', saveDebounced, saveBadge, wordSpan); })
    );

    var editorCard = h('section', { class: 'card' },
      topBar,
      toolbar,
      textarea,
      h('div', { class: 'editor-foot' }, wordSpan, saveBadge)
    );

    if (state.promptsOpen && !state.zen) {
      var side = h('div', { class: 'bento-col' }, promptCard());
      view.appendChild(h('div', { class: 'journal-layout' }, editorCard, side));
    } else {
      view.appendChild(h('div', { class: 'journal-shell' }, editorCard));
    }
  }

  function toolbarButton(iconName, label, fn) {
    return h('button', {
      class: 'tb-btn', type: 'button',
      title: label, 'aria-label': label,
      onclick: fn
    }, icon(iconName));
  }

  /* Fixed formatting toggle logic so repeated clicks toggle cleanly without stacking markers */
  function applyFormat(textarea, kind, saveDebounced, saveBadge, wordSpan) {
    var value = textarea.value;
    var start = textarea.selectionStart;
    var end = textarea.selectionEnd;
    textarea.focus();

    if (kind === 'bold' || kind === 'italic') {
      var marker = kind === 'bold' ? '**' : '*';
      var mLen = marker.length;
      var sel = value.slice(start, end);

      /* Case 1: Selection itself includes the outer markers */
      var selHasWrapper = kind === 'bold'
        ? (sel.length > 4 && sel.slice(0, 2) === '**' && sel.slice(-2) === '**')
        : (sel.length > 2 && sel.charAt(0) === '*' && sel.slice(-1) === '*' &&
           !(sel.slice(0, 2) === '**' && sel.slice(-2) === '**' && !(sel.length > 6 && sel.slice(0, 3) === '***' && sel.slice(-3) === '***')));

      if (selHasWrapper) {
        var unwrapped = sel.slice(mLen, sel.length - mLen);
        textarea.value = value.slice(0, start) + unwrapped + value.slice(end);
        textarea.selectionStart = start;
        textarea.selectionEnd = start + unwrapped.length;
      } else {
        /* Case 2: Markers sit immediately outside the selection */
        var before = value.slice(Math.max(0, start - mLen), start);
        var after = value.slice(end, end + mLen);
        var outerHasWrapper = false;
        if (kind === 'bold') {
          outerHasWrapper = (before === '**' && after === '**');
        } else {
          var charBefore2 = value.slice(Math.max(0, start - 2), start);
          var charAfter2 = value.slice(end, end + 2);
          var isOnlyDouble = (charBefore2 === '**' && charAfter2 === '**' &&
            value.slice(Math.max(0, start - 3), start) !== '***');
          outerHasWrapper = (before === '*' && after === '*' && !isOnlyDouble);
        }

        if (outerHasWrapper) {
          textarea.value = value.slice(0, start - mLen) + sel + value.slice(end + mLen);
          textarea.selectionStart = start - mLen;
          textarea.selectionEnd = end - mLen;
        } else {
          var text = sel || (kind === 'bold' ? 'bold' : 'italic');
          var wrapped = marker + text + marker;
          textarea.value = value.slice(0, start) + wrapped + value.slice(end);
          textarea.selectionStart = start + mLen;
          textarea.selectionEnd = start + mLen + text.length;
        }
      }
    } else {
      var lineStart = value.lastIndexOf('\n', start - 1) + 1;
      var lineEnd = value.indexOf('\n', end);
      if (lineEnd === -1) lineEnd = value.length;
      var block = value.slice(lineStart, lineEnd);
      var lines = block.split('\n');
      var prefix = kind === 'h2' ? '## ' : (kind === 'checklist' ? '- [ ] ' : '- ');
      var testRe = kind === 'h2' ? /^## / : (kind === 'checklist' ? /^- \[[ xX]\] / : /^- (?!\[[ xX]\])/);
      var allHave = lines.every(function (line) { return testRe.test(line); });
      var nextLines = lines.map(function (line) {
        if (allHave) return line.replace(testRe, '');
        var stripped = line.replace(/^(## |- \[[ xX]\] |- )/, '');
        return prefix + stripped;
      });
      var nextBlock = nextLines.join('\n');
      textarea.value = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);
      textarea.selectionStart = lineStart;
      textarea.selectionEnd = lineStart + nextBlock.length;
    }

    if (saveBadge) {
      saveBadge.textContent = 'Saving…';
      saveBadge.className = 'save-badge is-saving';
    }
    if (wordSpan) wordSpan.textContent = plural(words(textarea.value), 'word');
    if (saveDebounced) saveDebounced();
  }

  function saveJournalContent(key, content, badge) {
    var existing = journalEntry(key);
    var trimmed = String(content || '');
    if (!trimmed.trim()) {
      if (existing) {
        state.journal = state.journal.filter(function (j) { return j.id !== existing.id; });
        DB.remove('journal', existing.id).then(refreshStorage);
      }
      if (badge) { badge.textContent = ''; badge.className = 'save-badge'; }
      return;
    }
    var entry = existing ? Object.assign({}, existing) : {
      id: DB.uid('jr'),
      date: key,
      createdAt: new Date().toISOString()
    };
    entry.content = trimmed;
    entry.updatedAt = new Date().toISOString();
    var others = state.journal.filter(function (j) { return j.id !== entry.id; });
    others.push(entry);
    state.journal = others;
    DB.save('journal', entry).then(function () {
      refreshStorage();
      if (badge) { badge.textContent = 'Saved'; badge.className = 'save-badge is-saved'; }
    });
  }

  function insertIntoJournal(text) {
    var key = state.journalDate || D.todayKey();
    var area = $('#journal-editor');
    if (area) {
      var prefix = area.value && !area.value.endsWith('\n') ? '' : '';
      area.value = area.value + prefix + text;
      saveJournalContent(key, area.value, $('#journal-save-badge'));
      var w = $('#journal-words');
      if (w) w.textContent = plural(words(area.value), 'word');
      area.focus();
      area.selectionStart = area.selectionEnd = area.value.length;
      return;
    }
    var existing = journalEntry(key);
    var next = (existing ? existing.content : '') + text;
    saveJournalContent(key, next);
    render();
  }

  function toggleZen() {
    state.zen = !state.zen;
    document.body.classList.toggle('zen', state.zen);
    render();
  }

  /* ==================================================================
     16. NOTES (CLEAN MASONRY BOARD)
     ================================================================== */
  function renderNotes() {
    var view = $('#view');
    clear(view);
    if (state.settings.enableNotes === false) {
      view.appendChild(emptyState('empty-notes', 'Notes are turned off',
        'You can re-enable the Notes board anytime in Customize.',
        [h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: function () { navigate('settings'); } }, 'Open Customize')]));
      return;
    }

    var active = state.notes.filter(function (n) { return !n.archived && !n.trashed; });
    var archived = state.notes.filter(function (n) { return n.archived && !n.trashed; });
    var trashed = state.notes.filter(function (n) { return n.trashed; });
    var tags = allNoteTags();

    view.appendChild(h('header', { class: 'page-head' },
      h('div', null,
        h('h2', { class: 'page-greet', text: 'Notes' }),
        h('p', { class: 'page-date', text: plural(active.length, 'note') + ' saved offline' })
      ),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { openNoteModal(null); } }, icon('plus'), 'New Note')
    ));

    var tagBar = h('div', { class: 'tagbar', role: 'tablist' });
    function addTagPill(id, label, count) {
      tagBar.appendChild(h('button', {
        class: 'tag-pill' + (state.noteTag === id ? ' is-active' : ''),
        type: 'button',
        onclick: function () { state.noteTag = id; render(); }
      }, label, count !== undefined ? h('span', { class: 'tag-n', text: String(count) }) : null));
    }
    addTagPill('all', 'All', active.length);
    Object.keys(tags).sort().forEach(function (tag) { addTagPill(tag, '#' + tag, tags[tag]); });
    if (archived.length) addTagPill('archived', 'Archived', archived.length);
    if (trashed.length) addTagPill('trash', 'Trash', trashed.length);

    var filterInput = h('input', {
      class: 'input notes-filter',
      type: 'search',
      placeholder: 'Filter notes…',
      value: state.noteQuery,
      'aria-label': 'Filter notes'
    });
    filterInput.addEventListener('input', function () {
      state.noteQuery = filterInput.value;
      renderNotesGrid();
    });

    view.appendChild(h('div', { class: 'notes-toolbar' }, tagBar, filterInput));
    view.appendChild(h('div', { id: 'notes-grid-host' }));
    renderNotesGrid();
  }

  function filteredNotes() {
    var q = state.noteQuery.trim().toLowerCase();
    var list;
    if (state.noteTag === 'archived') {
      list = state.notes.filter(function (n) { return n.archived && !n.trashed; });
    } else if (state.noteTag === 'trash') {
      list = state.notes.filter(function (n) { return n.trashed; });
    } else {
      list = state.notes.filter(function (n) { return !n.archived && !n.trashed; });
      if (state.noteTag !== 'all') {
        list = list.filter(function (n) { return noteTags(n).indexOf(state.noteTag) !== -1; });
      }
    }
    if (q) {
      list = list.filter(function (n) {
        return String(n.title || '').toLowerCase().indexOf(q) !== -1 ||
               String(n.body || '').toLowerCase().indexOf(q) !== -1 ||
               noteTags(n).some(function (t) { return t.indexOf(q) !== -1; });
      });
    }
    return list.sort(function (a, b) {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
    });
  }

  function renderNotesGrid() {
    var host = $('#notes-grid-host');
    if (!host) return;
    clear(host);

    if (state.noteTag === 'trash') {
      var trashed = filteredNotes();
      if (trashed.length) {
        host.appendChild(h('div', { style: { display: 'flex', 'justify-content': 'flex-end', 'margin-bottom': '12px' } },
          h('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', onclick: emptyTrash }, 'Empty Trash')
        ));
      }
    }

    var notes = filteredNotes();
    if (!notes.length) {
      host.appendChild(emptyState('empty-notes',
        state.noteQuery ? 'No matching notes' : 'No notes here yet',
        state.noteQuery ? 'Try a different filter or clear the search box.' : 'Tap “New Note” to capture an idea, checklist, or snippet.',
        !state.noteQuery && state.noteTag !== 'trash'
          ? [h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: function () { openNoteModal(null); } }, icon('plus'), 'New Note')]
          : []));
      return;
    }

    var grid = h('div', { class: 'masonry' });
    notes.forEach(function (note) { grid.appendChild(noteCard(note)); });
    host.appendChild(grid);
  }

  function noteCard(note) {
    var color = note.color && note.color !== 'default' ? ' accent-' + note.color : '';
    var titleText = note.title && note.title.trim() ? note.title.trim() : '';
    var bodyText = note.body || '';
    var previewLines = bodyText.split('\n').slice(0, 7).join('\n');

    var foot = h('div', { class: 'note-card-foot' });
    if (note.pinned) foot.appendChild(h('span', { class: 'pill pill-accent' }, icon('pin', 'icon-sm'), 'Pinned'));
    noteTags(note).slice(0, 3).forEach(function (tag) {
      foot.appendChild(h('span', { class: 'pill' }, '#' + tag));
    });
    foot.appendChild(h('span', { class: 'note-time', text: relTime(note.updatedAt || note.createdAt) }));

    return h('article', {
      class: 'note-card' + color + (note.archived ? ' is-archived' : ''),
      tabindex: '0',
      role: 'button',
      'aria-label': (titleText || 'Untitled note'),
      onclick: function () { openNoteModal(note.id); },
      onkeydown: function (event) {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openNoteModal(note.id); }
      }
    },
      titleText ? h('h3', { class: 'note-card-title', text: titleText }) : null,
      h('p', { class: 'note-card-body', text: previewLines || 'Empty note' }),
      foot
    );
  }

  /* ==================================================================
     17. SEARCH VIEW
     ================================================================== */
  function renderSearch() {
    var view = $('#view');
    clear(view);

    var field = h('input', {
      class: 'input',
      id: 'search-input',
      type: 'search',
      value: state.searchQuery,
      placeholder: 'Search reminders, notes, and journal…',
      'aria-label': 'Search all items'
    });
    var results = h('div', { id: 'search-results' });
    field.addEventListener('input', function () {
      state.searchQuery = field.value;
      renderSearchResults(results);
    });

    view.appendChild(h('header', { class: 'page-head' },
      h('div', null,
        h('h2', { class: 'page-greet', text: 'Search' }),
        h('p', { class: 'page-date', text: 'Instant local search across all your notes, reminders, and journal' })
      )
    ));
    view.appendChild(h('div', { class: 'search-field' },
      icon('search'),
      field,
      state.searchQuery ? h('button', {
        class: 'icon-btn icon-btn-quiet', type: 'button', 'aria-label': 'Clear search',
        onclick: function () { state.searchQuery = ''; field.value = ''; renderSearchResults(results); field.focus(); }
      }, icon('x')) : null
    ));
    view.appendChild(results);
    renderSearchResults(results);
  }

  function snippetAround(text, q) {
    var raw = String(text || '');
    var idx = raw.toLowerCase().indexOf(q);
    if (idx === -1) return raw.slice(0, 140);
    var start = Math.max(0, idx - 46);
    var end = Math.min(raw.length, idx + q.length + 90);
    return (start > 0 ? '…' : '') + raw.slice(start, end) + (end < raw.length ? '…' : '');
  }

  function renderSearchResults(container) {
    clear(container);
    var q = state.searchQuery.trim().toLowerCase();
    if (!q) {
      container.appendChild(emptyState('art-empty-search'.replace('art-', ''), 'Type a word or #tag to search',
        'Matches titles, notes, tags, and journal entries on this device.'));
      return;
    }

    var pings = state.pings.filter(function (p) {
      return String(p.title || '').toLowerCase().indexOf(q) !== -1 ||
             String(p.notes || '').toLowerCase().indexOf(q) !== -1 ||
             (p.tags || []).some(function (t) { return t.indexOf(q) !== -1; });
    });
    var notes = state.notes.filter(function (n) {
      return !n.trashed && (
        String(n.title || '').toLowerCase().indexOf(q) !== -1 ||
        String(n.body || '').toLowerCase().indexOf(q) !== -1 ||
        noteTags(n).some(function (t) { return t.indexOf(q) !== -1; })
      );
    });
    var entries = state.journal.filter(function (j) {
      return String(j.content || '').toLowerCase().indexOf(q) !== -1 ||
             String(j.date || '').indexOf(q) !== -1;
    }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });

    if (!pings.length && !notes.length && !entries.length) {
      container.appendChild(emptyState('empty-search', 'No matches for “' + state.searchQuery + '”',
        'Try a shorter word or check Spelling.'));
      return;
    }

    if (pings.length) {
      var group = h('section', { class: 'card card-pad result-group' },
        h('div', { class: 'card-head' },
          h('h3', { class: 'card-title', text: 'Reminders' }),
          h('span', { class: 'badge-count', text: String(pings.length) })
        )
      );
      pings.forEach(function (ping) {
        group.appendChild(h('button', {
          class: 'result-item', type: 'button',
          onclick: function () { openPingModal(ping.id); }
        },
          h('span', { class: 'result-item-title' }, highlight(ping.title, q)),
          ping.notes ? h('span', { class: 'result-item-snippet' }, highlight(snippetAround(ping.notes, q), q)) : null,
          h('span', { class: 'result-item-meta' },
            h('span', { class: 'mono', text: fmtDateShort(ping.dueDate) + ' · ' + fmtTime(ping.dueTime) }),
            ping.completed ? h('span', { class: 'pill pill-done', text: 'Done' }) : null
          )
        ));
      });
      container.appendChild(group);
    }

    if (notes.length) {
      var nGroup = h('section', { class: 'card card-pad result-group' },
        h('div', { class: 'card-head' },
          h('h3', { class: 'card-title', text: 'Notes' }),
          h('span', { class: 'badge-count', text: String(notes.length) })
        )
      );
      notes.forEach(function (note) {
        nGroup.appendChild(h('button', {
          class: 'result-item', type: 'button',
          onclick: function () { openNoteModal(note.id); }
        },
          h('span', { class: 'result-item-title' }, highlight(note.title || 'Untitled note', q)),
          note.body ? h('span', { class: 'result-item-snippet' }, highlight(snippetAround(note.body, q), q)) : null
        ));
      });
      container.appendChild(nGroup);
    }

    if (entries.length) {
      var jGroup = h('section', { class: 'card card-pad result-group' },
        h('div', { class: 'card-head' },
          h('h3', { class: 'card-title', text: 'Journal' }),
          h('span', { class: 'badge-count', text: String(entries.length) })
        )
      );
      entries.forEach(function (entry) {
        jGroup.appendChild(h('button', {
          class: 'result-item', type: 'button',
          onclick: function () { state.journalDate = entry.date; navigate('journal'); }
        },
          h('span', { class: 'result-item-title', text: fmtDateFull(entry.date) }),
          h('span', { class: 'result-item-snippet' }, highlight(snippetAround(entry.content, q), q))
        ));
      });
      container.appendChild(jGroup);
    }
  }

  /* ==================================================================
     18. CUSTOMIZE & SETTINGS VIEW
     ================================================================== */
  function settingRow(title, desc, control) {
    return h('div', { class: 'set-row' },
      h('div', { class: 'set-info' },
        h('p', { class: 'set-name', text: title }),
        desc ? h('p', { class: 'set-desc', text: desc }) : null
      ),
      h('div', { class: 'set-actions' }, control)
    );
  }

  function segmented(options, current, onChange) {
    return h('div', { class: 'seg', role: 'group' },
      options.map(function (opt) {
        var active = opt.value === current;
        return h('button', {
          class: 'seg-btn' + (active ? ' is-active' : ''),
          type: 'button',
          'aria-pressed': active ? 'true' : 'false',
          onclick: function () { onChange(opt.value); }
        }, opt.label);
      })
    );
  }

  function toggleSwitch(checked, onChange, label) {
    var button = h('button', {
      class: 'switch' + (checked ? ' is-on' : ''),
      type: 'button',
      role: 'switch',
      'aria-checked': checked ? 'true' : 'false',
      'aria-label': label
    });
    button.addEventListener('click', function () {
      var next = !button.classList.contains('is-on');
      button.classList.toggle('is-on', next);
      button.setAttribute('aria-checked', next ? 'true' : 'false');
      onChange(next);
    });
    return button;
  }

  function renderSettings() {
    var view = $('#view');
    clear(view);

    view.appendChild(h('header', { class: 'page-head' },
      h('div', null,
        h('h2', { class: 'page-greet', text: 'Customize & Settings' }),
        h('p', { class: 'page-date', text: 'Personalize your layout, colors, sounds, and offline backups' })
      ),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: resetCustomizationToOriginal },
        icon('refresh'), 'Reset to Original Style')
    ));

    var grid = h('div', { class: 'settings-grid' });

    /* ---- 0. Quick Style Presets ---- */
    var presetGrid = h('div', { class: 'preset-grid' });
    Object.keys(PRESETS).forEach(function (key) {
      var p = PRESETS[key];
      presetGrid.appendChild(h('button', {
        class: 'preset-card' + (state.settings.activePreset === key ? ' is-active' : ''),
        type: 'button',
        onclick: function () { applyPreset(key, false); }
      },
        h('span', { class: 'preset-title', text: p.label }),
        h('span', { class: 'preset-desc', text: p.desc })
      ));
    });

    grid.appendChild(h('section', { class: 'card card-pad' },
      h('div', { class: 'card-head' },
        h('h3', { class: 'card-title', text: 'Quick Style Presets' }),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: openPersonalizeModal }, 'Open Setup Wizard')
      ),
      presetGrid
    ));

    /* ---- 1. Personal Identity & Startup ---- */
    var nameInput = h('input', {
      class: 'input', type: 'text', placeholder: 'Your name (optional)',
      value: state.settings.userName || '', style: { width: '210px' }
    });
    nameInput.addEventListener('change', function () {
      state.settings.userName = nameInput.value.trim();
      persistSettings();
      toast({ title: 'Greeting updated', tone: 'done' });
    });

    var wsInput = h('input', {
      class: 'input', type: 'text', placeholder: 'Pingmote',
      value: state.settings.workspaceName || 'Pingmote', style: { width: '210px' }
    });
    wsInput.addEventListener('change', function () {
      state.settings.workspaceName = wsInput.value.trim() || 'Pingmote';
      persistSettings();
      toast({ title: 'Workspace name updated', tone: 'done' });
    });

    var tagInput = h('input', {
      class: 'input', type: 'text', placeholder: 'Default: today’s full date',
      value: state.settings.tagline || '', style: { width: '240px' }
    });
    tagInput.addEventListener('change', function () {
      state.settings.tagline = tagInput.value.trim();
      persistSettings();
      toast({ title: 'Subtitle updated', tone: 'done' });
    });

    var startSelect = h('select', { class: 'input select', style: { width: '170px' } },
      [
        { value: 'today', label: 'Today (Hub)' },
        { value: 'pings', label: 'Reminders' },
        { value: 'journal', label: 'Journal' },
        { value: 'notes', label: 'Notes' }
      ].map(function (opt) {
        var o = h('option', { value: opt.value, text: opt.label });
        if ((state.settings.startView || 'today') === opt.value) o.selected = true;
        return o;
      })
    );
    startSelect.addEventListener('change', function () {
      state.settings.startView = startSelect.value;
      persistSettings();
      toast({ title: 'Default start view saved', tone: 'done' });
    });

    grid.appendChild(h('section', { class: 'card card-pad' },
      h('div', { class: 'card-head' }, h('h3', { class: 'card-title', text: 'Personal Identity & Startup' })),
      settingRow('Your Name', 'Personalizes the morning, afternoon, and evening greeting.', nameInput),
      settingRow('Workspace Title', 'Shown in the sidebar and about card.', wsInput),
      settingRow('Custom Daily Subtitle', 'Shown below your greeting on Today (leave blank for today’s date).', tagInput),
      settingRow('Start View on Launch', 'Which screen opens first when you launch Pingmote.', startSelect)
    ));

    /* ---- 2. Appearance & Paper Texture ---- */
    var ACCENTS = [
      { id: 'emerald', hex: '#059669', label: 'Calm Green (Default)' },
      { id: 'blue', hex: '#2563EB', label: 'Ocean Blue' },
      { id: 'violet', hex: '#7C3AED', label: 'Royal Violet' },
      { id: 'rose', hex: '#E11D48', label: 'Crimson Rose' },
      { id: 'orange', hex: '#FF5500', label: 'Signal Orange' }
    ];
    var accentRow = h('div', { class: 'accent-swatches' });
    ACCENTS.forEach(function (acc) {
      accentRow.appendChild(h('button', {
        class: 'accent-dot' + ((state.settings.accent || 'emerald') === acc.id ? ' is-active' : ''),
        type: 'button',
        title: acc.label,
        'aria-label': acc.label,
        style: { background: acc.hex },
        onclick: function () {
          state.settings.accent = acc.id;
          state.settings.activePreset = '';
          persistSettings();
          render();
        }
      }));
    });

    grid.appendChild(h('section', { class: 'card card-pad' },
      h('div', { class: 'card-head' }, h('h3', { class: 'card-title', text: 'Appearance & Typography' })),
      settingRow('Colour Theme', 'Warm luxury off-white paper light mode or low-glare dark mode.',
        segmented([
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
          { value: 'system', label: 'System' }
        ], state.settings.theme, function (val) { state.settings.theme = val; persistSettings(); render(); })),
      settingRow('Accent Colour', 'Highlights buttons, active tabs, and focus rings.', accentRow),
      settingRow('Paper Pattern', 'Subtle stationery grain combined with dots, lined sheet, or clean paper.',
        segmented([
          { value: 'dots', label: 'Dot Grid' },
          { value: 'solid', label: 'Clean Paper' },
          { value: 'lines', label: 'Ruled Lines' }
        ], state.settings.bgPattern || 'dots', function (val) { state.settings.bgPattern = val; state.settings.activePreset = ''; persistSettings(); render(); })),
      settingRow('Writing Font', 'Font used inside your journal and notes.',
        segmented([
          { value: 'sans', label: 'Clean Sans' },
          { value: 'serif', label: 'Editorial Serif' },
          { value: 'mono', label: 'Monospace' }
        ], state.settings.fontStyle || 'sans', function (val) { state.settings.fontStyle = val; state.settings.activePreset = ''; persistSettings(); render(); })),
      settingRow('Spacing Density', 'Adjust padding and card breathing room.',
        segmented([
          { value: 'compact', label: 'Compact' },
          { value: 'comfortable', label: 'Comfortable' },
          { value: 'spacious', label: 'Spacious' }
        ], state.settings.density || 'comfortable', function (val) { state.settings.density = val; state.settings.activePreset = ''; persistSettings(); render(); })),
      settingRow('Corner Style', 'Choose crisp, balanced, or soft rounded cards.',
        segmented([
          { value: 'sharp', label: 'Crisp' },
          { value: 'balanced', label: 'Balanced' },
          { value: 'soft', label: 'Soft' }
        ], state.settings.radiusStyle || 'balanced', function (val) { state.settings.radiusStyle = val; state.settings.activePreset = ''; persistSettings(); render(); }))
    ));

    /* ---- 3. Layout & Widgets ---- */
    grid.appendChild(h('section', { class: 'card card-pad' },
      h('div', { class: 'card-head' }, h('h3', { class: 'card-title', text: 'Layout & Visible Sections' })),
      settingRow('Summary Counters on Today', 'Show the 4 compact progress counters at the top of Today.',
        toggleSwitch(state.settings.showMetrics !== false, function (val) {
          state.settings.showMetrics = val;
          state.settings.activePreset = '';
          persistSettings();
        }, 'Toggle summary counters')),
      settingRow('Daily Streak Badge', 'Show consecutive days of completed tasks or journal entries.',
        toggleSwitch(state.settings.showStreak !== false, function (val) {
          state.settings.showStreak = val;
          state.settings.activePreset = '';
          persistSettings();
        }, 'Toggle streak badge')),
      settingRow('Today’s Journal Preview Card', 'Show a quick preview of today’s journal on the Today screen.',
        toggleSwitch(state.settings.showTodayJournal !== false, function (val) {
          state.settings.showTodayJournal = val;
          state.settings.activePreset = '';
          persistSettings();
        }, 'Toggle Today journal card')),
      settingRow('Pinned Notes Card on Today', 'Keep your pinned notes visible on the Today screen.',
        toggleSwitch(state.settings.showTodayNotes !== false, function (val) {
          state.settings.showTodayNotes = val;
          state.settings.activePreset = '';
          persistSettings();
        }, 'Toggle Today pinned notes')),
      settingRow('Enable Journal Tool', 'Include the Daily Journal in your workspace navigation.',
        toggleSwitch(state.settings.enableJournal !== false, function (val) {
          state.settings.enableJournal = val;
          state.settings.activePreset = '';
          persistSettings();
          render();
        }, 'Enable Journal')),
      settingRow('Enable Notes Board', 'Include the Notes board in your workspace navigation.',
        toggleSwitch(state.settings.enableNotes !== false, function (val) {
          state.settings.enableNotes = val;
          state.settings.activePreset = '';
          persistSettings();
          render();
        }, 'Enable Notes')),
      settingRow('Keyboard Shortcut Keycaps', 'Display single-key shortcut badges (T, R, J, N) on desktop.',
        toggleSwitch(state.settings.showShortcuts !== false, function (val) {
          state.settings.showShortcuts = val;
          state.settings.activePreset = '';
          persistSettings();
        }, 'Show shortcut badges'))
    ));

    /* ---- 4. Reminders & Sound ---- */
    var perm = ('Notification' in window) ? Notification.permission : 'unsupported';
    var diagText = perm === 'granted'
      ? 'Desktop & mobile notifications are enabled. Reminders alert even when this tab is in the background.'
      : (perm === 'denied'
        ? 'Notifications are blocked in your browser’s site permissions. In-app banners and chimes still work.'
        : (perm === 'unsupported'
          ? 'This browser does not support system notifications. In-app alerts still work.'
          : 'Notifications are not enabled yet. Click “Enable Notifications” to receive background alerts.'));

    var leadSelect = h('select', { class: 'input select', style: { width: '165px' } },
      [
        { value: 15, label: 'In 15 minutes' },
        { value: 30, label: 'In 30 minutes' },
        { value: 60, label: 'In 1 hour' },
        { value: 180, label: 'In 3 hours' }
      ].map(function (opt) {
        var o = h('option', { value: opt.value, text: opt.label });
        if ((state.settings.defaultLeadMinutes || 60) === opt.value) o.selected = true;
        return o;
      })
    );
    leadSelect.addEventListener('change', function () {
      state.settings.defaultLeadMinutes = parseInt(leadSelect.value, 10) || 60;
      persistSettings();
    });

    grid.appendChild(h('section', { class: 'card card-pad' },
      h('div', { class: 'card-head' }, h('h3', { class: 'card-title', text: 'Reminders & Sound' })),
      h('div', { class: 'diag ' + (perm === 'granted' ? 'is-ok' : 'is-warn'), style: { 'margin-bottom': '10px' } },
        icon('bell'),
        h('span', { style: { flex: '1' }, text: diagText }),
        perm === 'default' ? h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: requestNotifications }, 'Enable') : null
      ),
      settingRow('Default Reminder Time', 'Used when you add a reminder without picking a specific time.', leadSelect),
      settingRow('Time Format', 'Choose 12-hour AM/PM or 24-hour clock.',
        segmented([
          { value: '12h', label: '12-hour' },
          { value: '24h', label: '24-hour' }
        ], state.settings.timeFormat || '12h', function (val) { state.settings.timeFormat = val; persistSettings(); render(); })),
      settingRow('Chime Sound', 'Synthesized locally via Web Audio — zero external sound files.',
        [
          segmented([
            { value: 'gentle', label: 'Gentle' },
            { value: 'marimba', label: 'Marimba' },
            { value: 'urgent', label: 'Crisp' },
            { value: 'tick', label: 'Tick' }
          ], state.settings.sound, function (val) { state.settings.sound = val; persistSettings(); Sound.play(val); }),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { Sound.play(); } }, icon('volume', 'icon-sm'), 'Test')
        ]),
      settingRow('Mute Sounds', 'Silence chimes while keeping visual banners.',
        toggleSwitch(state.settings.muted, function (val) { state.settings.muted = val; persistSettings(); }, 'Mute sounds'))
    ));

    /* ---- 5. Install App (PWA) & Offline Backups ---- */
    var installStatus = state.isStandalone
      ? 'Pingmote is installed and running as a standalone app.'
      : (state.deferredInstallPrompt
        ? 'Ready to install on this device for instant offline launch.'
        : 'Use your browser menu → “Install App” or “Add to Home Screen” anytime.');

    grid.appendChild(h('section', { class: 'card card-pad' },
      h('div', { class: 'card-head' }, h('h3', { class: 'card-title', text: 'Install App & Offline Data' })),
      settingRow('Install as App (PWA)', installStatus,
        state.isStandalone
          ? h('span', { class: 'pill pill-done', text: 'Installed' })
          : h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: triggerPWAInstall }, icon('install', 'icon-sm'), 'Install Pingmote')),
      settingRow('Local Storage',
        (state.dbMode === 'indexeddb' ? 'IndexedDB' : 'localStorage') + ' · ' + fmtBytes(state.storage.usage) + ' used on this device',
        [
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: handleExportJSON }, icon('download', 'icon-sm'), 'Backup JSON'),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { $('#file-input').click(); } }, icon('upload', 'icon-sm'), 'Restore JSON'),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: handleExportMarkdown }, icon('journal', 'icon-sm'), 'Export Journal .md')
        ]),
      settingRow('Erase All Data', 'Deletes all local reminders, notes, and journal entries.',
        h('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', onclick: handleFactoryReset }, icon('trash', 'icon-sm'), 'Reset Everything'))
    ));

    /* ---- 6. About ---- */
    var wsTitle = (state.settings.workspaceName || 'Pingmote').trim() || 'Pingmote';
    var aboutMark = h('span', { class: 'about-mark' });
    aboutMark.innerHTML = BRAND_SVG;
    grid.appendChild(h('section', { class: 'card card-pad' },
      h('div', { class: 'about-block' },
        aboutMark,
        h('p', { class: 'about-name', text: wsTitle }),
        h('p', { class: 'about-sig', text: 'Calm, customizable offline-first notes, reminders & daily journal.' }),
        h('p', { class: 'about-meta', text: '100% local · Zero tracking · Zero accounts' })
      )
    ));

    view.appendChild(grid);
  }

  /* ==================================================================
     19. CAPTURE HANDLER & PING ACTIONS
     ================================================================== */
  function defaultSchedule() {
    var lead = state.settings.defaultLeadMinutes || 60;
    var due = new Date(Date.now() + lead * 60 * 1000);
    return {
      dueDate: D.dateKey(due),
      dueTime: D.pad2(due.getHours()) + ':' + D.pad2(due.getMinutes())
    };
  }

  function handleCapture() {
    var field = $('#capture-input');
    if (!field) return;
    var raw = field.value.trim();
    if (!raw) {
      if (state.captureMode === 'ping') openPingModal(null);
      else if (state.captureMode === 'note') openNoteModal(null);
      else { state.journalDate = D.todayKey(); navigate('journal'); }
      return;
    }

    if (state.captureMode === 'ping') {
      var parsed = parseCapture(raw);
      if (!parsed.title) return;
      var due = parsed.dueDate && parsed.dueTime
        ? { dueDate: parsed.dueDate, dueTime: parsed.dueTime }
        : (state.captureSchedule || defaultSchedule());
      var prio = state.captureImportant ? 'high' : parsed.priority;
      var ping = {
        id: DB.uid('ping'),
        title: parsed.title,
        notes: '',
        dueDate: due.dueDate,
        dueTime: due.dueTime,
        priority: prio,
        recurrence: 'none',
        completed: false,
        completedAt: null,
        notified: false,
        missed: false,
        history: [],
        tags: parsed.tags,
        createdAt: new Date().toISOString()
      };
      state.pings.push(ping);
      field.value = '';
      state.captureSchedule = null;
      state.captureImportant = false;
      DB.save('pings', ping).then(function () {
        refreshStorage();
        render();
        toast({
          title: 'Reminder scheduled',
          text: fmtDateShort(ping.dueDate) + ' at ' + fmtTime(ping.dueTime),
          tone: 'done',
          actionLabel: 'Edit',
          onAction: function () { openPingModal(ping.id); }
        });
      });
      return;
    }

    if (state.captureMode === 'note') {
      var tags = [];
      var body = raw.replace(/(^|\s)#([\w-]+)/g, function (match, lead, tag) {
        var clean = slugTag(tag);
        if (clean && tags.indexOf(clean) === -1) tags.push(clean);
        return ' ';
      }).replace(/\s+/g, ' ').trim();
      var lines = body.split('\n');
      var title = lines.length > 1 ? lines[0].slice(0, 80) : (body.length > 56 ? body.slice(0, 56).replace(/\s+\S*$/, '') + '…' : body);
      var note = {
        id: DB.uid('note'),
        title: title,
        body: body,
        tags: tags,
        color: 'default',
        pinned: false,
        archived: false,
        trashed: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      state.notes.push(note);
      field.value = '';
      DB.save('notes', note).then(function () {
        refreshStorage();
        render();
        toast({
          title: 'Note saved',
          text: note.title,
          tone: 'done',
          actionLabel: 'Open',
          onAction: function () { openNoteModal(note.id); }
        });
      });
      return;
    }

    if (state.captureMode === 'journal') {
      var today = D.todayKey();
      var existing = journalEntry(today);
      var next = (existing && existing.content ? existing.content + '\n\n' : '') + raw;
      field.value = '';
      saveJournalContent(today, next);
      render();
      toast({
        title: 'Added to today’s journal',
        tone: 'done',
        actionLabel: 'Open',
        onAction: function () { state.journalDate = today; navigate('journal'); }
      });
    }
  }

  function findPing(id) {
    for (var i = 0; i < state.pings.length; i++) {
      if (state.pings[i].id === id) return state.pings[i];
    }
    return null;
  }

  function completePing(id) {
    var ping = findPing(id);
    if (!ping) return;
    var snapshot = JSON.parse(JSON.stringify(ping));
    var nowIso = new Date().toISOString();
    var today = D.todayKey();

    if (ping.recurrence && ping.recurrence !== 'none') {
      var nextDate = nextOccurrence(ping);
      ping.history = Array.isArray(ping.history) ? ping.history : [];
      ping.history.unshift({ at: nowIso, date: today, dueDate: ping.dueDate });
      ping.dueDate = nextDate ? D.dateKey(nextDate) : ping.dueDate;
      ping.notified = false;
      ping.missed = false;
      Sound.play('tick');
      DB.save('pings', ping).then(function () {
        refreshStorage();
        dismissPingAlert(id);
        render();
        toast({
          title: 'Done! Next reminder set for ' + fmtDateShort(ping.dueDate),
          text: ping.title,
          tone: 'done',
          actionLabel: 'Undo',
          onAction: function () { restorePingSnapshot(snapshot); }
        });
      });
      return;
    }

    ping.completed = true;
    ping.completedAt = nowIso;
    ping.missed = false;
    Sound.play('tick');
    DB.save('pings', ping).then(function () {
      refreshStorage();
      dismissPingAlert(id);
      render();
      toast({
        title: 'Completed',
        text: ping.title,
        tone: 'done',
        actionLabel: 'Undo',
        onAction: function () { restorePingSnapshot(snapshot); }
      });
    });
  }

  function restorePingSnapshot(snapshot) {
    var idx = -1;
    for (var i = 0; i < state.pings.length; i++) {
      if (state.pings[i].id === snapshot.id) { idx = i; break; }
    }
    if (idx >= 0) state.pings[idx] = snapshot;
    else state.pings.push(snapshot);
    DB.save('pings', snapshot).then(function () { refreshStorage(); render(); });
  }

  function reopenPing(id) {
    var ping = findPing(id);
    if (!ping) return;
    ping.completed = false;
    ping.completedAt = null;
    ping.notified = false;
    ping.missed = false;
    DB.save('pings', ping).then(function () { refreshStorage(); render(); });
  }

  function acknowledgeMissed(id) {
    var ping = findPing(id);
    if (!ping) return;
    ping.missed = false;
    DB.save('pings', ping).then(function () { render(); });
  }

  function snoozePing(id, minutes, tomorrowMorning) {
    var ping = findPing(id);
    if (!ping) return;
    var next;
    if (tomorrowMorning) {
      next = D.addDays(new Date(), 1);
      next.setHours(9, 0, 0, 0);
    } else {
      next = new Date(Date.now() + (minutes || 15) * 60000);
    }
    ping.dueDate = D.dateKey(next);
    ping.dueTime = D.pad2(next.getHours()) + ':' + D.pad2(next.getMinutes());
    ping.notified = false;
    ping.missed = false;
    DB.save('pings', ping).then(function () {
      refreshStorage();
      dismissPingAlert(id);
      render();
      toast({
        title: 'Snoozed until ' + fmtDateShort(ping.dueDate) + ' at ' + fmtTime(ping.dueTime),
        text: ping.title
      });
    });
  }

  function clearCompletedPings() {
    var done = state.pings.filter(function (p) { return p.completed; });
    if (!done.length) return;
    confirmDialog({
      title: 'Clear ' + plural(done.length, 'completed reminder') + '?',
      text: 'This permanently deletes your completed one-time reminders.',
      confirmLabel: 'Clear',
      danger: true
    }).then(function (choice) {
      if (choice !== 'confirm') return;
      state.pings = state.pings.filter(function (p) { return !p.completed; });
      DB.replaceAll('pings', state.pings).then(function () {
        refreshStorage();
        render();
        toast({ title: 'Completed reminders cleared', tone: 'done' });
      });
    });
  }

  /* ==================================================================
     20. PING MODAL (CREATE / EDIT)
     ================================================================== */
  var editingPingId = null;
  var modalPriority = 'medium';

  function setModalPriority(value) {
    modalPriority = value || 'medium';
    $$('#ping-priority .seg-btn').forEach(function (btn) {
      var active = btn.getAttribute('data-priority') === modalPriority;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function applyQuickTime(code) {
    var date = new Date();
    if (code === '+30m') date = new Date(Date.now() + 30 * 60000);
    else if (code === '+1h') date = new Date(Date.now() + 60 * 60000);
    else if (code === 'tonight') date.setHours(20, 0, 0, 0);
    else if (code === 'tomorrow9') { date = D.addDays(date, 1); date.setHours(9, 0, 0, 0); }
    $('#ping-date').value = D.dateKey(date);
    $('#ping-time').value = D.pad2(date.getHours()) + ':' + D.pad2(date.getMinutes());
  }

  function openPingModal(id, prefill) {
    editingPingId = id || null;
    var ping = id ? findPing(id) : null;
    var titleEl = $('#ping-modal-title');
    var titleIn = $('#ping-title');
    var notesIn = $('#ping-notes');
    var dateIn = $('#ping-date');
    var timeIn = $('#ping-time');
    var recIn = $('#ping-recurrence');
    var tagsIn = $('#ping-tags');
    var delBtn = $('#ping-delete');
    var reopenBtn = $('#ping-reopen');
    var submitBtn = $('#ping-submit');
    var moreDetails = $('#ping-more');

    if (ping) {
      titleEl.textContent = 'Edit Reminder';
      titleIn.value = ping.title || '';
      notesIn.value = ping.notes || '';
      dateIn.value = ping.dueDate || D.todayKey();
      timeIn.value = ping.dueTime || '09:00';
      recIn.value = ping.recurrence || 'none';
      tagsIn.value = (ping.tags || []).join(', ');
      setModalPriority(ping.priority || 'medium');
      delBtn.hidden = false;
      reopenBtn.hidden = !ping.completed;
      submitBtn.textContent = 'Save Changes';
      if (moreDetails) {
        moreDetails.open = !!(ping.notes || (ping.tags && ping.tags.length) || (ping.recurrence && ping.recurrence !== 'none'));
      }
    } else {
      titleEl.textContent = 'New Reminder';
      var due = defaultSchedule();
      titleIn.value = (prefill && prefill.title) || '';
      notesIn.value = (prefill && prefill.notes) || '';
      dateIn.value = (prefill && prefill.dueDate) || due.dueDate;
      timeIn.value = (prefill && prefill.dueTime) || due.dueTime;
      recIn.value = 'none';
      tagsIn.value = (prefill && prefill.tags && prefill.tags.join(', ')) || '';
      setModalPriority((prefill && prefill.priority) || state.settings.defaultPriority || 'medium');
      delBtn.hidden = true;
      reopenBtn.hidden = true;
      submitBtn.textContent = 'Save Reminder';
      if (moreDetails) moreDetails.open = !!(prefill && prefill.notes);
    }
    openModal('modal-ping');
  }

  function handlePingFormSubmit(event) {
    event.preventDefault();
    var title = $('#ping-title').value.trim();
    if (!title) {
      toast({ title: 'Please enter a title', text: 'Tell Pingmote what to remind you about.' });
      $('#ping-title').focus();
      return;
    }
    var dueDate = $('#ping-date').value || D.todayKey();
    var dueTime = $('#ping-time').value || '09:00';
    var recurrence = $('#ping-recurrence').value || 'none';
    var notes = $('#ping-notes').value.trim();
    var tags = $('#ping-tags').value.split(',').map(slugTag).filter(Boolean);
    var anchorDay = D.keyToDate(dueDate).getDate();

    if (editingPingId) {
      var existing = findPing(editingPingId);
      if (existing) {
        var timeChanged = existing.dueDate !== dueDate || existing.dueTime !== dueTime;
        existing.title = title;
        existing.notes = notes;
        existing.dueDate = dueDate;
        existing.dueTime = dueTime;
        existing.priority = modalPriority;
        existing.recurrence = recurrence;
        existing.anchorDay = anchorDay;
        existing.tags = tags;
        if (timeChanged) { existing.notified = false; existing.missed = false; }
        DB.save('pings', existing).then(function () {
          refreshStorage();
          closeModal('modal-ping');
          render();
          toast({ title: 'Reminder updated', tone: 'done' });
        });
        return;
      }
    }

    var created = {
      id: DB.uid('ping'),
      title: title,
      notes: notes,
      dueDate: dueDate,
      dueTime: dueTime,
      priority: modalPriority,
      recurrence: recurrence,
      anchorDay: anchorDay,
      completed: false,
      completedAt: null,
      notified: false,
      missed: false,
      history: [],
      tags: tags,
      createdAt: new Date().toISOString()
    };
    state.pings.push(created);
    DB.save('pings', created).then(function () {
      refreshStorage();
      closeModal('modal-ping');
      render();
      toast({
        title: 'Reminder scheduled',
        text: fmtDateShort(created.dueDate) + ' at ' + fmtTime(created.dueTime),
        tone: 'done'
      });
    });
  }

  /* ==================================================================
     21. NOTE MODAL (CREATE / EDIT / CHECKLIST / ACTIONS)
     ================================================================== */
  var editingNoteId = null;
  var draftNote = null;
  var notePreviewMode = false;
  var noteSaveTimer = null;

  function findNote(id) {
    for (var i = 0; i < state.notes.length; i++) {
      if (state.notes[i].id === id) return state.notes[i];
    }
    return null;
  }

  function currentNote() {
    return editingNoteId ? findNote(editingNoteId) : draftNote;
  }

  function flushNoteSave() {
    if (noteSaveTimer) {
      clearTimeout(noteSaveTimer);
      noteSaveTimer = null;
      commitNoteSave(true);
    }
  }

  function commitNoteSave(silent) {
    var note = currentNote();
    if (!note) return;
    var title = $('#note-title').value;
    var body = $('#note-body').value;
    var tags = $('#note-tags').value.split(',').map(slugTag).filter(Boolean);

    if (!editingNoteId) {
      if (!title.trim() && !body.trim() && !tags.length) return;
      draftNote.title = title.trim();
      draftNote.body = body;
      draftNote.tags = tags;
      draftNote.updatedAt = new Date().toISOString();
      state.notes.push(draftNote);
      editingNoteId = draftNote.id;
      note = draftNote;
      draftNote = null;
    } else {
      note.title = title.trim();
      note.body = body;
      note.tags = tags;
      note.updatedAt = new Date().toISOString();
    }

    var badge = $('#note-save-badge');
    if (badge) { badge.textContent = 'Saving…'; badge.className = 'save-badge is-saving'; }
    DB.save('notes', note).then(function () {
      refreshStorage();
      if (badge) { badge.textContent = 'Saved locally'; badge.className = 'save-badge is-saved'; }
      if (!silent && state.view === 'notes') renderNotesGrid();
      if (!silent && state.view === 'today') render();
    });
  }

  function scheduleNoteSave() {
    if (noteSaveTimer) clearTimeout(noteSaveTimer);
    var badge = $('#note-save-badge');
    if (badge) { badge.textContent = 'Saving…'; badge.className = 'save-badge is-saving'; }
    noteSaveTimer = setTimeout(function () { noteSaveTimer = null; commitNoteSave(false); }, 250);
  }

  function setNoteColor(color) {
    var note = currentNote();
    if (!note) return;
    note.color = color || 'default';
    $$('#note-color .swatch').forEach(function (sw) {
      sw.classList.toggle('is-active', sw.getAttribute('data-color') === note.color);
    });
    scheduleNoteSave();
  }

  function syncNoteModalChrome(note) {
    var pinBtn = $('#note-pin');
    var trashBtn = $('#note-trash');
    var restoreBtn = $('#note-restore');
    var deleteBtn = $('#note-delete-forever');
    var archiveBtn = $('#note-archive');

    if (pinBtn) pinBtn.classList.toggle('is-active', !!note.pinned);
    if (trashBtn) trashBtn.hidden = !!note.trashed;
    if (restoreBtn) restoreBtn.hidden = !note.trashed;
    if (deleteBtn) deleteBtn.hidden = !note.trashed;
    if (archiveBtn) {
      archiveBtn.hidden = !!note.trashed;
      archiveBtn.textContent = note.archived ? 'Unarchive' : 'Archive';
    }
    $$('#note-color .swatch').forEach(function (sw) {
      sw.classList.toggle('is-active', sw.getAttribute('data-color') === (note.color || 'default'));
    });
  }

  function renderNotePreview() {
    var preview = $('#note-preview');
    var bodyArea = $('#note-body');
    var toggleBtn = $('#note-toggle-preview');
    if (!preview || !bodyArea) return;
    if (!notePreviewMode) {
      preview.hidden = true;
      bodyArea.hidden = false;
      if (toggleBtn) toggleBtn.textContent = 'Checklist View';
      return;
    }
    bodyArea.hidden = true;
    preview.hidden = false;
    if (toggleBtn) toggleBtn.textContent = 'Edit Text';
    clear(preview);

    var lines = bodyArea.value.split('\n');
    lines.forEach(function (line, lineIndex) {
      var match = line.match(/^(\s*[-*]\s*)\[( |x|X)\](?:\s(.*))?$/);
      if (match) {
        var checked = match[2].toLowerCase() === 'x';
        var box = h('button', {
          class: 'check' + (checked ? ' is-on' : ''),
          type: 'button',
          'aria-label': (checked ? 'Uncheck ' : 'Check ') + (match[3] || 'item')
        }, icon('check'));
        box.addEventListener('click', function () {
          var currentLines = bodyArea.value.split('\n');
          var cur = currentLines[lineIndex] || '';
          currentLines[lineIndex] = cur.replace(/\[( |x|X)\]/, checked ? '[ ]' : '[x]');
          bodyArea.value = currentLines.join('\n');
          scheduleNoteSave();
          renderNotePreview();
        });
        preview.appendChild(h('div', { class: 'checklist-item' + (checked ? ' is-checked' : '') },
          box,
          h('span', { class: 'cl-text', text: match[3] || '' })
        ));
      } else if (!line.trim()) {
        preview.appendChild(h('div', { style: { height: '10px' } }));
      } else {
        preview.appendChild(h('p', { text: line }));
      }
    });
  }

  function openNoteModal(id, prefill) {
    flushNoteSave();
    notePreviewMode = false;
    var note = id ? findNote(id) : null;
    if (note) {
      editingNoteId = note.id;
      draftNote = null;
    } else {
      editingNoteId = null;
      draftNote = {
        id: DB.uid('note'),
        title: (prefill && prefill.title) || '',
        body: (prefill && prefill.body) || '',
        tags: (prefill && prefill.tags) || [],
        color: 'default',
        pinned: false,
        archived: false,
        trashed: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      note = draftNote;
    }

    $('#note-modal-title').textContent = id ? 'Note' : 'New Note';
    $('#note-title').value = note.title || '';
    $('#note-body').value = note.body || '';
    $('#note-tags').value = noteTags(note).join(', ');
    var badge = $('#note-save-badge');
    if (badge) { badge.textContent = id ? 'Saved locally' : 'Ready'; badge.className = 'save-badge'; }
    syncNoteModalChrome(note);
    renderNotePreview();
    openModal('modal-note');
  }

  function ensurePersistedNote() {
    if (editingNoteId) return findNote(editingNoteId);
    if (!draftNote) return null;
    draftNote.title = $('#note-title').value.trim();
    draftNote.body = $('#note-body').value;
    draftNote.tags = $('#note-tags').value.split(',').map(slugTag).filter(Boolean);
    draftNote.updatedAt = new Date().toISOString();
    state.notes.push(draftNote);
    editingNoteId = draftNote.id;
    var saved = draftNote;
    draftNote = null;
    return saved;
  }

  function noteAction(action) {
    var note = ensurePersistedNote();
    if (!note) return;

    if (action === 'pin') {
      note.pinned = !note.pinned;
      syncNoteModalChrome(note);
      DB.save('notes', note).then(function () { render(); });
      return;
    }
    if (action === 'archive') {
      note.archived = !note.archived;
      if (note.archived) note.pinned = false;
      syncNoteModalChrome(note);
      DB.save('notes', note).then(function () {
        closeModal('modal-note');
        render();
        toast({ title: note.archived ? 'Note archived' : 'Note restored', tone: 'done' });
      });
      return;
    }
    if (action === 'trash') {
      note.trashed = true;
      note.pinned = false;
      DB.save('notes', note).then(function () {
        closeModal('modal-note');
        render();
        toast({
          title: 'Moved to trash',
          actionLabel: 'Undo',
          onAction: function () {
            note.trashed = false;
            DB.save('notes', note).then(render);
          }
        });
      });
      return;
    }
    if (action === 'restore') {
      note.trashed = false;
      note.archived = false;
      DB.save('notes', note).then(function () {
        closeModal('modal-note');
        render();
        toast({ title: 'Note restored', tone: 'done' });
      });
      return;
    }
    if (action === 'delete') {
      confirmDialog({
        title: 'Delete forever?',
        text: 'This note will be permanently deleted from this device.',
        confirmLabel: 'Delete',
        danger: true
      }).then(function (choice) {
        if (choice !== 'confirm') return;
        state.notes = state.notes.filter(function (n) { return n.id !== note.id; });
        DB.remove('notes', note.id).then(function () {
          refreshStorage();
          closeModal('modal-note');
          render();
          toast({ title: 'Note deleted' });
        });
      });
      return;
    }
    if (action === 'duplicate') {
      var copy = Object.assign({}, note, {
        id: DB.uid('note'),
        title: (note.title ? note.title + ' (copy)' : 'Untitled (copy)'),
        pinned: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      state.notes.push(copy);
      DB.save('notes', copy).then(function () {
        refreshStorage();
        render();
        toast({ title: 'Note duplicated', tone: 'done' });
      });
    }
  }

  function promoteNoteToPing(note) {
    flushNoteSave();
    var title = (note && note.title && note.title.trim()) ||
      ((note && note.body) ? note.body.trim().split('\n')[0].slice(0, 80) : '');
    var notes = (note && note.body) || '';
    var tags = note ? noteTags(note).slice() : [];
    closeModal('modal-note');
    openPingModal(null, { title: title, notes: notes, tags: tags });
  }

  function appendNoteToJournal(note) {
    flushNoteSave();
    var title = (note && note.title && note.title.trim()) || '';
    var body = (note && note.body && note.body.trim()) || '';
    if (!title && !body) {
      toast({ title: 'Note is empty', text: 'Write something first before sending to Journal.' });
      return;
    }
    var block = '\n\n' + (title ? title + '\n' : '') + body;
    closeModal('modal-note');
    state.journalDate = D.todayKey();
    saveJournalContent(D.todayKey(), (journalEntry(D.todayKey()) ? journalEntry(D.todayKey()).content : '') + block);
    navigate('journal');
    toast({ title: 'Sent to today’s journal', tone: 'done' });
  }

  function emptyTrash() {
    var count = state.notes.filter(function (n) { return n.trashed; }).length;
    if (!count) return;
    confirmDialog({
      title: 'Empty trash (' + plural(count, 'note') + ')?',
      text: 'This permanently deletes every note in Trash.',
      confirmLabel: 'Empty Trash',
      danger: true
    }).then(function (choice) {
      if (choice !== 'confirm') return;
      state.notes = state.notes.filter(function (n) { return !n.trashed; });
      DB.replaceAll('notes', state.notes).then(function () {
        refreshStorage();
        render();
        toast({ title: 'Trash emptied' });
      });
    });
  }

  /* ==================================================================
     22. EXPORT / IMPORT / FACTORY RESET
     ================================================================== */
  function downloadFile(filename, mime, text) {
    var blob = new Blob([text], { type: mime });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function handleExportJSON() {
    DB.exportBackup().then(function (payload) {
      var name = 'pingmote-backup-' + D.todayKey() + '.json';
      downloadFile(name, 'application/json;charset=utf-8', JSON.stringify(payload, null, 2));
      toast({
        title: 'Backup downloaded',
        text: plural(payload.data.pings.length, 'reminder') + ', ' +
              plural(payload.data.journal.length, 'entry', 'entries') + ', ' +
              plural(payload.data.notes.length, 'note'),
        tone: 'done'
      });
    });
  }

  function handleExportMarkdown() {
    DB.exportJournalMarkdown((state.settings.userName || '').trim()).then(function (md) {
      var name = 'pingmote-journal-' + D.todayKey() + '.md';
      downloadFile(name, 'text/markdown;charset=utf-8', md);
      toast({ title: 'Journal exported as Markdown', text: name, tone: 'done' });
    });
  }

  function handleImportFile(event) {
    var file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var parsed;
      try { parsed = JSON.parse(reader.result); }
      catch (err) {
        toast({ title: 'Import failed', text: 'File is not valid JSON: ' + err.message });
        return;
      }
      var check = DB.validateBackup(parsed);
      if (!check.ok) {
        toast({ title: 'Invalid backup', text: check.error });
        return;
      }
      var incoming = check.data;
      confirmDialog({
        title: 'Import backup',
        text: 'Found ' + plural(incoming.pings.length, 'reminder') + ', ' +
              plural(incoming.journal.length, 'journal entry', 'journal entries') + ', and ' +
              plural(incoming.notes.length, 'note') + '.',
        note: 'Merge keeps current items and updates matching IDs. Replace overwrites everything.',
        confirmLabel: 'Merge',
        secondaryLabel: 'Replace All'
      }).then(function (choice) {
        if (choice !== 'confirm' && choice !== 'secondary') return;
        var mode = choice === 'secondary' ? 'replace' : 'merge';
        DB.importBackup(incoming, mode).then(function (next) {
          state.pings = next.pings;
          state.journal = next.journal;
          state.notes = next.notes;
          state.settings = Object.assign({}, DEFAULT_SETTINGS, next.settings);
          applySettings();
          refreshStorage();
          render();
          toast({ title: mode === 'replace' ? 'Backup restored' : 'Backup merged', tone: 'done' });
        });
      });
    };
    reader.readAsText(file);
  }

  function handleFactoryReset() {
    confirmDialog({
      title: 'Erase all local data?',
      text: 'This deletes every reminder, journal entry, and note stored on this device. Download a backup first if you want to keep anything.',
      confirmLabel: 'Erase Everything',
      danger: true
    }).then(function (choice) {
      if (choice !== 'confirm') return;
      DB.reset(false).then(function () {
        state.pings = [];
        state.journal = [];
        state.notes = [];
        state.alertQueue = [];
        dismissPingAlert();
        state.settings = Object.assign({}, DEFAULT_SETTINGS, { seeded: false });
        applySettings();
        refreshStorage();
        navigate('today');
        toast({ title: 'All data erased' });
      });
    });
  }

  /* ==================================================================
     23. ALARM SCHEDULER & NOTIFICATIONS
     ================================================================== */
  var tickTimer = null;

  function requestNotifications() {
    if (!('Notification' in window)) {
      toast({ title: 'Not supported', text: 'This browser does not expose system notifications.' });
      return;
    }
    state.settings.notificationsAsked = true;
    persistSettings();
    Notification.requestPermission().then(function (perm) {
      render();
      if (perm === 'granted') {
        Sound.play('gentle');
        toast({ title: 'Notifications enabled', text: 'Reminders will now alert you in the background.', tone: 'done' });
      } else if (perm === 'denied') {
        toast({ title: 'Notifications blocked', text: 'In-app banners and chimes will still appear.' });
      }
    }).catch(function () {});
  }

  function firePingAlert(ping) {
    ping.notified = true;
    DB.save('pings', ping);
    Sound.play(ping.priority === 'high' ? 'urgent' : state.settings.sound);
    showPingBanner(ping);

    if ('Notification' in window && Notification.permission === 'granted') {
      var body = (ping.notes ? ping.notes + ' · ' : '') + fmtTime(ping.dueTime);
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'ping-notify',
          id: ping.id,
          title: ping.title,
          body: body,
          tag: 'ping-' + ping.id
        });
      } else {
        try {
          var n = new Notification(ping.title, {
            body: body,
            tag: 'ping-' + ping.id,
            icon: './icon-192.png'
          });
          n.onclick = function () { window.focus(); openPingModal(ping.id); n.close(); };
        } catch (e) {}
      }
    }
  }

  function formatAlertMeta(ping) {
    var base = fmtTime(ping.dueTime) + (ping.notes ? ' · ' + ping.notes : '');
    if (state.alertQueue && state.alertQueue.length > 0) {
      base += ' · +' + state.alertQueue.length + ' more';
    }
    return base;
  }

  function showPingBanner(ping) {
    var banner = $('#ping-alert');
    if (!banner || !ping) return;
    if (state.activeAlertId && state.activeAlertId !== ping.id) {
      if (state.alertQueue.indexOf(ping.id) === -1) {
        state.alertQueue.push(ping.id);
      }
      var curPing = findPing(state.activeAlertId);
      if (curPing) {
        $('#ping-alert-meta').textContent = formatAlertMeta(curPing);
      }
      return;
    }
    state.activeAlertId = ping.id;
    $('#ping-alert-title').textContent = ping.title;
    $('#ping-alert-meta').textContent = formatAlertMeta(ping);
    banner.hidden = false;
  }

  function dismissPingAlert(id) {
    if (id) {
      var qIdx = state.alertQueue.indexOf(id);
      if (qIdx !== -1) state.alertQueue.splice(qIdx, 1);
      if (state.activeAlertId && state.activeAlertId !== id) {
        var curPing = findPing(state.activeAlertId);
        if (curPing) $('#ping-alert-meta').textContent = formatAlertMeta(curPing);
        return;
      }
    }
    while (state.alertQueue.length > 0) {
      var nextId = state.alertQueue.shift();
      var nextPing = findPing(nextId);
      if (nextPing && !pingIsDone(nextPing)) {
        state.activeAlertId = null;
        showPingBanner(nextPing);
        return;
      }
    }
    var banner = $('#ping-alert');
    if (banner) banner.hidden = true;
    state.activeAlertId = null;
  }

  function checkPings() {
    var now = Date.now();
    var changed = false;
    state.pings.forEach(function (ping) {
      if (pingIsDone(ping)) return;
      var due = pingDateTime(ping);
      if (!due) return;
      var delta = now - due.getTime();
      if (delta >= 0 && !ping.notified) {
        if (delta <= 90 * 1000) {
          firePingAlert(ping);
        } else {
          ping.notified = true;
          ping.missed = true;
          DB.save('pings', ping);
          changed = true;
        }
      }
    });
    if (changed) render();
  }

  function startAlarmLoop() {
    if (tickTimer) clearInterval(tickTimer);
    checkPings();
    tickTimer = setInterval(checkPings, 10000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) checkPings();
    });
  }

  /* ==================================================================
     24. COMMAND PALETTE
     ================================================================== */
  function openPalette() {
    state.paletteIndex = 0;
    $('#palette-input').value = '';
    renderPalette();
    openModal('modal-palette');
  }

  function buildPaletteItems(query) {
    var q = query.trim().toLowerCase();
    var actions = [
      { kind: 'action', icon: 'plus', title: 'New Reminder', sub: 'Schedule a reminder', run: function () { openPingModal(null); } },
      { kind: 'action', icon: 'notes', title: 'New Note', sub: 'Create a quick note', run: function () { openNoteModal(null); } },
      { kind: 'action', icon: 'today', title: 'Go to Today', sub: 'Open daily hub', run: function () { navigate('today'); } },
      { kind: 'action', icon: 'bell', title: 'Go to Reminders', sub: 'View all reminders', run: function () { navigate('pings'); } },
      { kind: 'action', icon: 'journal', title: 'Go to Journal', sub: 'Open today’s journal', run: function () { state.journalDate = D.todayKey(); navigate('journal'); } },
      { kind: 'action', icon: 'sliders', title: 'Personalize Workspace', sub: 'Theme, colors, layout & name', run: function () { openPersonalizeModal(); } },
      { kind: 'action', icon: 'download', title: 'Download JSON Backup', sub: 'Save everything locally', run: handleExportJSON }
    ];

    if (!q) return actions;

    var out = actions.filter(function (a) {
      return a.title.toLowerCase().indexOf(q) !== -1 || a.sub.toLowerCase().indexOf(q) !== -1;
    });

    state.pings.forEach(function (ping) {
      if (String(ping.title || '').toLowerCase().indexOf(q) !== -1 ||
          String(ping.notes || '').toLowerCase().indexOf(q) !== -1) {
        out.push({
          kind: 'ping',
          icon: 'bell',
          title: ping.title,
          sub: fmtDateShort(ping.dueDate) + ' · ' + fmtTime(ping.dueTime),
          run: function () { openPingModal(ping.id); }
        });
      }
    });

    state.notes.forEach(function (note) {
      if (note.trashed) return;
      if (String(note.title || '').toLowerCase().indexOf(q) !== -1 ||
          String(note.body || '').toLowerCase().indexOf(q) !== -1) {
        out.push({
          kind: 'note',
          icon: 'notes',
          title: note.title || 'Untitled note',
          sub: (note.body || '').slice(0, 70),
          run: function () { openNoteModal(note.id); }
        });
      }
    });

    state.journal.forEach(function (entry) {
      if (String(entry.content || '').toLowerCase().indexOf(q) !== -1 || String(entry.date || '').indexOf(q) !== -1) {
        out.push({
          kind: 'journal',
          icon: 'journal',
          title: 'Journal · ' + fmtDateLong(entry.date),
          sub: (entry.content || '').slice(0, 70),
          run: function () { state.journalDate = entry.date; navigate('journal'); }
        });
      }
    });

    return out.slice(0, 20);
  }

  function renderPalette() {
    var list = $('#palette-results');
    if (!list) return;
    clear(list);
    var q = $('#palette-input').value;
    state.paletteItems = buildPaletteItems(q);
    if (state.paletteIndex >= state.paletteItems.length) state.paletteIndex = 0;
    $('#palette-hint').textContent = state.paletteItems.length + ' match' + (state.paletteItems.length === 1 ? '' : 'es');

    state.paletteItems.forEach(function (item, idx) {
      var row = h('button', {
        class: 'palette-item' + (idx === state.paletteIndex ? ' is-active' : ''),
        type: 'button',
        role: 'option',
        'aria-selected': idx === state.paletteIndex ? 'true' : 'false',
        onclick: function () { closeModal('modal-palette'); item.run(); }
      },
        h('span', { class: 'palette-item-ico' }, icon(item.icon)),
        h('span', { class: 'palette-item-main' },
          h('span', { class: 'palette-item-title' }, highlight(item.title, q.trim())),
          item.sub ? h('span', { class: 'palette-item-sub', text: item.sub }) : null
        )
      );
      list.appendChild(row);
    });
  }

  /* ==================================================================
     25. ROUTING & SHELL EVENTS
     ================================================================== */
  var VIEW_TITLES = {
    today: 'Today',
    pings: 'Reminders',
    journal: 'Journal',
    notes: 'Notes',
    search: 'Search',
    settings: 'Customize'
  };

  function navigate(view, params) {
    if (!VIEW_TITLES[view]) view = 'today';
    if (view === 'journal' && state.settings.enableJournal === false) view = 'today';
    if (view === 'notes' && state.settings.enableNotes === false) view = 'today';

    state.view = view;
    if (state.zen && view !== 'journal') {
      state.zen = false;
      document.body.classList.remove('zen');
    }
    var targetHash = '#/' + view;
    if (window.location.hash !== targetHash) {
      try { history.replaceState(null, '', targetHash); } catch (e) {}
    }
    setActiveNav(view);
    var topTitle = $('#topbar-title');
    if (topTitle) topTitle.textContent = VIEW_TITLES[view];
    render();

    if (params) {
      if (params.new === '1' && view === 'pings') openPingModal(null);
      if (params.new === '1' && view === 'notes') openNoteModal(null);
      if (params.focus === '1' && view === 'journal') {
        setTimeout(function () {
          var ed = $('#journal-editor');
          if (ed) ed.focus();
        }, 20);
      }
      if (params.focus === '1' && view === 'search') {
        setTimeout(function () {
          var si = $('#search-input');
          if (si) si.focus();
        }, 20);
      }
    }
  }

  function render() {
    if (state.view === 'pings') renderPings();
    else if (state.view === 'journal') renderJournal();
    else if (state.view === 'notes') renderNotes();
    else if (state.view === 'search') renderSearch();
    else if (state.view === 'settings') renderSettings();
    else renderToday();
  }

  function parseHash() {
    var raw = (window.location.hash || '').replace(/^#\/?/, '');
    if (!raw) return null;
    var parts = raw.split('?');
    var route = parts[0] || 'today';
    var params = {};
    if (parts[1]) {
      parts[1].split('&').forEach(function (pair) {
        var kv = pair.split('=');
        if (kv[0]) params[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
      });
    }
    return { route: route, params: params };
  }

  function isTypingTarget(target) {
    if (!target) return false;
    var tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return !!target.isContentEditable;
  }

  function bindGlobalEvents() {
    $$('[data-nav]').forEach(function (item) {
      item.addEventListener('click', function () {
        navigate(item.getAttribute('data-nav'));
      });
    });

    function toggleTheme() {
      var cur = resolveTheme(state.settings.theme);
      state.settings.theme = cur === 'dark' ? 'light' : 'dark';
      persistSettings();
      render();
    }
    var themeTop = $('#theme-toggle-top');
    var themeRail = $('#theme-toggle-rail');
    if (themeTop) themeTop.addEventListener('click', toggleTheme);
    if (themeRail) themeRail.addEventListener('click', toggleTheme);

    var collapseBtn = $('#rail-collapse');
    if (collapseBtn) {
      collapseBtn.addEventListener('click', function () {
        document.body.classList.toggle('rail-collapsed');
        try {
          localStorage.setItem('pingmote_rail_collapsed', document.body.classList.contains('rail-collapsed') ? '1' : '0');
        } catch (e) {}
      });
    }

    var installRail = $('#install-btn-rail');
    var installTop = $('#install-btn-top');
    if (installRail) installRail.addEventListener('click', triggerPWAInstall);
    if (installTop) installTop.addEventListener('click', triggerPWAInstall);

    var storagePill = $('#storage-pill');
    if (storagePill) storagePill.addEventListener('click', function () { navigate('settings'); });

    var topSearch = $('#topbar-search');
    if (topSearch) topSearch.addEventListener('click', function () { navigate('search', { focus: '1' }); });

    var topSettings = $('#topbar-settings');
    if (topSettings) topSettings.addEventListener('click', function () { navigate('settings'); });

    var fab = $('#bn-fab');
    if (fab) {
      fab.addEventListener('click', function () {
        if (state.view === 'notes') openNoteModal(null);
        else if (state.view === 'journal') {
          state.journalDate = D.todayKey();
          var ed = $('#journal-editor');
          if (ed) ed.focus();
        } else {
          openPingModal(null);
        }
      });
    }

    $$('[data-close]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeModal(btn.getAttribute('data-close'));
      });
    });
    $$('.overlay').forEach(function (overlay) {
      overlay.addEventListener('click', function (event) {
        if (event.target === overlay) closeModal(overlay.id);
      });
    });

    $('#ping-form').addEventListener('submit', handlePingFormSubmit);
    $$('#ping-quicktimes .chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        applyQuickTime(chip.getAttribute('data-quick'));
      });
    });
    $$('#ping-priority .seg-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setModalPriority(btn.getAttribute('data-priority'));
      });
    });
    $('#ping-delete').addEventListener('click', function () {
      if (!editingPingId) return;
      var id = editingPingId;
      confirmDialog({
        title: 'Delete reminder?',
        text: 'This reminder will be permanently removed.',
        confirmLabel: 'Delete',
        danger: true
      }).then(function (choice) {
        if (choice !== 'confirm') return;
        state.pings = state.pings.filter(function (p) { return p.id !== id; });
        DB.remove('pings', id).then(function () {
          refreshStorage();
          closeModal('modal-ping');
          dismissPingAlert(id);
          render();
          toast({ title: 'Reminder deleted' });
        });
      });
    });
    $('#ping-reopen').addEventListener('click', function () {
      if (!editingPingId) return;
      var id = editingPingId;
      closeModal('modal-ping');
      reopenPing(id);
    });

    $('#note-title').addEventListener('input', scheduleNoteSave);
    $('#note-body').addEventListener('input', scheduleNoteSave);
    $('#note-tags').addEventListener('input', scheduleNoteSave);
    $$('#note-color .swatch').forEach(function (sw) {
      sw.addEventListener('click', function () { setNoteColor(sw.getAttribute('data-color')); });
    });
    $('#note-toggle-preview').addEventListener('click', function () {
      notePreviewMode = !notePreviewMode;
      renderNotePreview();
    });
    $('#note-pin').addEventListener('click', function () { noteAction('pin'); });
    $('#note-trash').addEventListener('click', function () { noteAction('trash'); });
    $('#note-archive').addEventListener('click', function () { noteAction('archive'); });
    $('#note-restore').addEventListener('click', function () { noteAction('restore'); });
    $('#note-delete-forever').addEventListener('click', function () { noteAction('delete'); });
    $('#note-duplicate').addEventListener('click', function () { noteAction('duplicate'); });
    $('#note-promote').addEventListener('click', function () {
      var n = ensurePersistedNote();
      if (n) DB.save('notes', n);
      promoteNoteToPing(n);
    });
    $('#note-append-journal').addEventListener('click', function () {
      var n = ensurePersistedNote();
      if (n) DB.save('notes', n);
      appendNoteToJournal(n);
    });

    $('#ping-alert-complete').addEventListener('click', function () {
      if (state.activeAlertId) completePing(state.activeAlertId);
    });
    $('#ping-alert-snooze').addEventListener('click', function () {
      if (state.activeAlertId) snoozePing(state.activeAlertId, 15);
    });
    $('#ping-alert-dismiss').addEventListener('click', function () {
      dismissPingAlert(state.activeAlertId);
    });

    var palInput = $('#palette-input');
    palInput.addEventListener('input', function () { state.paletteIndex = 0; renderPalette(); });
    palInput.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        state.paletteIndex = (state.paletteIndex + 1) % Math.max(1, state.paletteItems.length);
        renderPalette();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        state.paletteIndex = (state.paletteIndex - 1 + Math.max(1, state.paletteItems.length)) % Math.max(1, state.paletteItems.length);
        renderPalette();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        var item = state.paletteItems[state.paletteIndex];
        if (item) { closeModal('modal-palette'); item.run(); }
      }
    });

    $('#file-input').addEventListener('change', handleImportFile);

    document.addEventListener('click', function (event) {
      if (!event.target.closest('.menu-wrap')) closeMenus();
    });

    document.addEventListener('keydown', function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (openStack.indexOf('modal-palette') !== -1) closeModal('modal-palette');
        else openPalette();
        return;
      }
      if (event.key === 'Escape') {
        if (closeTopModal()) { event.preventDefault(); return; }
        if (state.zen) { toggleZen(); event.preventDefault(); return; }
        if ($$('.menu.is-open').length) { closeMenus(); event.preventDefault(); return; }
        if (state.activeAlertId) { dismissPingAlert(state.activeAlertId); event.preventDefault(); return; }
        return;
      }
      if (openStack.length || isTypingTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;

      var k = event.key.toLowerCase();
      if (k === 't') { event.preventDefault(); navigate('today'); }
      else if (k === 'r') { event.preventDefault(); navigate('pings'); }
      else if (k === 'j' && state.settings.enableJournal !== false) { event.preventDefault(); navigate('journal'); }
      else if (k === 'n' && state.settings.enableNotes !== false) { event.preventDefault(); navigate('notes'); }
      else if (k === 'k' || k === '/') { event.preventDefault(); openPalette(); }
      else if (k === 's') { event.preventDefault(); navigate('settings'); }
    });

    window.addEventListener('hashchange', function () {
      var parsed = parseHash();
      if (parsed && parsed.route !== state.view) {
        navigate(parsed.route, parsed.params);
      }
    });

    window.addEventListener('beforeinstallprompt', function (event) {
      event.preventDefault();
      state.deferredInstallPrompt = event;
      updateInstallUI();
      if (state.view === 'settings') render();
    });

    window.addEventListener('appinstalled', function () {
      state.deferredInstallPrompt = null;
      updateInstallUI();
      toast({ title: 'Pingmote installed!', text: 'You can now launch it directly from your device.', tone: 'done' });
      if (state.view === 'settings') render();
    });

    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq && mq.addEventListener) {
        mq.addEventListener('change', function () {
          if (state.settings.theme === 'system') applySettings();
        });
      }
    }

    function updateOnlineState() {
      var dot = $('#status-dot');
      var txt = $('#status-text');
      if (!dot || !txt) return;
      var online = navigator.onLine !== false;
      dot.classList.toggle('is-live', online);
      txt.textContent = online ? 'ONLINE · LOCAL' : 'OFFLINE READY';
    }
    window.addEventListener('online', updateOnlineState);
    window.addEventListener('offline', updateOnlineState);
    updateOnlineState();
  }

  /* ==================================================================
     26. SERVICE WORKER REGISTRATION & BOOTSTRAP
     ================================================================== */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js').then(function (reg) {
      if (reg && reg.update) reg.update().catch(function () {});
    }).catch(function () {});

    navigator.serviceWorker.addEventListener('message', function (event) {
      if (event.data && event.data.type === 'ping-click' && event.data.id) {
        openPingModal(event.data.id);
      }
    });
  }

  function bootstrap() {
    renderChrome();
    bindGlobalEvents();
    registerSW();

    DB.needsSeed().then(function (shouldSeed) {
      return shouldSeed ? DB.applySeed() : null;
    }).then(function () {
      return DB.load();
    }).then(function (data) {
      state.pings = data.pings || [];
      state.journal = data.journal || [];
      state.notes = data.notes || [];
      state.settings = Object.assign({}, DEFAULT_SETTINGS, data.settings || {});
      state.dbMode = data.mode || 'indexeddb';
      applySettings();
      return refreshStorage();
    }).then(function () {
      var parsed = parseHash();
      var initialRoute = parsed ? parsed.route : (state.settings.startView || 'today');
      navigate(initialRoute, parsed ? parsed.params : null);
      startAlarmLoop();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
