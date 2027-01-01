/*
 * Planted at document start in every frame Sahrae embeds (MainActivity.installFrameHelper).
 *
 * A server's quality and sound settings sit inside its own player, in a frame a
 * TV remote cannot enter. This asks that player what it offers and sets it,
 * through the player's own controls, so nothing reloads (owner, 2026-11-08):
 *   up   {sahrae:'frame-options', o:{quality,qOn,audio,aOn,subs,sOn,real}}  (real: the height of the
 *        picture actually decoded; a server can list "720p" and send 480p, 2026-12-09)
 *   down {sahrae:'set-quality', id}, {sahrae:'set-audio', id}, {sahrae:'set-subs', id},
 *        {sahrae:'options?'}
 *
 * Subtitles the same way (-1 is Off), and their size, {sahrae:'sub-style', size}
 * with size 'S' | 'M' | 'L' (owner, 2026-11-12, "Netflix-like options for
 * subtitles and audio").
 *
 * And the clock, so Sahrae can offer Skip Intro and resume where it was left on
 * any server: up {sahrae:'frame-clock', t, d, paused} each second while the film
 * plays, down {sahrae:'seek', to} (seconds).
 *
 * Films start with their sound: a player that mutes itself to be allowed to
 * start (VidLink's JW Player did, owner 2026-11-13) is unmuted once, as it
 * begins. A viewer who mutes it afterwards stays muted.
 *
 * It also lets Sahrae open the next feed out of sight so a switch is nearly
 * instant. A frame named 'sahrae-warm', and any frame inside it, loads silently
 * and holds on its first picture until {sahrae:'wake'}.
 */
(function () {
  // Android draws a big grey play symbol on any video with no picture yet (2027-01-01): a clear
  // one of ours instead, so a loading picture is simply dark. Every page, YouTube's too.
  try {
    var CLEAR = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    var clear = function (v) { if (v && v.tagName === 'VIDEO' && !v.getAttribute('poster')) v.setAttribute('poster', CLEAR); };
    ['loadstart', 'emptied'].forEach(function (t) { document.addEventListener(t, function (e) { clear(e.target); }, true); });
    new MutationObserver(function (l) {
      for (var i = 0; i < l.length; i++) for (var j = 0, a = l[i].addedNodes; j < a.length; j++) {
        if (a[j].nodeType !== 1) continue;
        clear(a[j]);
        if (a[j].firstElementChild) [].forEach.call(a[j].getElementsByTagName('video'), clear);
      }
    }).observe(document, { childList: true, subtree: true });
  } catch (e) {}
  try {
    if (window === window.top) return;
    if (/(^|[.])youtube(-nocookie)?[.]com$/.test(location.hostname)) return;
    var ao = location.ancestorOrigins;
    if (!ao || !ao.length || ao[ao.length - 1] !== 'https://localhost') return;

    function up(m) { try { parent.postMessage(m, '*'); } catch (e) {} }
    function vids() { return [].slice.call(document.querySelectorAll('video')); }

    // ── No pop-ups, from any window a page can reach (2027-01-01) ──
    // A feed waits for a real press, then borrows `open` from a blank frame it has just made,
    // where nothing had been shut: the advert came up in the phone's browser over the match.
    // No player needs a second window, so there is none to open, here or in a frame made here.
    function shut(w) {
      var none = function () { return null; };
      try { if (w.__sahraeShut) return; Object.defineProperty(w, '__sahraeShut', { value: true }); } catch (e) { return; }
      try { Object.defineProperty(w, 'open', { value: none, writable: false, configurable: false }); } catch (e) { try { w.open = none; } catch (x) {} }
      try { Object.defineProperty(w.Window.prototype, 'open', { value: none, writable: false, configurable: false }); } catch (e) {}
      function leaves(n) { return /^_(blank|top|parent)$/i.test(n.target || '') || !n.isConnected; }
      try {
        var click = w.HTMLElement.prototype.click;
        w.HTMLElement.prototype.click = function () { if (this.tagName === 'A' && leaves(this)) return; return click.apply(this, arguments); };
        var submit = w.HTMLFormElement.prototype.submit;
        w.HTMLFormElement.prototype.submit = function () { if (leaves(this)) return; return submit.apply(this, arguments); };
      } catch (e) {}
      try {
        w.document.addEventListener('click', function (e) {
          var a = e.target && e.target.closest && e.target.closest('a[target]');
          if (a && leaves(a)) e.preventDefault();
        }, true);
      } catch (e) {}
    }
    shut(window);
    ['contentWindow', 'contentDocument'].forEach(function (k) {
      try {
        var d = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, k);
        Object.defineProperty(HTMLIFrameElement.prototype, k, {
          configurable: true, enumerable: d.enumerable,
          get: function () {
            var v = d.get.call(this);
            // Another site's frame refuses to be touched, and has its own copy of this.
            try { var w = k === 'contentWindow' ? v : v && v.defaultView; if (w && w.document) shut(w); } catch (e) {}
            return v;
          },
        });
      } catch (e) {}
    });

    // ── No adverts over the picture (owner, 2026-12-30: a "Confirm you're not a robot" QR
    // code over Black Clover on VidFast, and the same during football) ──
    // Their scripts come from throwaway addresses no blocklist can keep up with, but they all
    // draw the same way: a frame with no address of its own, or a box above everything, pinned
    // over the film from the very end of the page. Players never do. Taken out as it is added,
    // before it is ever painted.
    var AD_WORDS = /not a robot|scan (the|this) qr|qr.?code with your|(click|press|tap) .{0,3}allow|e-?captcha|allow notifications|you('ve| have) won|claim (your|now)|your (device|phone) (is|may be) infected|cash ?flow|18\+ only/i;
    var TOPMOST = 2147480000;
    function styleOf(n) { try { return getComputedStyle(n); } catch (e) { return null; } }
    function sourceless(n) { var s = n.getAttribute('src'); return !s || !/^(https?:)?\/\/|^[/.]|^blob:/i.test(s); }
    function holdsFilm(n) { return n.tagName === 'VIDEO' || !!(n.querySelector && n.querySelector('video')); }
    function wordsIn(n) {
      var s = '';
      try { s += n.textContent || ''; } catch (e) {}
      try { if (n.shadowRoot) s += ' ' + n.shadowRoot.textContent; } catch (e) {}
      try { if (n.tagName === 'IFRAME' && n.contentDocument && n.contentDocument.body) s += ' ' + n.contentDocument.body.textContent; } catch (e) {}
      return s.slice(0, 4000);
    }
    function isAdvert(n) {
      if (!n || n.nodeType !== 1 || /^(SCRIPT|STYLE|LINK|META|HEAD|BODY|HTML|VIDEO|TRACK|SOURCE|NEXT-ROUTE-ANNOUNCER)$/.test(n.tagName) || holdsFilm(n)) return false;
      var p = n.parentNode, loose = p === document.body || p === document.documentElement;
      var st = styleOf(n); if (!st) return false;
      var pinned = st.position === 'fixed' || st.position === 'absolute', z = +st.zIndex || 0;
      if (n.tagName === 'IFRAME') {
        if (!sourceless(n)) return loose && pinned && z >= TOPMOST;
        if (loose && pinned && (z >= 9999 || st.position === 'fixed')) return true;
        return AD_WORDS.test(wordsIn(n));
      }
      if (!loose) return false;
      if (pinned && z >= TOPMOST) return true;
      // An invisible sheet that turns the first press into a visit to the advertiser.
      if (n.tagName === 'A' && pinned) { var r = n.getBoundingClientRect(); if (r.width > innerWidth * 0.5 && r.height > innerHeight * 0.5) return true; }
      if (n.querySelector('iframe')) { var fr = n.querySelectorAll('iframe'); for (var i = 0; i < fr.length; i++) if (sourceless(fr[i]) && pinned && z >= 9999) return true; }
      return pinned && AD_WORDS.test(wordsIn(n));
    }
    function takeOut(n) {
      if (!isAdvert(n)) return;
      try { if (window.__sahraeAdLog) window.__sahraeAdLog.push(n.outerHTML.slice(0, 160)); } catch (e) {}
      try { n.remove(); } catch (e) {}
    }
    function sweepAds() {
      try {
        [document.documentElement, document.body].forEach(function (r) { if (r) [].slice.call(r.children).forEach(takeOut); });
        [].slice.call(document.querySelectorAll('iframe')).forEach(takeOut);
      } catch (e) {}
    }
    try {
      new MutationObserver(function (l) {
        for (var i = 0; i < l.length; i++) {
          var m = l[i];
          if (m.type === 'attributes') { if (m.target.tagName === 'IFRAME' || m.target.parentNode === document.body || m.target.parentNode === document.documentElement) takeOut(m.target); continue; }
          for (var j = 0; j < m.addedNodes.length; j++) {
            var n = m.addedNodes[j];
            if (n.nodeType === 1 && (n.tagName === 'IFRAME' || m.target === document.body || m.target === document.documentElement)) takeOut(n);
          }
        }
      }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'src'] });
      // What is written into a box after it is added (its words) is seen here.
      setInterval(sweepAds, 700);
    } catch (e) {}
    // The other half of the "click Allow" trick: no player may ask to send notifications.
    try { if (window.Notification) window.Notification.requestPermission = function (cb) { if (typeof cb === 'function') cb('denied'); return Promise.resolve('denied'); }; } catch (e) {}

    // ── hls.js, which most of these players are built on ──
    var instances = [];
    function watch(H) {
      try {
        var p = H && H.prototype;
        if (!p || !p.loadSource || p.__sahraeSeen) return;
        p.__sahraeSeen = true;
        var load = p.loadSource;
        p.loadSource = function () {
          if (instances.indexOf(this) < 0) instances.push(this);
          return load.apply(this, arguments);
        };
      } catch (e) {}
    }
    // Looked for, never put there: a player that asks `'Hls' in window` was told yes and handed
    // nothing, so PPV's matches died with "error 104153" in the apps (2026-12-30). A player
    // that starts between two looks is noted by its coreComponents, below.
    var looks = 0, look = setInterval(function () {
      try { if (window.Hls) watch(window.Hls); } catch (e) {}
      if (++looks > 300 || (window.Hls && window.Hls.prototype && window.Hls.prototype.__sahraeSeen)) clearInterval(look);
    }, 100);

    // VidCore and VidFast pack hls.js inside their own code, so window.Hls is never set
    // and their sizes (4K to 480p) could not be listed (owner, 2026-12-19: "that button is
    // no longer there"). Every hls.js player keeps its parts in `coreComponents`, so the
    // player is noted as it sets that. Anything else that sets the name is left alone.
    try {
      if (!('coreComponents' in Object.prototype)) Object.defineProperty(Object.prototype, 'coreComponents', {
        configurable: true, enumerable: false,
        get: function () { return undefined; },
        set: function (v) {
          Object.defineProperty(this, 'coreComponents', { value: v, writable: true, configurable: true, enumerable: true });
          try { if (typeof this.loadSource === 'function' && typeof this.attachMedia === 'function' && instances.indexOf(this) < 0) instances.push(this); } catch (e) {}
        },
      });
    } catch (e) {}

    function hlsNow() {
      var c = instances.filter(function (h) { return h.media; });
      if (c.length) return c[c.length - 1];
      try {
        var named = [window.hls, window.player && window.player.hls, window.art && window.art.hls];
        if (window.Artplayer && window.Artplayer.instances && window.Artplayer.instances[0]) named.push(window.Artplayer.instances[0].hls);
        for (var i = 0; i < named.length; i++) if (named[i] && named[i].levels && 'nextLevel' in named[i]) return named[i];
      } catch (e) {}
      return null;
    }
    function jw() {
      try { var p = window.jwplayer && window.jwplayer(); return p && p.getQualityLevels ? p : null; } catch (e) { return null; }
    }
    function vjs() {
      try {
        var l = window.videojs && window.videojs.getAllPlayers ? window.videojs.getAllPlayers() : [];
        return l && l[0] && l[0].qualityLevels ? l[0] : null;
      } catch (e) { return null; }
    }
    function list(x) { var o = []; if (x) for (var i = 0; i < x.length; i++) o.push(x[i]); return o; }
    function jwAny() { try { var p = window.jwplayer && window.jwplayer(); return p && p.getPosition ? p : null; } catch (e) { return null; } }
    // The film, not an advert: the longest video with a length.
    function main() {
      var best = null;
      vids().forEach(function (v) { var d = v.duration; if (d > 0 && d !== Infinity && (!best || d > best.duration)) best = v; });
      return best;
    }
    // Not Sahrae's own track, nor a stand-in named "Off" (VidNest keeps one, and it hid Sahrae's list).
    function isSub(t) { return t && !t.__sahraeOwn && !/^\s*(off|none|disabled?)\s*$/i.test(t.label || '') && (t.kind === 'subtitles' || t.kind === 'captions'); }
    function nativeSubs() {
      var v = main() || vids()[0];
      return v && v.textTracks ? list(v.textTracks).filter(isSub) : [];
    }
    function nativeRead() {
      var tracks = nativeSubs(), on = -1;
      tracks.forEach(function (t, i) { if (t.mode === 'showing') on = i; });
      if (!tracks.length && extraSubs().length) {
        // No tracks on the video yet, but the player fetched its list of subtitle files
        // (or Sahrae brought its own).
        return { subs: extraSubs().map(function (f, i) { return { id: i, label: f.label }; }), sOn: ownOn };
      }
      return { subs: tracks.map(function (t, i) { return { id: i, label: String(t.label || t.language || '') }; }), sOn: on };
    }

    // ── Subtitles a player keeps to itself until they are picked in its own menu ──
    // VidFast's and VidCore's players (owner, 2026-11-21: "the subtitles are there in
    // the servers, why is it not opening") put a track on the video for each language
    // but download its file only when it is picked in their own menu, and draw it
    // themselves; a pick from Sahrae turned on an empty track. So the subtitle lists a
    // player fetches are noted (label and file), and an empty track Sahrae turns on is
    // filled from its file (SRT or WebVTT) and shown by the video itself.
    var subFiles = [], ownOn = -1;
    function noteSubList(j) {
      if (!Array.isArray(j)) return;
      j.forEach(function (x) {
        if (!x || typeof x !== 'object') return;
        var url = x.url || x.file || x.src, label = x.display || x.label || x.languageName || x.language || x.lang;
        if (typeof url !== 'string' || typeof label !== 'string' || !label.trim()) return;
        try { url = new URL(url, location.href).href; } catch (e) { return; }
        if (!/^https?:/i.test(url)) return;
        label = label.trim();
        for (var i = 0; i < subFiles.length; i++) if (subFiles[i].label.toLowerCase() === label.toLowerCase()) return;
        if (subFiles.length < 60) subFiles.push({ label: label, url: url });
      });
    }
    // Sahrae's own list (services/openSubs, {sahrae:'sub-files'}), offered only when the
    // player has none of its own (owner, 2026-12-09: "each server across board").
    var sahraeSubs = [];
    // A player whose list has no English (VidFast had Japanese alone) gets Sahrae's English added.
    var ENG = /^\s*(en|eng|english)\b/i, GAP = 1000;
    function engIn(l) { for (var i = 0; i < l.length; i++) if (ENG.test(l[i].label)) return l[i]; return null; }
    function gapFile(l) { return l.length && !engIn(l) ? engIn(sahraeSubs) : null; }
    function extraSubs() { var g = gapFile(subFiles); return subFiles.length ? (g ? subFiles.concat([g]) : subFiles) : sahraeSubs; }
    function takeSahraeSubs(l) {
      var out = [];
      (Array.isArray(l) ? l : []).forEach(function (x) {
        if (x && typeof x.url === 'string' && /^https:\/\//.test(x.url) && typeof x.label === 'string' && x.label.trim() && out.length < 40) out.push({ label: x.label.trim(), url: x.url, alts: Array.isArray(x.alts) ? x.alts.filter(function (u) { return typeof u === 'string' && /^https:\/\//.test(u); }).slice(0, 5) : null });
      });
      if (out.length) sahraeSubs = out;
    }

    // Where players keep their subtitle lists varies (owner, 2026-12-09: a server's own
    // menu had subtitles while Sahrae's said none). So every answer the player gets,
    // through fetch or XMLHttpRequest (most players use the latter), from any address,
    // is looked through at any depth for entries that are subtitle files: a list under
    // a "subtitles", "captions" or "tracks" key, a kind of captions or subtitles, or a
    // .vtt or .srt file; and PlayerJS's "[English]https://.../en.vtt" strings.
    var SUBKEY = /sub|caption|track/i, SUBURL = /\.(vtt|srt)(\?|#|$)|subtitle|caption|\/subs?\//i;
    var SKIPURL = /\.(m3u8|m3u|ts|m4s|mp4|m4a|aac|key|png|jpe?g|gif|webp|svg|woff2?|css)(\?|#|$)/i;
    var SKIPCT = /mpegurl|video|audio|octet|image|font|css/i;
    function subEntry(x, hinted) {
      if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
      var url = x.url || x.file || x.src || x.link || x.path;
      var label = x.display || x.label || x.languageName || x.language || x.lang || x.name || x.title;
      if (typeof url !== 'string' || typeof label !== 'string' || !label.trim()) return null;
      var kind = String(x.kind || x.type || '').toLowerCase();
      if (/thumb|chapter|metadata|audio|video|image/.test(kind)) return null;
      if (/\.(m3u8|mp4|jpe?g|png|webp)(\?|$)/i.test(url)) return null;
      return kind === 'captions' || kind === 'subtitles' || hinted || (typeof x.display === 'string' && typeof x.language === 'string') || SUBURL.test(url) ? { url: url, label: label } : null;
    }
    function pjsSubs(str) {
      if (typeof str !== 'string' || str.indexOf('[') < 0 || !/\.(vtt|srt)|sub/i.test(str)) return;
      var re = /\[([^\]\[]{1,40})\]\s*(https?:\/\/[^,\s"'\]\[]+)/g, m, got = [];
      while ((m = re.exec(str)) && got.length < 60) if (SUBURL.test(m[2])) got.push({ url: m[2], label: m[1] });
      if (got.length) noteSubList(got);
    }
    function walk(j, hinted, depth) {
      if (j == null || depth > 7) return;
      if (typeof j === 'string') { pjsSubs(j); return; }
      if (Array.isArray(j)) {
        var got = [], few = j.slice(0, 300);
        few.forEach(function (x) { var e = subEntry(x, hinted); if (e) got.push(e); });
        if (got.length) noteSubList(got);
        few.forEach(function (x) { if (x && typeof x === 'object') walk(x, hinted, depth + 1); });
        return;
      }
      if (typeof j === 'object') for (var k in j) if (Object.prototype.hasOwnProperty.call(j, k)) walk(j[k], SUBKEY.test(k), depth + 1);
    }
    function sniff(body) {
      try {
        if (typeof body === 'string') {
          if (body.length > 3e6) return;
          var t = body.trim();
          if (t.charAt(0) === '{' || t.charAt(0) === '[') { try { body = JSON.parse(t); } catch (e) { pjsSubs(t.slice(0, 300000)); return; } }
          else { pjsSubs(t.slice(0, 300000)); return; }
        }
        walk(body, false, 0);
      } catch (x) {}
    }
    try {
      var fetch0 = window.fetch;
      if (fetch0) {
        window.fetch = function (input) {
          var p = fetch0.apply(this, arguments);
          try {
            var u = typeof input === 'string' ? input : (input && input.url) || '';
            if (!SKIPURL.test(u)) {
              p.then(function (r) {
                try {
                  var ct = r.headers.get('content-type') || '', n = +(r.headers.get('content-length') || 0);
                  if (!SKIPCT.test(ct) && !(n > 3e6)) r.clone().text().then(sniff, function () {});
                } catch (x) {}
              }, function () {});
            }
          } catch (x) {}
          return p;
        };
      }
    } catch (x) {}
    try {
      var XP = XMLHttpRequest.prototype, xOpen = XP.open, xSend = XP.send;
      XP.open = function (m, u) { try { this.__sahraeUrl = String(u || ''); } catch (x) {} return xOpen.apply(this, arguments); };
      XP.send = function () {
        var xhr = this;
        try {
          if (!SKIPURL.test(xhr.__sahraeUrl || '')) xhr.addEventListener('load', function () {
            try {
              var rt = xhr.responseType;
              if (rt === 'json') sniff(xhr.response);
              else if ((rt === '' || rt === 'text') && !SKIPCT.test(xhr.getResponseHeader('content-type') || '')) sniff(xhr.responseText);
            } catch (x) {}
          });
        } catch (x) {}
        return xSend.apply(this, arguments);
      };
    } catch (x) {}
    // A player may unscramble its answers itself (VidFast): the list is then only seen as it is read.
    try {
      var parse0 = JSON.parse;
      JSON.parse = function (s) {
        var r = parse0.apply(this, arguments);
        try { if (r && typeof r === 'object' && typeof s === 'string' && s.length < 5e5 && /vtt|srt|subtitle|caption|"display"/i.test(s)) walk(r, false, 0); } catch (x) {}
        return r;
      };
    } catch (x) {}
    // And what the page itself carries: PlayerJS settings and Next.js data in its scripts.
    function pageSubs() {
      try {
        [].slice.call(document.scripts).forEach(function (sc) {
          if (sc.src) return;
          var t = sc.text || '';
          if (t.length > 2e6) return;
          if (/json/i.test(sc.type || '')) sniff(t); else pjsSubs(t);
        });
      } catch (x) {}
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pageSubs); else setTimeout(pageSubs, 0);
    setTimeout(pageSubs, 4000);
    function secs(s) {
      var m = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/.exec(s);
      return m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / Math.pow(10, m[4].length) : NaN;
    }
    /** SRT or WebVTT text to [start, end, text] cues. */
    function parseSubs(text) {
      var out = [];
      String(text || '').replace(/\r/g, '').split(/\n\s*\n/).forEach(function (b) {
        var lines = b.split('\n');
        for (var i = 0; i < lines.length; i++) {
          if (lines[i].indexOf('-->') < 0) continue;
          var p = lines[i].split('-->'), a = secs(p[0]), z = secs(p[1]);
          var t = lines.slice(i + 1).join('\n').replace(/\{[^}]*\}|<\/?font[^>]*>/gi, '').trim();
          if (a >= 0 && z > a && t) out.push([a, z, t]);
          return;
        }
      });
      return out;
    }
    function fileFor(label) {
      var k = String(label || '').trim().toLowerCase();
      var l = extraSubs();
      for (var i = 0; i < l.length; i++) if (l[i].label.toLowerCase() === k) return l[i].url;
      return null;
    }
    /** Fill an empty track from its file and show it; true when a fill started. */
    function fill(t, url) {
      if (!t || (t.cues && t.cues.length) || t.__sahraeFill) return false;
      url = url || fileFor(t.label);
      if (!url) return false;
      t.__sahraeFill = true;
      (fetch0 || window.fetch)(url).then(function (r) { return r.text(); }).then(function (txt) {
        var C = window.VTTCue || window.TextTrackCue;
        parseSubs(txt).forEach(function (c) { try { t.addCue(new C(c[0], c[1], c[2])); } catch (x) {} });
        if (t.mode !== 'disabled') t.mode = 'showing';
      }).catch(function () { t.__sahraeFill = false; });
      return true;
    }

    function read() {
      var p = jw();
      if (p) {
        return {
          quality: list(p.getQualityLevels()).map(function (l, i) { return { id: i, label: String(l.label || ''), height: l.height || 0 }; }),
          qOn: p.getCurrentQuality(),
          audio: p.getAudioTracks ? list(p.getAudioTracks()).map(function (t, i) { return { id: i, label: String(t.name || t.language || '') }; }) : [],
          aOn: p.getCurrentAudioTrack ? p.getCurrentAudioTrack() : -1,
          // jwplayer's list starts with "Off" at 0.
          subs: p.getCaptionsList ? list(p.getCaptionsList()).slice(1).map(function (c, i) { return { id: i + 1, label: String(c.label || c.language || '') }; }) : [],
          sOn: p.getCurrentCaptions && p.getCurrentCaptions() > 0 ? p.getCurrentCaptions() : -1,
        };
      }
      var h = hlsNow();
      if (h) {
        return {
          quality: [{ id: -1, label: 'Auto', height: 0 }].concat(list(h.levels).map(function (l, i) { return { id: i, label: String(l.name || ''), height: l.height || 0 }; })),
          // loadLevel is the size asked for; currentLevel only follows once it is on screen.
          qOn: h.autoLevelEnabled ? -1 : h.loadLevel >= 0 ? h.loadLevel : h.currentLevel,
          audio: list(h.audioTracks).map(function (t, i) { return { id: i, label: String(t.name || t.lang || '') }; }),
          aOn: h.audioTrack,
          subs: h.subtitleTracks && h.subtitleTracks.length
            ? list(h.subtitleTracks).map(function (t, i) { return { id: i, label: String(t.name || t.lang || '') }; })
            : nativeRead().subs,
          sOn: h.subtitleTracks && h.subtitleTracks.length ? (h.subtitleDisplay === false ? -1 : h.subtitleTrack) : nativeRead().sOn,
        };
      }
      var v = vjs();
      if (v) {
        var q = list(v.qualityLevels()), all = q.every(function (l) { return l.enabled; });
        var tracks = v.audioTracks ? list(v.audioTracks()) : [];
        var aOn = -1;
        tracks.forEach(function (t, i) { if (t.enabled) aOn = i; });
        var qOn = -1;
        if (!all) q.forEach(function (l, i) { if (l.enabled) qOn = i; });
        return {
          quality: [{ id: -1, label: 'Auto', height: 0 }].concat(q.map(function (l, i) { return { id: i, label: '', height: l.height || 0 }; })),
          qOn: qOn,
          audio: tracks.map(function (t, i) { return { id: i, label: String(t.label || t.language || '') }; }),
          aOn: aOn,
          subs: vsubs(v).map(function (t, i) { return { id: i, label: String(t.label || t.language || '') }; }),
          sOn: (function () { var on = -1; vsubs(v).forEach(function (t, i) { if (t.mode === 'showing') on = i; }); return on; })(),
        };
      }
      // Any other player on a plain video element: its subtitle tracks at least.
      var n = nativeRead();
      if (n.subs.length) return { quality: [], qOn: -1, audio: [], aOn: -1, subs: n.subs, sOn: n.sOn };
      return null;
    }
    function vsubs(v) { try { return v.textTracks ? list(v.textTracks()).filter(isSub) : []; } catch (e) { return []; } }

    // The list Sahrae offered came from the player's fetches or Sahrae itself, not from
    // the player (report() below): a pick goes on Sahrae's own track on the film.
    var usingOwn = false, ownFile = null, shift = 0, pickNo = 0;
    function shiftCues(t) {
      var by = shift - (t.__sahraeShift || 0);
      if (!by || !t.cues) return;
      list(t.cues).forEach(function (c) { try { if (by > 0) { c.endTime += by; c.startTime += by; } else { c.startTime = Math.max(0, c.startTime + by); c.endTime = Math.max(0.1, c.endTime + by); } } catch (x) {} });
      t.__sahraeShift = shift;
    }
    /**
     * The file made for this very cut: one that ends as the video does. Files for the same
     * episode run 9 to 16 seconds apart (Black Clover, 2026-12-29). The first is kept unless
     * another is clearly nearer.
     */
    function fitOf(cues, d) { var last = cues.length ? cues[cues.length - 1][1] : 0; return !last ? 1e6 : last > d + 3 ? 500 + last - d : d - last; }
    // Sahrae's own files are asked of Sahrae: a server's page may not reach the subtitle
    // library (VidFast's could not, 2026-12-29). The rest come from the player's own addresses.
    var asked = {};
    function gotText(u, text) { var l = asked[u]; delete asked[u]; (l || []).forEach(function (f) { f(String(text || '')); }); }
    function textOf(u) {
      var mine = sahraeSubs.some(function (s) { return s.url === u || (s.alts || []).indexOf(u) >= 0; });
      if (!mine) return (fetch0 || window.fetch)(u).then(function (r) { return r.text(); });
      return new Promise(function (done) {
        (asked[u] = asked[u] || []).push(done);
        up({ sahrae: 'sub-text?', url: u });
        setTimeout(function () { gotText(u, ''); }, 12000);
      });
    }
    function cuesOf(u) { return textOf(u).then(parseSubs).catch(function () { return []; }); }
    /** A player's Japanese lines, timed to this very video: the ruler the English is laid against. */
    function rulerFile() { for (var i = 0; i < subFiles.length; i++) if (/^\s*(ja|jpn|japanese)\b/i.test(subFiles[i].label)) return subFiles[i].url; return null; }
    /**
     * How a file lies against the ruler: the seconds it must move (`by`), how well it then
     * covers the same moments, and in how many sixths of the episode it would need another
     * move (a cut made for adverts). On Black Clover 1 and 52 the right file was a steady
     * 1.0 s and 3.8 s early (2026-12-29).
     */
    function lay(cues, ruler, d) {
      var HZ = 10, n = Math.ceil(d * HZ), P = 6, REACH = 200, R = new Uint8Array(n), C = new Uint8Array(n + 2 * REACH);
      function mark(a, l, o) { l.forEach(function (c) { a.fill(1, Math.max(0, Math.round(c[0] * HZ) + o), Math.max(0, Math.round(c[1] * HZ) + o)); }); }
      mark(R, ruler, 0); mark(C, cues, REACH);
      var top = -1, by = 0, tops = [], bys = [];
      for (var q = 0; q < P; q++) { tops.push(-1); bys.push(0); }
      for (var k = -REACH; k <= REACH; k++) {
        var H = 0, U = 0;
        for (q = 0; q < P; q++) {
          var h = 0, u = 0, z = Math.floor(n * (q + 1) / P);
          for (var i = Math.floor(n * q / P); i < z; i++) { var c = C[i - k + REACH]; h += R[i] & c; u += R[i] | c; }
          H += h; U += u;
          if (u && h / u > tops[q]) { tops[q] = h / u; bys[q] = k; }
        }
        if (U && H / U > top) { top = H / U; by = k; }
      }
      return { by: by / HZ, cover: top, odd: bys.filter(function (b) { return Math.abs(b - by) > 6; }).length };
    }
    function laid(all, ruler, d) {
      var best = null;
      all.forEach(function (cues) {
        if (cues.length < 20) return;
        var l = lay(cues, ruler, d);
        if (l.cover < 0.5 || l.odd > 2) return;
        if (!best || l.odd < best.l.odd || (l.odd === best.l.odd && l.cover > best.l.cover + 0.02)) best = { l: l, cues: cues };
      });
      return best && best.cues.map(function (c) { return [Math.max(0, c[0] + best.l.by), Math.max(0.1, c[1] + best.l.by), c[2]]; });
    }
    function bestFile(urls, d, english) {
      var ruler = english && rulerFile();
      return Promise.all([ruler ? cuesOf(ruler) : []].concat(urls.map(cuesOf))).then(function (all) {
        var r = all.shift(), fit = null;
        try { if (r.length > 60 && d > 300 && d < 9000) fit = laid(all, r, d); } catch (x) {}
        if (fit) return fit;
        var b = 0;
        for (var i = 1; i < all.length; i++) if (fitOf(all[i], d) < fitOf(all[b], d) - 4) b = i;
        return all[b] || [];
      });
    }
    // The lines a player draws itself, out of the way while Sahrae's are up: never two at once.
    function hushTheirs(on) {
      try {
        var el = document.getElementById('sahrae-one-subs');
        if (!on) { if (el) el.textContent = ''; return; }
        if (!el) { el = document.createElement('style'); el.id = 'sahrae-one-subs'; (document.head || document.documentElement).appendChild(el); }
        el.textContent = '.vf-subtitles,.vc-subtitles,.art-subtitle,.plyr__captions,.dplayer-subtitle,.jw-captions,.vjs-text-track-display,.vds-captions,[class*="captions_captions"]{display:none!important}';
      } catch (x) {}
    }
    function ownHide() {
      ownFile = null;
      hushTheirs(false);
      var film = main() || vids()[0];
      if (film) list(film.textTracks).forEach(function (t) { if (t.__sahraeOwn) t.mode = 'disabled'; });
    }
    /** Put a file on Sahrae's own track on the film. */
    function ownShow(file) {
      var film = main() || vids()[0];
      if (!film || !file) return;
      ownHide();
      ownFile = file;
      hushTheirs(true);
      var name = file.url, own = null;
      list(film.textTracks).forEach(function (t) { if (t.__sahraeOwn && t.__sahraeFile === name) own = t; });
      if (!own) { own = film.addTextTrack('subtitles', file.label); own.__sahraeOwn = true; own.__sahraeFile = name; }
      own.mode = 'showing';
      if (own.__sahraeFill) { shiftCues(own); return; }
      load(own, file, film);
    }
    function putCues(t, cues) {
      var C = window.VTTCue || window.TextTrackCue;
      try { list(t.cues).forEach(function (c) { t.removeCue(c); }); } catch (x) {}
      cues.forEach(function (c) { try { t.addCue(new C(c[0], c[1], c[2])); } catch (x) {} });
      t.__sahraeCues = cues; t.__sahraeShift = 0;
      shiftCues(t);
    }
    function load(own, file, film) {
      own.__sahraeFill = true;
      own.__sahraeRuler = ENG.test(file.label) ? rulerFile() : null;
      bestFile(file.alts && file.alts.length ? file.alts : [file.url], film.duration, ENG.test(file.label)).then(function (cues) {
        if (!cues.length) {
          own.__sahraeFill = !!own.__sahraeCues;
          // No file could be read: the player's own lines come back rather than none at all.
          if (!own.__sahraeCues && ownFile === file && file.back >= 0) { var back = file.back; ownHide(); ownOn = -1; own.mode = 'disabled'; playerSubs(back); }
          return;
        }
        putCues(own, cues);
        if (ownFile === file) own.mode = 'showing';
      });
    }
    // A player that tidies tracks away, or a new video element: the pick is put back.
    setInterval(function () {
      if (!ownFile) return;
      var film = main(), on = false;
      if (!film) return;
      list(film.textTracks).forEach(function (t) { if (t.__sahraeOwn && t.__sahraeFile === ownFile.url) {
        on = true;
        if (t.mode !== 'showing') t.mode = 'showing';
        // hls.js empties every track as its stream opens; and the Japanese list may come after the pick.
        if (t.__sahraeCues && !(t.cues && t.cues.length)) putCues(t, t.__sahraeCues);
        if (t.__sahraeCues && !t.__sahraeRuler && ENG.test(ownFile.label) && rulerFile()) load(t, ownFile, film);
        else if (!t.__sahraeFill) load(t, ownFile, film);
      } });
      if (!on) ownShow(ownFile);
    }, 2000);
    /**
     * English for anime. The player's own English file may be for another cut (VidFast's was
     * the American TV one, two minutes shorter), so it is weighed with Sahrae's, its own first.
     */
    function fitted(label) {
      var g = engIn(sahraeSubs), u = fileFor(label);
      if (!ENG.test(label || '')) return null;
      if (!g || !g.alts || !g.alts.length) return u && rulerFile() ? { label: 'English', url: 'fit:' + u, alts: [u] } : null;
      return { label: 'English', url: 'fit:' + (u || '') + g.url, alts: (u && g.alts.indexOf(u) < 0 ? [u] : []).concat(g.alts) };
    }
    function setShift(tenths) {
      shift = Math.max(-300, Math.min(300, tenths)) / 10;
      var film = main() || vids()[0];
      if (!film) return;
      // Lines the player draws itself cannot be moved: the same file on Sahrae's own track can.
      if (shift && !ownFile) {
        var tr = nativeSubs(), on = tr.filter(function (t) { return t.mode !== 'disabled'; })[0], u = on && fileFor(on.label);
        if (u && !jw()) { playerSubs(-1); ownShow({ label: on.label, url: u }); return; }
      }
      list(film.textTracks).forEach(function (t) { if (t.__sahraeOwn || t.mode === 'showing') shiftCues(t); });
    }
    function ownPick(id) {
      var files = extraSubs();
      ownHide();
      ownOn = id >= 0 && files[id] ? id : -1;
      if (ownOn >= 0) ownShow(fitted(files[id].label) || files[id]);
    }
    function setSubs(id) {
      var no = ++pickNo;
      if (usingOwn) { ownPick(id); return; }
      ownHide(); ownOn = -1;
      if (id >= GAP) { playerSubs(-1); ownOn = id; ownShow(engIn(sahraeSubs)); return; }
      var o = null, label = '';
      try { o = read(); } catch (x) {}
      (o && o.subs || []).forEach(function (s) { if (s.id === id) label = s.label; });
      var fit = id >= 0 ? fitted(label) : null;
      if (fit) { fit.back = id; playerSubs(-1); ownOn = id; ownShow(fit); return; }
      playerSubs(id);
      // Some players list tracks but undo a pick (VidLink): the same file then goes on Sahrae's own track.
      if (id >= 0 && !jw() && fileFor(label)) setTimeout(function () {
        if (no !== pickNo || ownFile) return;
        var t = nativeSubs()[id];
        if (t && t.mode === 'disabled') { ownOn = id; ownShow({ label: label, url: fileFor(label) }); }
      }, 1500);
    }
    function playerSubs(id) {
      var p = jw();
      if (p && p.setCurrentCaptions) { p.setCurrentCaptions(id < 0 ? 0 : id); return; }
      var h = hlsNow();
      if (h && h.subtitleTracks && h.subtitleTracks.length) { h.subtitleTrack = id; h.subtitleDisplay = id >= 0; return; }
      var v = vjs();
      if (v) { vsubs(v).forEach(function (t, i) { t.mode = i === id ? 'showing' : 'disabled'; }); return; }
      var tracks = nativeSubs();
      if (!tracks.length && extraSubs().length) { ownPick(id); return; }
      tracks.forEach(function (t, i) { t.mode = i === id ? 'showing' : 'disabled'; });
      // A track the player has not downloaded yet: fill it, once it has had a moment to.
      if (id >= 0 && tracks[id]) setTimeout(function () { fill(tracks[id]); }, 800);
    }

    // Subtitle size, for the players that draw subtitles themselves too.
    // Relative to the size each player already gives them (trackPrefs.CUE_SIZE).
    var SIZES = { S: '80%', M: '100%', L: '140%' };
    function subStyle(size) {
      var px = SIZES[size];
      if (!px) return;
      var css = 'video::cue{font-size:' + px + ' !important;}' +
        '.jw-text-track-cue,.vjs-text-track-cue div,.art-subtitle,.plyr__caption,.dplayer-subtitle{font-size:' + px + ' !important;}';
      try {
        var el = document.getElementById('sahrae-cues');
        if (!el) { el = document.createElement('style'); el.id = 'sahrae-cues'; (document.head || document.documentElement).appendChild(el); }
        el.textContent = css;
      } catch (e) {}
    }

    function seek(to) {
      if (typeof to !== 'number' || !(to >= 0)) return;
      var p = jwAny();
      if (p && p.seek) { try { p.seek(to); return; } catch (e) {} }
      var v = main();
      if (v) { try { v.currentTime = Math.min(to, v.duration - 0.5); } catch (e) {} }
    }

    function setQuality(id) {
      var p = jw();
      if (p) { p.setCurrentQuality(id); return; }
      var h = hlsNow();
      // nextLevel: the film plays on while the new size comes in. Measured on VidCore
      // (2026-12-19): currentLevel froze the film 3-16 s a pick and was hardly sooner.
      if (h) { h.nextLevel = id; return; }
      var v = vjs();
      if (v) list(v.qualityLevels()).forEach(function (l, i) { l.enabled = id === -1 || i === id; });
    }
    function setAudio(id) {
      var p = jw();
      if (p && p.setCurrentAudioTrack) { p.setCurrentAudioTrack(id); return; }
      var h = hlsNow();
      if (h) { h.audioTrack = id; return; }
      var v = vjs();
      if (v && v.audioTracks) list(v.audioTracks()).forEach(function (t, i) { t.enabled = i === id; });
    }

    var sent = '';
    function report() {
      var o;
      try { o = read(); } catch (e) { o = null; }
      var mv0 = main();
      if (!o && !mv0) return;
      o = o || { quality: [], qOn: -1, audio: [], aOn: -1, subs: [], sOn: -1 };
      o.subs = o.subs || [];
      usingOwn = false;
      if (!o.subs.length && mv0 && extraSubs().length) {
        usingOwn = true;
        o.subs = extraSubs().map(function (f, i) { return { id: i, label: f.label }; });
        o.sOn = ownOn;
      } else if (o.subs.length) {
        if (gapFile(o.subs)) o.subs = o.subs.concat([{ id: GAP, label: 'English' }]);
        if (ownFile) o.sOn = ownOn;
      }
      try { var mv = main(); o.real = mv && mv.videoHeight > 0 ? mv.videoHeight : 0; } catch (e) { o.real = 0; }
      // One size and nothing else is still said (`real`), so Sahrae can name it.
      if (o.quality.length < 2 && o.audio.length < 2 && !o.subs.length && !o.real) return;
      var s = JSON.stringify(o);
      if (s === sent) return;
      sent = s;
      up({ sahrae: 'frame-options', o: o });
    }
    setInterval(report, 2000);
    // And as soon as the film has a picture, or its size changes: no wait for the next look.
    ['loadedmetadata', 'playing', 'resize'].forEach(function (t) {
      document.addEventListener(t, function (e) { if (e.target && e.target.tagName === 'VIDEO') setTimeout(report, 60); }, true);
    });

    // ── The clock ──
    var lastT = -1;
    function clock(force) {
      if (warm) return;
      var v = main();
      if (!v || !(v.currentTime > 0)) return;
      if (!force && (v.paused || Math.abs(v.currentTime - lastT) < 0.25)) return;
      lastT = v.currentTime;
      up({ sahrae: 'frame-clock', t: v.currentTime, d: v.duration, paused: v.paused });
    }
    setInterval(function () { clock(false); }, 1000);
    document.addEventListener('pause', function (e) { if (e.target && e.target.tagName === 'VIDEO') clock(true); }, true);
    document.addEventListener('seeked', function (e) { if (e.target && e.target.tagName === 'VIDEO') clock(true); }, true);

    // ── Waiting out of sight ──
    var warm = window.name === 'sahrae-warm';
    var play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (!warm) return play.apply(this, arguments);
      this.muted = true;
      if (this.__sahraeHeld) return Promise.resolve();
      return play.apply(this, arguments);
    };
    function hush(e) {
      if (warm && e.target && e.target.tagName === 'VIDEO' && !e.target.muted) e.target.muted = true;
    }
    document.addEventListener('play', hush, true);
    document.addEventListener('volumechange', hush, true);
    document.addEventListener('playing', function (e) {
      var v = e.target;
      if (!warm || !v || v.tagName !== 'VIDEO') return;
      v.muted = true;
      v.__sahraeHeld = true;
      try { v.pause(); } catch (x) {}
      // Its first picture is here: a second feed racing the first can win now (SportsView).
      up({ sahrae: 'warm-ready' });
    }, true);
    // ── Sound from the start ──
    function voice(v) {
      if (warm || !v || v.__sahraeVoiced) return;
      // An advert (short) keeps whatever it had; the film or a live feed speaks.
      if (!(v.duration > 60)) return;
      v.__sahraeVoiced = true;
      try { var p = jwAny(); if (p && p.getMute && p.getMute()) p.setMute(false); } catch (x) {}
      try { if (v.muted) v.muted = false; if (v.volume === 0) v.volume = 1; } catch (x) {}
    }
    document.addEventListener('playing', function (e) { if (e.target && e.target.tagName === 'VIDEO') voice(e.target); }, true);
    document.addEventListener('durationchange', function (e) { var v = e.target; if (v && v.tagName === 'VIDEO' && !v.paused) voice(v); }, true);

    // The app's own helper may have said it plays once already, while it waited: said again
    // when the picture moves on screen.
    var woke = false;
    document.addEventListener('timeupdate', function (e) {
      if (!woke || !e.target || e.target.tagName !== 'VIDEO') return;
      woke = false;
      up({ sahrae: 'frame-playing' });
    }, true);
    function wake() {
      if (!warm) return;
      warm = false;
      woke = true;
      vids().forEach(function (v) {
        v.__sahraeHeld = false;
        v.muted = false;
        try {
          // A held live picture is behind: go to the edge of what has been published.
          var s = v.seekable;
          if (v.duration === Infinity && s && s.length) v.currentTime = Math.max(0, s.end(s.length - 1) - 4);
        } catch (x) {}
        try { var r = v.play(); if (r && r.catch) r.catch(function () {}); } catch (x) {}
      });
    }
    if (!warm && parent !== window.top) up({ sahrae: 'warm?' });

    // ── Sharpening, TV only (owner, 2026-12-09) ──
    // down {sahrae:'sharpen', level} (0 Off, 1 Sharp, 2 Sharper), up {sahrae:'sharpen-state', level, ok, why}.
    // A light unsharp mask on the film (an SVG convolution, run by the graphics chip),
    // for the soft pictures these servers send to a big TV. Only the film, never the
    // player's buttons; only at 720p or lower (owner, 2026-12-09), following the player's
    // quality changes; off by itself if the box starts dropping frames. Same numbers as
    // src/services/sharpen.ts.
    var SHARP = [0, 0.2, 0.45], sharpLevel = 0, sharpSlow = false, sharpWatch = 0;
    function sharpKernel(a) { var n = -a, c = 1 + 4 * a; return [0, n, 0, n, c, n, 0, n, 0].map(function (x) { return +x.toFixed(3); }).join(' '); }
    function sharpUrl(a) {
      var id = 'sahrae-sharp', m = document.getElementById(id + '-m');
      if (!m) {
        var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), fl = document.createElementNS(NS, 'filter');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none');
        [['id', id], ['x', '0'], ['y', '0'], ['width', '1'], ['height', '1'], ['color-interpolation-filters', 'sRGB']].forEach(function (p) { fl.setAttribute(p[0], p[1]); });
        m = document.createElementNS(NS, 'feConvolveMatrix');
        [['id', id + '-m'], ['order', '3'], ['divisor', '1'], ['edgeMode', 'duplicate'], ['preserveAlpha', 'true']].forEach(function (p) { m.setAttribute(p[0], p[1]); });
        fl.appendChild(m); svg.appendChild(fl);
        (document.body || document.documentElement).appendChild(svg);
      }
      m.setAttribute('kernelMatrix', sharpKernel(a));
      return 'url(#' + id + ')';
    }
    // 16:9 rows, by height or width, whichever says more: a wide 1080p film (1920x800) is 1080p.
    function sharpWanted(v) { var h = v.videoHeight || 0; return h > 0 && Math.round(Math.max(h, (v.videoWidth || 0) * 9 / 16)) <= 760; }
    function sharpOff(v) {
      if (v && v.__sahraeSharp) { v.style.filter = v.__sahraeSharpWas || ''; v.__sahraeSharp = false; }
      clearInterval(sharpWatch); sharpWatch = 0;
    }
    function sharpState(ok, why) { up({ sahrae: 'sharpen-state', level: ok ? sharpLevel : 0, ok: ok, why: why || '' }); }
    function sharpen(level) {
      sharpLevel = level === 1 || level === 2 ? level : 0;
      var v = film();
      if (!v) return; // not yet, or not the frame with the film: tried again as it plays
      if (!sharpLevel) { sharpOff(v); sharpState(true); return; }
      if (sharpSlow) { sharpState(false, 'slow'); return; }
      if (!(v.videoHeight > 0)) return; // its size is not known yet: tried again as it plays
      if (!sharpWanted(v)) { sharpOff(v); sharpState(false, 'hd'); return; }
      if (!v.__sahraeSharp) v.__sahraeSharpWas = v.style.filter || '';
      v.style.filter = sharpUrl(SHARP[sharpLevel]);
      v.__sahraeSharp = true;
      sharpState(true);
      // Ten seconds of playing at a time: over 8% of frames dropped and it goes off.
      clearInterval(sharpWatch);
      if (!v.getVideoPlaybackQuality) return;
      var q0 = v.getVideoPlaybackQuality(), played = 0;
      sharpWatch = setInterval(function () {
        if (!v.__sahraeSharp) { clearInterval(sharpWatch); return; }
        if (v.paused || document.hidden) return;
        played += 2;
        if (played < 10) return;
        var q = v.getVideoPlaybackQuality(), total = q.totalVideoFrames - q0.totalVideoFrames, lost = q.droppedVideoFrames - q0.droppedVideoFrames;
        q0 = q; played = 0;
        if (total > 60 && lost / total > 0.08) { sharpSlow = true; sharpOff(v); sharpState(false, 'slow'); }
      }, 2000);
    }
    document.addEventListener('playing', function (e) {
      if (sharpLevel && !sharpSlow && e.target && e.target.tagName === 'VIDEO' && !e.target.__sahraeSharp) sharpen(sharpLevel);
    }, true);
    // The player changed quality: on when it drops to 720p or lower, off when it rises.
    document.addEventListener('resize', function (e) {
      var v = e.target;
      if (!sharpLevel || sharpSlow || !v || v.tagName !== 'VIDEO' || v !== film() || !(v.videoHeight > 0)) return;
      if (sharpWanted(v) !== !!v.__sahraeSharp) sharpen(sharpLevel);
    }, true);

    // ── Volume boost (owner, 2026-11-20: "volume boost just like the CinemaOS server") ──
    // down {sahrae:'boost', g} (1 = normal, up to 3), up {sahrae:'boost-state', ok, g, why}.
    // The film's sound goes through a gain and a limiter, so loud scenes do not
    // crack. Only where it is safe: a stream the page plays from memory (blob:,
    // which is nearly every player here) or a file from this frame's own site. A
    // file from elsewhere would play SILENT through Web Audio, so it is left
    // alone and reported; and nothing is routed until the sound engine runs.
    var boostCtx = null, boostLevel = 1;
    function film() {
      var best = null;
      vids().forEach(function (v) { if (isFinite(v.duration) && v.duration > 60 && (!best || v.duration > best.duration)) best = v; });
      return best;
    }
    function boostable(v) {
      var s = v.currentSrc || v.src || '';
      if (!s) return false;
      if (s.indexOf('blob:') === 0) return true;
      try { return new URL(s, location.href).origin === location.origin; } catch (x) { return false; }
    }
    function boost(g) {
      boostLevel = Math.max(1, Math.min(3, g));
      var v = film();
      if (!v) return; // not the frame with the film
      if (v.__sahraeGain) {
        try { v.__sahraeGain.gain.setTargetAtTime(boostLevel, boostCtx.currentTime, 0.05); } catch (x) {}
        up({ sahrae: 'boost-state', ok: true, g: boostLevel });
        return;
      }
      if (boostLevel <= 1) { up({ sahrae: 'boost-state', ok: true, g: 1 }); return; }
      if (!boostable(v)) { up({ sahrae: 'boost-state', ok: false, why: 'source' }); return; }
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { up({ sahrae: 'boost-state', ok: false, why: 'engine' }); return; }
        boostCtx = boostCtx || new AC();
        var route = function () {
          if (boostCtx.state !== 'running') { up({ sahrae: 'boost-state', ok: false, why: 'engine' }); return; }
          if (v.__sahraeGain) return;
          var src = boostCtx.createMediaElementSource(v), gain = boostCtx.createGain(), lim = boostCtx.createDynamicsCompressor();
          lim.threshold.value = -3; lim.knee.value = 2; lim.ratio.value = 20; lim.attack.value = 0.003; lim.release.value = 0.15;
          gain.gain.value = boostLevel;
          src.connect(gain); gain.connect(lim); lim.connect(boostCtx.destination);
          v.__sahraeGain = gain;
          up({ sahrae: 'boost-state', ok: true, g: boostLevel });
        };
        if (boostCtx.state === 'running') route();
        else boostCtx.resume().then(route, function () { up({ sahrae: 'boost-state', ok: false, why: 'engine' }); });
      } catch (x) { up({ sahrae: 'boost-state', ok: false, why: 'engine' }); }
    }
    // A new film in this frame (the next episode) is boosted as the one before was.
    document.addEventListener('playing', function (e) {
      var v = e.target;
      if (warm || boostLevel <= 1 || !v || v.tagName !== 'VIDEO' || v.__sahraeGain) return;
      setTimeout(function () { if (film() === v) boost(boostLevel); }, 300);
    }, true);

    // ── Step down, never stall (owner, 2026-11-20: "move to the lower quality like Netflix,
    // without the film stalling") ──
    // A player held on one picture size (its own default, not the viewer's pick) cannot
    // step down when the line dips, so it stops and waits. On a real stall it is put on
    // Auto: it then adapts between the sizes the app left on its menu (HlsCap: never
    // below 720p, or 1080p on a 4K film) and climbs back as the line recovers.
    var viewerPicked = false, stallTimer = 0;
    function toAuto(v) {
      if (viewerPicked || v.__sahraeAuto) return false;
      var p = jw();
      if (p) {
        var q = list(p.getQualityLevels());
        if (q.length > 1 && /auto/i.test(String((q[0] && q[0].label) || '')) && p.getCurrentQuality() !== 0) { p.setCurrentQuality(0); return (v.__sahraeAuto = true); }
        return false;
      }
      var h = hlsNow();
      if (h) {
        // nextLevel -1 is Auto, from the next segment: no flush of what is already loaded.
        if (!h.autoLevelEnabled && h.levels && h.levels.length > 1) { h.nextLevel = -1; return (v.__sahraeAuto = true); }
        return false;
      }
      var j = vjs();
      if (j) {
        var l = list(j.qualityLevels());
        if (l.length > 1 && !l.every(function (x) { return x.enabled; })) { l.forEach(function (x) { x.enabled = true; }); return (v.__sahraeAuto = true); }
      }
      return false;
    }
    document.addEventListener('waiting', function (e) {
      var v = e.target;
      // The film, under way, not a seek (a seek waits for its new place, as it should).
      if (warm || !v || v.tagName !== 'VIDEO' || v.seeking || !(v.currentTime > 3) || film() !== v) return;
      clearTimeout(stallTimer);
      stallTimer = setTimeout(function () {
        if (v.readyState >= 3 || v.paused || v.seeking) return;
        var done = false;
        try { done = toAuto(v); } catch (x) {}
        if (done) setTimeout(report, 400);
      }, 1200);
    }, true);

    // ── Touched: Sahrae's bar comes back in full screen (a touch on a server's picture
    // never reaches Sahrae's page, which is another document) ──
    var touched = 0, px = -1, py = -1;
    // Only a person: a player that fires its own (untrusted) mouse events, or a "move" that
    // did not move, kept Sahrae's full-screen bar awake for good on some servers (2026-12-09).
    function poke(e) {
      if (warm || (e && e.isTrusted === false)) return;
      if (e && e.type === 'mousemove') {
        if (Math.abs(e.clientX - px) < 4 && Math.abs(e.clientY - py) < 4) return;
        px = e.clientX; py = e.clientY;
      }
      var n = Date.now();
      if (n - touched < 700) return;
      touched = n;
      up({ sahrae: 'frame-touch' });
    }
    document.addEventListener('pointerdown', poke, true);
    document.addEventListener('touchstart', poke, { capture: true, passive: true });
    document.addEventListener('mousemove', poke, { capture: true, passive: true });

    window.addEventListener('message', function (e) {
      var d = e.data;
      if (!d || typeof d !== 'object' || typeof d.sahrae !== 'string') return;
      if (e.source === parent) {
        // The player helper passes everything from above on to the frames below.
        if (d.sahrae === 'set-quality' && typeof d.id === 'number') { viewerPicked = d.id !== -1; try { setQuality(d.id); } catch (x) {} setTimeout(report, 400); }
        else if (d.sahrae === 'set-audio' && typeof d.id === 'number') { try { setAudio(d.id); } catch (x) {} setTimeout(report, 400); }
        else if (d.sahrae === 'set-subs' && typeof d.id === 'number') { try { setSubs(d.id); } catch (x) {} setTimeout(report, 400); }
        else if (d.sahrae === 'sub-shift' && typeof d.id === 'number') { try { setShift(d.id); } catch (x) {} }
        else if (d.sahrae === 'sub-style' && typeof d.size === 'string') subStyle(d.size);
        else if (d.sahrae === 'sub-text' && typeof d.url === 'string') gotText(d.url, d.text);
        else if (d.sahrae === 'sub-files') { takeSahraeSubs(d.list); setTimeout(report, 300); }
        else if (d.sahrae === 'seek' && typeof d.to === 'number') { seek(d.to); setTimeout(function () { clock(true); }, 300); }
        else if (d.sahrae === 'options?') { sent = ''; report(); }
        else if (d.sahrae === 'wake') wake();
        else if (d.sahrae === 'warm-yes') warm = true;
        else if (d.sahrae === 'boost' && typeof d.g === 'number') boost(d.g);
        else if (d.sahrae === 'sharpen' && typeof d.level === 'number') sharpen(d.level);
      } else if (d.sahrae === 'frame-options' || d.sahrae === 'frame-clock' || d.sahrae === 'boost-state' || d.sahrae === 'sharpen-state' || d.sahrae === 'frame-touch' || d.sahrae === 'sub-text?' || d.sahrae === 'warm-ready') {
        up(d);
      } else if (d.sahrae === 'warm?' && warm && e.source) {
        try { e.source.postMessage({ sahrae: 'warm-yes' }, '*'); } catch (x) {}
      }
    });
  } catch (e) {}
})();
