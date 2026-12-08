/**
 * Maps.gs — turn Google Maps links (and addresses) into coordinates, safely.
 * 1. Coordinates in the URL itself.
 * 2. Follow redirects: only https, only allow-listed Google hosts, at most 5 hops, never fetch a Google web search
 *    page (blocked for scripts). Use coordinates if a hop has them.
 * 3. Otherwise geocode the place text found in the link (q=...), with the built-in Maps geocoder (no key, no cost).
 *    Results that are only district/area level (APPROXIMATE) are rejected so a vague pin can't mislead staff.
 * Returns { coords:{lat,lng}|null, state, via:'url'|'redirect'|'geocode' }.
 */
function resolveMapUrl_(url, fallbackText) {
  var direct = CORE.coordsFromUrl(url);
  if (direct) return { coords: direct, state: 'ok', via: 'url' };
  var cur = url, query = CORE.queryFromUrl(url);
  for (var hop = 0; hop < 5; hop++) {
    if (!CORE.isSafeUrl(cur) || !CORE.isAllowedMapUrl(cur)) break;
    if (/^https:\/\/(www\.)?google\.[a-z.]+\/search/i.test(cur)) break;   // web search: never fetched
    var res;
    try {
      res = UrlFetchApp.fetch(cur, { followRedirects: false, muteHttpExceptions: true, validateHttpsCertificates: true,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GripperVenues/1.0)' } });
    } catch (e) { break; }
    var code = res.getResponseCode();
    if (code >= 300 && code < 400) {
      var h = res.getAllHeaders(), loc = h.Location || h.location;
      if (Array.isArray(loc)) loc = loc[0];
      if (!loc) break;
      if (/^\//.test(loc)) loc = 'https://' + CORE.hostOf(cur) + loc;
      var c1 = CORE.coordsFromUrl(loc);
      if (c1) return { coords: c1, state: 'ok', via: 'redirect' };
      query = CORE.queryFromUrl(loc) || query;
      cur = loc;
      continue;
    }
    if (code === 200) {
      var body = res.getContentText().slice(0, 300000);
      var c2 = CORE.coordsFromUrl((body.match(/!3d-?\d+\.\d+!4d-?\d+\.\d+/) || [''])[0]);
      if (c2) return { coords: c2, state: 'ok', via: 'redirect' };
    }
    break;
  }
  var g = query ? geocodeText_(query) : null;
  if (g) return { coords: g, state: 'geocoded', via: 'geocode' };
  if (fallbackText) { g = geocodeText_(fallbackText); if (g) return { coords: g, state: 'geocoded', via: 'address' }; }
  return { coords: null, state: query || fallbackText ? 'geocode_failed' : 'no_coords', via: '' };
}

/** Built-in geocoder, Thailand only, cached 6 h. Returns {lat,lng} or null. */
function geocodeText_(text) {
  text = CORE.clean(text, 250);
  if (!text) return null;
  var cache = CacheService.getScriptCache(), key = 'geo_' + sha256_(text), hit = cache.get(key);
  if (hit) return hit === 'null' ? null : JSON.parse(hit);
  var out = null;
  try {
    var r = Maps.newGeocoder().setRegion('th').setLanguage('th').geocode(text);
    var best = (r && r.results || []).filter(function (x) {
      var lt = x.geometry && x.geometry.location_type;
      var inTh = (x.address_components || []).some(function (a) { return a.short_name === 'TH'; });
      return inTh && lt && lt !== 'APPROXIMATE';
    })[0];
    if (best) {
      var loc = best.geometry.location;
      if (CORE.inThailand(loc.lat, loc.lng)) out = { lat: +loc.lat.toFixed(6), lng: +loc.lng.toFixed(6) };
    }
  } catch (e) { console.warn('geocode failed: ' + e.message); }
  cache.put(key, JSON.stringify(out), 21600);
  return out;
}
