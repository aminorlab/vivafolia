/* Vivafolia v1 — landing page logic (design A). No framework, no build step.
 * Data: window.VIVAFOLIA_DATA from js/data.js. See docs/CONTEXT.md and docs/DESIGN.md. */
(function () {
  'use strict';

  var D = window.VIVAFOLIA_DATA;
  var PAGE_SIZE = 6;
  var STORAGE_KEY = 'vivafolia.destination';
  var MONTHS = [['jan', 'Jan', 'January'], ['feb', 'Feb', 'February'], ['mar', 'Mar', 'March'], ['apr', 'Apr', 'April'], ['may', 'May', 'May'], ['jun', 'Jun', 'June'], ['jul', 'Jul', 'July'], ['aug', 'Aug', 'August'], ['sep', 'Sep', 'September'], ['oct', 'Oct', 'October'], ['nov', 'Nov', 'November'], ['dec', 'Dec', 'December']];
  var FALLBACK_TILE = { sg: '#D95D45', my: '#286C70', kr: '#E98243' };

  // ---------- lookups ----------
  var COUNTRY = {};
  D.countries.forEach(function (c) { COUNTRY[c.id] = c; });
  // Cities and regions are not stored: they come from the listings' addresses (locality / admin area).
  function slug(t) { return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  var PLACES = [], seen = {};
  D.listings.forEach(function (x) {
    var a = x.address || {}, cn = D.countries.filter(function (c) { return c.id === x.country; })[0];
    if (a.scope === 'country') return;
    if (a.locality && a.locality !== cn.name && !seen['city:' + x.country + a.locality]) {
      seen['city:' + x.country + a.locality] = 1;
      PLACES.push({ id: 'city:' + slug(a.locality), kind: 'City', name: a.locality, country: x.country, region: a.area && a.area !== a.locality ? a.area : '', aliases: [] });
    }
    if (a.area && a.area !== a.locality && !seen['region:' + x.country + a.area]) {
      seen['region:' + x.country + a.area] = 1;
      PLACES.push({ id: 'region:' + slug(a.area), kind: 'Region', name: a.area, country: x.country, region: '', aliases: [] });
    }
  });
  PLACES = PLACES.concat(D.countries.map(function (c) {
    return { id: 'country:' + c.id, kind: 'Country', name: c.name, country: c.id, region: '', aliases: c.id === 'kr' ? ['korea'] : [] };
  }));
  var PLACE = {};
  PLACES.forEach(function (p) { PLACE[p.id] = p; });
  var LISTINGS = D.listings.slice().sort(function (a, b) { return a.sort.localeCompare(b.sort); });

  // ---------- helpers ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function $(id) { return document.getElementById(id); }
  function monthFull(id) { var m = MONTHS.find(function (x) { return x[0] === id; }); return m ? m[2] : ''; }
  function moodLabel(id) { var c = D.categories[id]; return c ? c.label : ''; }
  function formatChecked(iso) {
    var d = new Date(iso + 'T00:00:00');
    return isNaN(d) ? iso : d.getDate() + ' ' + MONTHS[d.getMonth()][1] + ' ' + d.getFullYear();
  }

  var ICON = {
    pin: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>',
    cal: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
    spark: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/></svg>',
    search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
    chev: '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg>',
    region: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 7l6-3 6 3 6-3v13l-6 3-6-3-6 3z"/><path d="M9 4v13M15 7v13"/></svg>',
    globe: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>',
    check: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 8.5l3 3 7-7"/></svg>',
    down: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M8 3v10M4 9l4 4 4-4"/></svg>',
    leaf: '<svg width="220" height="220" viewBox="0 0 300 300" aria-hidden="true"><path d="M130 290C40 250 10 160 40 40c80 40 110 130 90 250z" fill="#fff"/><path d="M150 290c10-110 60-190 130-230 20 110-30 200-130 230z" fill="#fff"/></svg>'
  };

  // ---------- where the visitor starts ----------
  // Production: use the visitor's country from the server/CDN (e.g. a geo-IP header).
  // This static build approximates it from the browser time zone. Add ?visitor=elsewhere (or ?visitor=jp) to test.
  function detectHome() {
    var v = new URLSearchParams(location.search).get('visitor');
    if (v) return COUNTRY[v] ? v : 'all';
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* ignore */ }
    var hit = D.countries.find(function (c) { return c.tz.indexOf(tz) !== -1; });
    return hit ? hit.id : 'all';
  }
  function loadSaved() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (e) { return null; } }
  function saveChoice() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ country: state.country, place: state.place })); } catch (e) { /* storage unavailable */ } }

  var home = detectHome();
  var params = new URLSearchParams(location.search);
  var saved = loadSaved();
  var state = { country: 'all', place: null, month: null, mood: null, tab: null, kind: 'all', fest: null, q: '', navQ: '', navOpen: false, expanded: false, source: 'default', remembered: false, activeSug: 0 };

  (function initState() {
    var c = params.get('country');
    if (c && (c === 'all' || COUNTRY[c])) {
      state.country = c; state.source = 'url';
      var p = params.get('place'); if (p && PLACE[p] && PLACE[p].country === c) state.place = p;
    } else if (saved && (saved.country === 'all' || COUNTRY[saved.country])) {
      state.country = saved.country; state.source = 'saved';
      if (saved.place && PLACE[saved.place] && PLACE[saved.place].country === saved.country) state.place = saved.place;
    } else if (home !== 'all') {
      state.country = home; state.source = 'location';
    }
    var m = params.get('month'); if (m && monthFull(m)) state.month = m;
    var md = params.get('category'); if (md && moodLabel(md)) state.mood = md;
    var k = params.get('kind'); if (k === 'festival' || k === 'event') state.kind = k;
    state.tab = state.country === 'all' ? 'where' : 'when';
  })();

  // ---------- derived data ----------
  function selectedPlace() {
    var p = state.place && PLACE[state.place];
    return p && p.kind !== 'Country' && p.country === state.country ? p : null;
  }
  function matchesPlace(p, x) {
    var wide = x.address && x.address.scope === 'country';
    if (p.kind === 'City') return x.country === p.country && (wide || x.city === p.name);
    if (p.kind === 'Region') return x.country === p.country && (wide || x.region === p.name);
    return x.country === p.country;
  }
  function matchesPlaceStrict(p, x) { return x.country === p.country && x.city === p.name; }
  function inScope() {
    var xs = state.country === 'all' ? LISTINGS : LISTINGS.filter(function (x) { return x.country === state.country; });
    var p = selectedPlace();
    return p ? xs.filter(function (x) { return matchesPlace(p, x); }) : xs;
  }
  function byMonth(x) { return !state.month || x.months.indexOf(state.month) !== -1; }
  function byMood(x) { return !state.mood || x.category === state.mood; }
  function byKind(x) { return state.kind === 'all' || (state.kind === 'festival' ? x.kind === 'Festival' : x.kind !== 'Festival'); }
  function byFest(x) { return !state.fest || x.name === state.fest || x.partOf === state.fest; }
  function results() { return inScope().filter(byMonth).filter(byMood).filter(byKind).filter(byFest); }

  function placeLabel() {
    var p = selectedPlace();
    if (state.country === 'all') return 'All destinations';
    return p ? p.name + ', ' + COUNTRY[state.country].name : COUNTRY[state.country].name;
  }
  function picksPlaceLabel() { return state.country === 'all' ? 'All ' + D.countries.length + ' countries' : placeLabel(); }

  function suggestions(q) {
    var t = (q || '').trim().toLowerCase();
    if (!t) return [];
    var rank = { City: 0, Region: 1, Country: 2 };
    return PLACES.filter(function (p) {
      return p.name.toLowerCase().indexOf(t) !== -1 || (p.aliases || []).some(function (a) { return a.indexOf(t) === 0; });
    }).sort(function (a, b) {
      var sa = a.name.toLowerCase().indexOf(t) === 0 ? 0 : 1, sb = b.name.toLowerCase().indexOf(t) === 0 ? 0 : 1;
      return (sa - sb) || (rank[a.kind] - rank[b.kind]);
    }).slice(0, 6).map(function (p) {
      return {
        p: p,
        meta: p.kind === 'Country' ? 'Country' : p.kind + ' · ' + (p.region ? p.region + ', ' : '') + COUNTRY[p.country].name,
        n: LISTINGS.filter(function (x) { return matchesPlace(p, x); }).length
      };
    });
  }

  // ---------- actions ----------
  function setDestination(country, place, byUser) {
    state.country = country; state.place = place || null; state.fest = null; state.expanded = false;
    if (byUser) {
      state.source = 'user';
      saveChoice();
      state.remembered = country !== 'all' && country !== home;
    }
  }
  function goPlace(p) {
    setDestination(p.country, p.kind === 'Country' ? null : p.id, true);
    state.q = ''; state.navQ = ''; state.navOpen = false; state.activeSug = 0;
  }
  function clearAll() {
    setDestination('all', null, true);
    state.month = null; state.mood = null; state.kind = 'all'; state.fest = null; state.remembered = false;
  }

  // ---------- rendering ----------
  function suggestList(list, q, scope, flat) {
    var items = list.map(function (s, i) {
      var icon = s.p.kind === 'City' ? ICON.pin : s.p.kind === 'Region' ? ICON.region : ICON.globe;
      return '<li><button type="button" role="option" class="suggest__opt' + (i === state.activeSug ? ' is-active' : '') + '" aria-selected="' + (i === state.activeSug) + '" data-action="place" data-id="' + esc(s.p.id) + '">' +
        '<span class="suggest__icon">' + icon + '</span>' +
        '<span class="suggest__text"><span class="suggest__name">' + esc(s.p.name) + '</span><span class="suggest__meta">' + esc(s.meta) + '</span></span>' +
        '<span class="suggest__count">' + s.n + ' listed</span></button></li>';
    }).join('');
    if (!list.length) {
      items = '<li class="suggest__empty">Nothing listed for “' + esc(q.trim()) + '” yet. <a href="#suggest">Suggest an event there</a></li>';
    }
    return '<ul class="suggest' + (flat ? ' suggest--flat' : '') + '" role="listbox" id="' + scope + '-listbox" aria-label="Destinations">' + items + '</ul>';
  }

  function renderPicker() {
    var html = '<button type="button" class="picker__btn" aria-expanded="' + state.navOpen + '" aria-haspopup="dialog" data-action="toggle-picker">' +
      ICON.pin + '<span>' + esc(placeLabel()) + '</span>' + ICON.chev + '</button>';
    if (state.navOpen) {
      html += '<div class="picker__pop" role="dialog" aria-label="Choose a destination">' +
        '<label class="search search--small">' + ICON.search + '<span class="visually-hidden">Search a city, region or country</span>' +
        '<input id="nav-q" type="search" placeholder="Search a city, region or country" autocomplete="off" value="' + esc(state.navQ) + '" aria-controls="nav-listbox"></label>' +
        '<div id="nav-results">' + pickerList() + '</div>' +
        '<a class="picker__more" href="#suggest">More destinations coming · Suggest one</a></div>';
    }
    $('picker').innerHTML = html;
  }
  function pickerList() {
    if (state.navQ.trim()) return suggestList(suggestions(state.navQ), state.navQ, 'nav', true);
    var regions = [];
    D.countries.forEach(function (c) { if (regions.indexOf(c.region) === -1) regions.push(c.region); });
    var html = '<button type="button" class="picker__item" aria-current="' + (state.country === 'all') + '" data-action="country" data-id="all"><span>All destinations</span><span>' + LISTINGS.length + ' listed</span></button>';
    regions.forEach(function (r) {
      html += '<div class="picker__group-label">' + esc(r) + '</div>';
      D.countries.filter(function (c) { return c.region === r; }).forEach(function (c) {
        var n = LISTINGS.filter(function (x) { return x.country === c.id; }).length;
        html += '<button type="button" class="picker__item" aria-current="' + (state.country === c.id) + '" data-action="country" data-id="' + c.id + '"><span>' + esc(c.name) + '</span><span>' + n + ' listed</span></button>';
      });
    });
    return html;
  }

  function renderNotices() {
    var html = '';
    if (state.source === 'location' && state.country === home && !selectedPlace()) {
      html += '<p class="notice">' + ICON.pin + 'Showing ' + esc(COUNTRY[home].name) + ' because you seem to be browsing from there. <button type="button" class="link-btn" data-action="country" data-id="all">See all destinations</button></p>';
    }
    if (state.remembered && state.country !== 'all') {
      html += '<p class="notice notice--ok">' + ICON.check + 'Got it — we’ll open on ' + esc(placeLabel()) + ' next time you visit. Change it any time from the destination menu.</p>';
    }
    $('notices').innerHTML = html;
  }

  function renderFinder() {
    var tabs = [['when', 'I have dates', ICON.cal], ['where', 'I know where', ICON.pin], ['mood', 'Inspire me', ICON.spark]];
    var html = '<div class="finder__tabs" role="tablist" aria-label="How do you want to search?">' + tabs.map(function (t) {
      return '<button type="button" role="tab" id="tab-' + t[0] + '" class="tab" aria-selected="' + (state.tab === t[0]) + '" aria-controls="finder-panel" data-action="tab" data-tab="' + t[0] + '">' + t[2] + t[1] + '</button>';
    }).join('') + '</div>';
    html += '<div class="finder__body"><div class="finder__panel" id="finder-panel" role="tabpanel" aria-labelledby="tab-' + state.tab + '">';
    if (state.tab === 'when') {
      html += '<span class="finder__label">When are you travelling?</span><div class="months">' + MONTHS.map(function (m) {
        return '<button type="button" class="chip" aria-pressed="' + (state.month === m[0]) + '" aria-label="' + m[2] + '" data-action="month" data-id="' + m[0] + '">' + m[1] + '</button>';
      }).join('') + '</div>';
    } else if (state.tab === 'where') {
      html += '<label class="finder__label" for="where-q">Where are you headed?</label>' +
        '<div class="search">' + ICON.pin + '<input id="where-q" type="search" placeholder="City, region or country" autocomplete="off" value="' + esc(state.q) + '" aria-controls="where-listbox"></div>' +
        '<div id="where-suggest">' + whereSuggest() + '</div>';
    } else {
      html += '<span class="finder__label">What are you into?</span><div class="chips">' + Object.keys(D.categories).map(function (id) {
        var m = D.categories[id];
        return '<button type="button" class="chip chip--cat" aria-pressed="' + (state.mood === id) + '" data-action="mood" data-id="' + id + '"><span class="chip__icon" style="background:' + m.bg + '" aria-hidden="true"><svg viewBox="0 0 48 48">' + m.svg + '</svg></span>' + esc(m.label) + '</button>';
      }).join('') + '</div>';
    }
    var n = results().length;
    html += '</div><a class="btn btn--teal" href="#results" data-action="see">See ' + plural(n, 'listing') + ' ' + ICON.down + '</a></div>';
    $('finder').innerHTML = html;
  }
  function whereSuggest() {
    if (state.q.trim()) return suggestList(suggestions(state.q), state.q, 'where', false);
    var sp = selectedPlace();
    var counts = {};
    LISTINGS.forEach(function (x) { PLACES.forEach(function (p) { if (p.kind === 'City' && matchesPlaceStrict(p, x)) counts[p.id] = (counts[p.id] || 0) + 1; }); });
    var cities = PLACES.filter(function (p) { return p.kind === 'City' && counts[p.id] && (state.country === 'all' || p.country === state.country); })
      .sort(function (a, b) { return counts[b.id] - counts[a.id] || a.name.localeCompare(b.name); }).slice(0, 4).map(function (p) { return p.id; });
    var popular = (state.country === 'all' ? ['country:sg'] : []).concat(cities);
    return '<div class="chips"><span class="chips__label">Popular:</span>' + popular.map(function (id) {}).join('') + '</div>';
  }

  function tileHTML(c) {
    var xs = LISTINGS.filter(function (x) { return x.country === c.id; });
    var f = xs.filter(function (x) { return x.kind === 'Festival'; }).length;
    var media = c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy">' : '<span class="tile__fallback" style="background:' + (FALLBACK_TILE[c.id] || '#244B50') + '">' + ICON.leaf + '</span>';
    return '<button type="button" class="tile" data-action="country" data-id="' + c.id + '">' + media +
      '<span class="tile__body"><span class="tile__name">' + esc(c.name) + '</span>' +
      '<span class="tile__meta">' + plural(f, 'festival') + ' · ' + plural(xs.length - f, 'event') + '</span>' +
      (xs[0] ? '<span class="tile__meta"><b>Next:</b> ' + esc(xs[0].name) + '</span>' : '') + '</span></button>';
  }

  function dateTile(x) {
    var cat = D.categories[x.category] || D.categories.lights;
    var inner = x.status === 'tba'
      ? '<span class="datetile__tba">TBA</span>'
      : '<span class="datetile__date"><span class="datetile__day">' + esc(x.day) + '</span><span class="datetile__mon">' + esc(x.month) + '</span></span>';
    return '<span class="datetile" role="img" aria-label="' + esc(x.type + (x.day ? ', starts ' + x.day + ' ' + x.month : ', dates to be announced')) + '" style="background:' + cat.bg + ';color:' + cat.ink + '">' +
      '<svg viewBox="0 0 48 48" aria-hidden="true">' + cat.svg + '</svg>' + inner + '</span>';
  }

  // Map link: Google Maps universal link (opens the app on Android, the site elsewhere); Apple Maps on Apple devices.
  var APPLE = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent || '');
  function mapHref(x) {
    if (!x.map || !APPLE || x.map.indexOf('google.com/maps/search') === -1) return x.map;
    var q = x.map.split('query=')[1] || '';
    return 'https://maps.apple.com/?q=' + q;
  }

  function rowHTML(x) {
    var isFest = x.kind === 'Festival';
    return '<li class="row">' + dateTile(x) +
      '<div class="row__main">' +
      '<span class="row__kicker"><span class="row__type--' + (isFest ? 'festival' : 'event') + '">' + esc(x.type) + '</span>' +
      (state.country === 'all' ? '<span class="row__country">' + esc(COUNTRY[x.country].name) + '</span>' : '') + '</span>' +
      '<div class="row__titleline"><h3 class="row__name">' + esc(x.name) + '</h3>' + (x.partOf ? '<span class="during">During ' + esc(x.partOf) + '</span>' : '') + '</div>' +
      '<p class="row__line">' + esc(x.line) + '</p>' +
      '<span class="row__facts"><span>' + esc(x.when) + '</span><span class="where">' + esc(x.where) + (x.map ? ' <a class="maplink" href="' + esc(mapHref(x)) + '" target="_blank" rel="noopener" aria-label="Open ' + esc(x.where) + ' in a map app">Map ↗</a>' : '') + '</span><span class="cost">' + esc(x.cost) + '</span></span>' +
      '</div>' +
      '<div class="row__aside"><a class="official" href="https://' + esc(x.source) + '" target="_blank" rel="noopener">Official site ↗</a>' +
      '<span class="source">From ' + esc(x.source) + ' · checked ' + formatChecked(x.checked) + '</span></div></li>';
  }

  function renderResults() {
    var all = state.country === 'all';
    $('tiles').innerHTML = all
      ? '<div class="block"><h2 class="section-title">Pick a destination to start</h2><div class="tiles">' + D.countries.map(tileHTML).join('') + '</div></div>'
      : '';

    var fests = inScope().filter(byMonth).filter(function (x) { return x.kind === 'Festival'; });
    $('festivals').innerHTML = fests.length
      ? '<div class="block"><div class="block__head"><h2 class="section-title">Festivals while you’re there</h2><span class="block__hint">Pick one to see it with the events happening during it</span></div><ul class="fests">' +
        fests.map(function (f) {
          var n = LISTINGS.filter(function (y) { return y.partOf === f.name; }).length;
          var on = state.fest === f.name;
          var foot = on ? 'Tap again to show everything' : n ? plural(n, 'event') + ' listed during it →' : 'No events listed during it yet';
          return '<li style="flex:0 0 280px"><button type="button" class="fest" aria-pressed="' + on + '" data-action="fest" data-id="' + esc(f.name) + '">' +
            '<span class="fest__kicker">' + (on ? 'Showing' : 'Festival') + ' · ' + esc(f.type) + '</span>' +
            '<span class="fest__name">' + esc(f.name) + '</span><span class="fest__when">' + esc(f.when) + (all ? ' · ' + esc(COUNTRY[f.country].name) : '') + '</span>' +
            '<span class="fest__foot">' + foot + '</span></button></li>';
        }).join('') + '</ul></div>'
      : '';

    var rs = results();
    var kinds = [['all', 'All'], ['festival', 'Festivals'], ['event', 'Events']];
    $('results-head').innerHTML = '<div class="results__head">' +
      '<span class="results__count">' + plural(rs.length, 'listing') + '</span>' +
      '<span class="results__picks-label">Your picks:</span>' +
      '<button type="button" class="pick" data-action="tab" data-tab="where">' + ICON.pin + esc(picksPlaceLabel()) + '</button>' +
      '<button type="button" class="pick" data-action="tab" data-tab="when">' + ICON.cal + esc(state.month ? monthFull(state.month) : 'Any month') + '</button>' +
      '<button type="button" class="pick" data-action="tab" data-tab="mood">' + ICON.spark + esc(state.mood ? moodLabel(state.mood) : 'Any kind') + '</button>' +
      (state.fest ? '<button type="button" class="pick pick--fest" data-action="fest" data-id="' + esc(state.fest) + '">During ' + esc(state.fest) + ' ✕</button>' : '') +
      '<button type="button" class="link-btn" data-action="clear">Clear</button>' +
      '<div class="segmented" role="group" aria-label="Show">' + kinds.map(function (k) {
        return '<button type="button" aria-pressed="' + (state.kind === k[0]) + '" data-action="kind" data-id="' + k[0] + '">' + k[1] + '</button>';
      }).join('') + '</div></div>';

    var shown = state.expanded ? rs : rs.slice(0, PAGE_SIZE);
    $('listings').innerHTML = shown.map(rowHTML).join('');

    var foot = '';
    if (!rs.length) {
      foot = '<div class="empty"><span>Nothing matches all your picks yet. Loosen one, or tell us about something we’ve missed.</span><span class="cta__actions"><button type="button" class="btn btn--dark" data-action="clear">Clear my picks</button><a class="btn btn--outline" href="#suggest">Suggest an event</a></span></div>';
    } else if (rs.length > PAGE_SIZE) {
      foot = '<div class="more"><button type="button" class="btn btn--dark" data-action="expand">' + (state.expanded ? 'Show fewer' : 'Show all ' + plural(rs.length, 'listing')) + '</button></div>';
    }
    $('results-foot').innerHTML = foot;
  }

  function renderAlso() {
    if (state.country === 'all') { $('also').innerHTML = ''; return; }
    $('also').innerHTML = '<div class="block__head"><h2 class="section-title">Also on Vivafolia</h2><button type="button" class="link-btn" data-action="country" data-id="all">See everything, everywhere</button></div>' +
      '<div class="tiles">' + D.countries.filter(function (c) { return c.id !== state.country; }).map(tileHTML).join('') + '</div>';
  }

  function syncURL() {
    var p = new URLSearchParams();
    if (state.source === 'user' || state.source === 'url') { p.set('country', state.country); if (state.place) p.set('place', state.place); }
    if (state.month) p.set('month', state.month);
    if (state.mood) p.set('category', state.mood);
    if (state.kind !== 'all') p.set('kind', state.kind);
    var v = params.get('visitor'); if (v) p.set('visitor', v);
    var qs = p.toString();
    try { history.replaceState(null, '', qs ? '?' + qs : location.pathname); } catch (e) { /* file:// may block this */ }
  }

  function render() {
    renderPicker(); renderNotices(); renderFinder(); renderResults(); renderAlso(); syncURL();
  }

  // Re-render only what changes while typing, so the input keeps focus.
  function refreshWhere() {
    var box = $('where-suggest'); if (box) box.innerHTML = whereSuggest();
  }
  function refreshNav() {
    var box = $('nav-results'); if (box) box.innerHTML = pickerList();
  }
  function focusAfterRender(id) {
    var el = $(id); if (el) { el.focus(); var v = el.value; el.value = ''; el.value = v; }
  }

  // ---------- events ----------
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-action]');
    if (!t) {
      if (state.navOpen && !e.target.closest('#picker')) { state.navOpen = false; renderPicker(); }
      return;
    }
    var a = t.getAttribute('data-action'), id = t.getAttribute('data-id');
    var fromResults = !!t.closest('#results');
    switch (a) {
      case 'toggle-picker':
        state.navOpen = !state.navOpen; state.navQ = ''; state.activeSug = 0; renderPicker();
        if (state.navOpen) focusAfterRender('nav-q');
        return;
      case 'tab': state.tab = t.getAttribute('data-tab'); break;
      case 'month': state.month = state.month === id ? null : id; state.expanded = false; break;
      case 'mood': state.mood = state.mood === id ? null : id; state.expanded = false; break;
      case 'place': goPlace(PLACE[id]); break;
      case 'country': setDestination(id, null, true); state.navOpen = false; state.q = ''; break;
      case 'fest': state.fest = state.fest === id ? null : id; state.expanded = false; break;
      case 'kind': state.kind = id; state.expanded = false; break;
      case 'expand': state.expanded = !state.expanded; break;
      case 'clear': clearAll(); break;
      case 'see':
        e.preventDefault();
        $('results').scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        $('results').focus({ preventScroll: true });
        return;
      default: return;
    }
    var wasTab = a === 'tab';
    render();
    if (wasTab && state.tab === 'where') focusAfterRender('where-q');
    if (wasTab && fromResults) { var r = $('finder'); if (r) r.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  });

  document.addEventListener('input', function (e) {
    if (e.target.id === 'where-q') { state.q = e.target.value; state.activeSug = 0; refreshWhere(); }
    if (e.target.id === 'nav-q') { state.navQ = e.target.value; state.activeSug = 0; refreshNav(); }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.navOpen) {
      state.navOpen = false; renderPicker();
      var b = document.querySelector('.picker__btn'); if (b) b.focus();
      return;
    }
    var id = e.target.id;
    if (id !== 'where-q' && id !== 'nav-q') return;
    var list = suggestions(id === 'where-q' ? state.q : state.navQ);
    if (!list.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      state.activeSug = (state.activeSug + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
      if (id === 'where-q') refreshWhere(); else refreshNav();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      goPlace(list[Math.min(state.activeSug, list.length - 1)].p);
      render();
    }
  });

  render();
})();
