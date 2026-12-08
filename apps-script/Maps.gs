/**
 * Maps.gs — follow Google Maps short links safely and extract coordinates.
 * Only https, only allow-listed Google hosts, at most 5 redirects, response bodies capped at 300 KB.
 * Returns { coords:{lat,lng}|null, state:'ok'|'no_coords'|'blocked_host'|'error'|'too_many_redirects' }.
 */
function resolveMapUrl_(url) {
  var direct = CORE.coordsFromUrl(url);
  if (direct) return { coords: direct, state: 'ok' };
  var cur = url;
  for (var hop = 0; hop < 5; hop++) {
    if (!CORE.isSafeUrl(cur) || !CORE.isAllowedMapUrl(cur)) return { coords: null, state: 'blocked_host' };
    var res;
    try {
      res = UrlFetchApp.fetch(cur, { followRedirects: false, muteHttpExceptions: true, validateHttpsCertificates: true,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GripperVenues/1.0)' } });
    } catch (e) { return { coords: null, state: 'error' }; }
    var code = res.getResponseCode();
    if (code >= 300 && code < 400) {
      var h = res.getAllHeaders(), loc = h.Location || h.location;
      if (Array.isArray(loc)) loc = loc[0];
      if (!loc) return { coords: null, state: 'error' };
      if (/^\//.test(loc)) loc = 'https://' + CORE.hostOf(cur) + loc;
      var c1 = CORE.coordsFromUrl(loc);
      if (c1) return { coords: c1, state: 'ok' };
      cur = loc;
      continue;
    }
    if (code === 200) {
      var body = res.getContentText().slice(0, 300000);
      var c2 = CORE.coordsFromUrl(body.match(/!3d-?\d+\.\d+!4d-?\d+\.\d+/) ? body.match(/!3d-?\d+\.\d+!4d-?\d+\.\d+/)[0] : '') ||
        CORE.coordsFromUrl((body.match(/@-?\d{1,2}\.\d{4,},-?\d{1,3}\.\d{4,}/) || [''])[0]);
      return c2 ? { coords: c2, state: 'ok' } : { coords: null, state: 'no_coords' };
    }
    return { coords: null, state: code === 404 ? 'invalid' : 'error' };
  }
  return { coords: null, state: 'too_many_redirects' };
}
