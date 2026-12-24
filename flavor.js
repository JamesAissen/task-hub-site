/* ============================================================
   flavor.js — Daily Flavor card, plus clock/temperature touches

   Daily Flavor fetches its own content for today's date (Central)
   straight from free public sources. It does not depend on the
   morning brief, and there is no built-in content to fall back on:
   a source that has nothing for today is left out, and with no
   sources at all the card stays hidden.

     Today in history, Music birthdays   Wikipedia "On this day"
     Quote of the day                    Wikiquote
     Word of the day                     Wiktionary
     Audio & music                       ProSoundWeb headlines
     Iowa & local                        Little Village headlines

   Today's items are kept in localStorage (cst_flavor_v1) so each
   source is asked once a day. Headlines already shown on an earlier
   day are remembered and skipped.
   ============================================================ */
(function () {
  "use strict";

  var DUR = 15000, RETRY = 15 * 60 * 1000, KEY = "cst_flavor_v1";
  var ORDER = ["history", "born", "quote", "word", "audio", "iowa"];
  var COLORS = {
    history: "var(--cyan)", born: "#b98bff", quote: "#b98bff",
    word: "var(--green)", audio: "var(--cyan)", iowa: "var(--amber)"
  };
  var TAGS = {
    history: "Today in history", born: "Music birthdays", quote: "Quote of the day",
    word: "Word of the day", audio: "Audio & music", iowa: "Iowa & local"
  };
  var MONTHS = ["January","February","March","April","May","June","July",
                "August","September","October","November","December"];

  function today() { return new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" }); }
  function parts(d) { var p = d.split("-"); return { y: +p[0], m: +p[1], d: +p[2], mm: p[1], dd: p[2] }; }

  function load() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    if (!s || typeof s !== "object") s = {};
    if (!Array.isArray(s.seen)) s.seen = [];
    if (s.date !== today() || !s.items) { s.date = today(); s.items = {}; }
    return s;
  }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }

  function getJson(url) {
    // A source that hangs must not hold up the others.
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 12000);
    return fetch(url, { signal: ctl.signal })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .finally(function () { clearTimeout(t); });
  }
  // Parsed in an inert document, so nothing in the source HTML can run or load.
  function dom(html) { return new DOMParser().parseFromString(html, "text/html"); }
  function clean(s) { return String(s || "").replace(/\s+/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim(); }

  function wikiDay(kind, p) {
    return getJson("https://en.wikipedia.org/api/rest_v1/feed/onthisday/" + kind + "/" + p.mm + "/" + p.dd)
      .then(function (d) { return d[kind] || []; });
  }
  function dayLink(p) { return "https://en.wikipedia.org/wiki/" + MONTHS[p.m - 1] + "_" + p.d; }
  function wikiPage(site, page) {
    return getJson("https://" + site + ".org/w/api.php?action=parse&format=json&formatversion=2&prop=text&origin=*&page=" +
      encodeURIComponent(page)).then(function (d) {
        if (!d.parse) throw new Error("no page");
        var doc = dom(d.parse.text);
        doc.querySelectorAll("style,script,audio").forEach(function (n) { n.remove(); });
        doc.querySelectorAll("br").forEach(function (n) { n.replaceWith(" "); });
        return doc;
      });
  }
  function headline(site, src) {
    return function (p, s) {
      return getJson("https://" + site + "/wp-json/wp/v2/posts?per_page=20&_fields=date,title,link").then(function (list) {
        var now = new Date(s.date + "T12:00:00").getTime();
        var post = list.filter(function (x) {
          return /^https:\/\//.test(x.link) && s.seen.indexOf(x.link) < 0 &&
                 now - new Date(x.date).getTime() < 7 * 864e5;
        })[0];
        if (!post) throw new Error("nothing new");
        s.seen = s.seen.concat(post.link).slice(-200);
        return { text: clean(dom(post.title.rendered).body.textContent), src: src, link: post.link };
      });
    };
  }

  var GRIM = /\b(kill|killed|killing|kills|massacre|murder|murdered|genocide|executed|bomb|bombing|crash|crashes|crashed|dead|deaths|shooting|shot)\b/i;
  var MUSIC = /\b(singer|composer|pianist|musician|songwriter|guitarist|drummer|conductor|bassist|organist|violinist)\b/i;

  var SOURCES = {
    history: function (p) {
      return wikiDay("selected", p).then(function (l) {
        var ok = l.filter(function (x) { return !GRIM.test(x.text); });
        if (!ok.length) throw new Error("none");
        var x = ok[p.y % ok.length];   // a different one each year
        return { text: x.year + ": " + clean(x.text), src: "Wikipedia", link: dayLink(p) };
      });
    },
    born: function (p) {
      return wikiDay("births", p).then(function (l) {
        var m = l.filter(function (x) { return MUSIC.test(x.text); });
        if (!m.length) throw new Error("none");
        var out = [], step = Math.max(1, Math.floor(m.length / 3));
        for (var k = 0; k < Math.min(3, m.length); k++) out.push(m[(p.y + k * step) % m.length]);
        out.sort(function (a, b) { return a.year - b.year; });
        return { src: "Wikipedia", link: dayLink(p), text: out.map(function (x) {
          return clean(x.text).replace(/ \(died[^)]*\)/, "") + " (" + x.year + ")";
        }).join("; ") };
      });
    },
    quote: function (p) {
      var page = "Wikiquote:Quote of the day/" + MONTHS[p.m - 1] + " " + p.d + ", " + p.y;
      return wikiPage("en.wikiquote", page).then(function (doc) {
        var m = clean(doc.body.textContent).match(/“\s*(.+)\s*”\s*[—–~-]+\s*(.+?)\s*[~—-]*$/);
        if (!m || m[1].length > 420 || m[2].length > 90) throw new Error("no usable quote");
        return { text: "“" + m[1].trim() + "” - " + m[2], src: "Wikiquote",
                 link: "https://en.wikiquote.org/wiki/" + encodeURIComponent(page.replace(/ /g, "_")) };
      });
    },
    word: function (p) {
      return wikiPage("en.wiktionary", "Wiktionary:Word of the day/" + p.y + "/" + MONTHS[p.m - 1] + " " + p.d).then(function (doc) {
        var w = doc.getElementById("WOTD-rss-title"), li = doc.querySelector("#WOTD-rss-description li");
        if (!w || !li) throw new Error("no word");
        li.querySelectorAll("ul,dl,ol").forEach(function (n) { n.remove(); });
        var word = clean(w.textContent);
        return { text: word + ": " + clean(li.textContent), src: "Wiktionary",
                 link: "https://en.wiktionary.org/wiki/" + encodeURIComponent(word.replace(/ /g, "_")) };
      });
    },
    audio: headline("www.prosoundweb.com", "ProSoundWeb"),
    iowa: headline("littlevillagemag.com", "Little Village")
  };

  var state = null, slides = [], at = 0, timer = null, busy = false, lastTry = 0, tries = 0, el = null;

  function build() {
    var grid = document.querySelector(".grid");
    if (!grid || document.getElementById("flavor-card")) return;
    var card = document.createElement("div");
    card.className = "card col-12";
    card.id = "flavor-card";
    card.style.display = "none";
    var btn = 'style="width:36px;height:36px;border:1px solid var(--line);background:transparent;color:var(--muted);border-radius:7px;cursor:pointer;"';
    card.innerHTML =
      '<h2><span class="dot"></span>Daily Flavor' +
      '<a class="hdr-note" id="flv-src" target="_blank" rel="noopener" style="margin-left:auto;"></a></h2>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px;">' +
        '<span id="flv-tag" style="font-size:10px;letter-spacing:1.5px;text-transform:uppercase;font-weight:700;' +
          'padding:3px 10px;border-radius:6px;border:1px solid var(--line);"></span>' +
        '<span style="display:flex;gap:6px;"><button type="button" id="flv-prev" aria-label="Previous" ' + btn + '>‹</button>' +
          '<button type="button" id="flv-next" aria-label="Next" ' + btn + '>›</button></span>' +
      '</div>' +
      '<div id="flv-text" style="font-size:16px;line-height:1.5;min-height:48px;overflow-wrap:anywhere;"></div>' +
      '<div id="flv-count" style="font-size:12px;color:var(--muted);text-align:center;margin-top:10px;"></div>';
    grid.appendChild(card);
    el = { card: card };
    ["src", "tag", "text", "count", "prev", "next"].forEach(function (k) { el[k] = document.getElementById("flv-" + k); });
    el.prev.onclick = function () { go(at - 1); };
    el.next.onclick = function () { go(at + 1); };

    state = load();
    refresh();
    fill();
    setInterval(tick, 60000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) tick(); });
    window.addEventListener("online", function () { lastTry = 0; tick(); });
  }

  function refresh() {
    var cur = slides[at] && slides[at].key;
    slides = ORDER.filter(function (k) { return state.items[k]; }).map(function (k) {
      var s = state.items[k];
      return { key: k, text: s.text, src: s.src, link: s.link };
    });
    at = Math.max(0, slides.findIndex(function (s) { return s.key === cur; }));
    el.card.style.display = slides.length ? "" : "none";
    if (slides.length) paint();
    cycle();
  }
  function cycle() {
    clearInterval(timer);
    timer = setInterval(function () { if (slides.length) { at = (at + 1) % slides.length; paint(); } }, DUR);
  }
  function paint() {
    var s = slides[at];
    el.tag.textContent = TAGS[s.key]; el.tag.style.color = COLORS[s.key];
    el.text.textContent = s.text;
    el.src.textContent = s.src; el.src.href = s.link;
    el.count.textContent = (at + 1) + " of " + slides.length;
  }
  function go(n) { if (!slides.length) return; at = (n + slides.length) % slides.length; paint(); cycle(); }

  // One source at a time: a handful of small requests, once a day.
  function fill() {
    if (busy) return;
    busy = true; lastTry = Date.now(); tries++;
    var s = state, p = parts(s.date);
    ORDER.filter(function (k) { return !s.items[k]; }).reduce(function (chain, k) {
      return chain.then(function () { return SOURCES[k](p, s); }).then(function (item) {
        s.items[k] = item;
        if (s === state) { save(s); refresh(); }
      }).catch(function () {});       // nothing from this source today: leave it out
    }, Promise.resolve()).then(function () { busy = false; });
  }
  function tick() {
    // A missed source is tried again after a minute, a few times, then every 15.
    if (state.date !== today()) { state = load(); refresh(); lastTry = 0; tries = 0; }
    var wait = tries < 4 ? 55000 : RETRY;
    if (ORDER.some(function (k) { return !state.items[k]; }) && Date.now() - lastTry >= wait) fill();
  }

  /* ---------- UI enhancements: clock spacing + Celsius readouts ---------- */

  function injectStyles() {
    if (document.getElementById("flv-enhance-css")) return;
    var st = document.createElement("style");
    st.id = "flv-enhance-css";
    st.textContent =
      ".clock{padding:8px 4px 0 24px;}" +
      ".clock .time{letter-spacing:1px;}" +
      ".clock .zone{margin-top:7px;}" +
      ".wx-c{font-size:15px;color:var(--muted);text-align:right;margin-top:3px;font-variant-numeric:tabular-nums;}";
    document.head.appendChild(st);
  }

  function addCelsius() {
    document.querySelectorAll(".wx-top").forEach(function (top) {
      var t = top.querySelector(".wx-temp");
      if (!t) return;
      var f = parseInt((t.textContent || "").replace(/[^\d-]/g, ""), 10);
      if (isNaN(f)) return;
      var c = Math.round((f - 32) * 5 / 9);
      var holder = t.parentElement === top ? t : t.parentElement;
      var cEl = holder.querySelector(".wx-c");
      if (t.parentElement === top) {
        var wrap = document.createElement("div");
        top.replaceChild(wrap, t);
        wrap.appendChild(t);
        holder = wrap;
        cEl = null;
      }
      if (!cEl) {
        cEl = document.createElement("div");
        cEl.className = "wx-c";
        holder.appendChild(cEl);
      }
      cEl.textContent = c + "°C";
    });
  }

  function hookWeatherRepaints() {
    // paintWx rewrites the temp HTML on data render + every 15s cycle;
    // wrap it so the Celsius line is re-added after each repaint.
    if (typeof window.paintWx === "function" && !window.paintWx.__flvWrapped) {
      var orig = window.paintWx;
      var wrapped = function (el, w) {
        orig(el, w);
        setTimeout(function () { applyLive(); }, 420);
      };
      wrapped.__flvWrapped = true;
      window.paintWx = wrapped;
    }
  }

  /* ---------- live current temperature (Open-Meteo, no key) ---------- */

  var COORDS = {
    "Clarksville": [42.7802, -92.6681],
    "Prairie du Chien": [43.0517, -91.1412],
    "Duluth": [46.7867, -92.1005]
  };
  var LIVE = {};   // town -> current temp °F

  function applyLive() {
    document.querySelectorAll(".wx-top").forEach(function (top) {
      var townEl = top.querySelector(".wx-town");
      var t = top.querySelector(".wx-temp");
      if (!townEl || !t) return;
      var town = (townEl.textContent || "").trim();
      var live = LIVE[town];
      if (live == null) return;
      var shown = parseInt((t.textContent || "").replace(/[^\d-]/g, ""), 10);
      if (shown === live) return;
      t.innerHTML = live + "&deg;<small>F</small>";
      t.title = "Live current temperature";
    });
    addCelsius();
  }

  function fetchLive() {
    Object.keys(COORDS).forEach(function (town) {
      var c = COORDS[town];
      fetch("https://api.open-meteo.com/v1/forecast?latitude=" + c[0] +
            "&longitude=" + c[1] +
            "&current=temperature_2m&temperature_unit=fahrenheit")
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.current && typeof d.current.temperature_2m === "number") {
            LIVE[town] = Math.round(d.current.temperature_2m);
            applyLive();
          }
        })
        .catch(function () {});   // offline/API down: keep showing brief temps
    });
  }

  function enhance() {
    injectStyles();
    addCelsius();
    hookWeatherRepaints();
    fetchLive();
    setInterval(fetchLive, 10 * 60 * 1000);   // refresh every 10 minutes
    // retry briefly in case the brief data paints after us
    var tries = 0;
    var iv = setInterval(function () {
      addCelsius();
      applyLive();
      hookWeatherRepaints();
      if (++tries >= 5) clearInterval(iv);
    }, 1000);
  }

  function start() { build(); enhance(); }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
