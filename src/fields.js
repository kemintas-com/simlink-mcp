// Only explicitly mapped properties leave the request. Numeric zero is a measurement.
const finite = value => Number.isFinite(value) ? value : null;
const ident = value => typeof value === 'string' && /^[a-z0-9-]{1,16}$/i.test(value) ? value : null;
const date = value => typeof value === 'string' && /^[\dT:.Z +\-]{1,40}$/.test(value) ? value : null;
export const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function excerpt(result, value, limit) {
  if (typeof value !== 'string') return null;
  if (value.length > limit) result.truncated = true;
  return value.slice(0, limit).toWellFormed().replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ');
}

function position({ position: p, altitude: h }) {
  return {
    latitude_deg: finite(p?.latitude), longitude_deg: finite(p?.longitude),
    true_ft: finite(h?.true), agl_ft: finite(h?.agl),
    indicated_ft: finite(h?.indicated), pressure_ft: finite(h?.pressure)
  };
}

function speed({ speed: s, vertical_speed }) {
  return {
    gs_kt: finite(s?.gs), ias_kt: finite(s?.ias), tas_kt: finite(s?.tas),
    vertical_fpm: finite(vertical_speed)
  };
}

function heading({ heading: h }) {
  return { true_deg: finite(h?.true), magnetic_deg: finite(h?.magnetic) };
}

export function instruments(section, { aircraft: a, simulation }) {
  const fields = section === 'position' ? position(a) : section === 'speed' ? speed(a) : {
    ...heading(a), track_true_deg: finite(a.track?.true), turn_deg_s: finite(a.turn_rate),
    pitch_deg: finite(a.attitude?.pitch), bank_deg: finite(a.attitude?.bank), load_g: finite(a.gforce)
  };
  const clock = simulation?.time;
  if (Number.isFinite(clock?.timestamp) && Math.abs(clock.timestamp) <= 8.64e15) {
    fields.simulator_utc = new Date(clock.timestamp).toISOString();
    if (Number.isFinite(clock.tz_offset)) fields.simulator_offset_s = clock.tz_offset;
  }
  return fields;
}

// Great-circle approximation in nautical miles. Unknown distances sort last, stably.
function range(p, q) {
  for (const point of [p, q]) {
    if (!Number.isFinite(point?.latitude) || Math.abs(point.latitude) > 90 ||
        !Number.isFinite(point?.longitude) || Math.abs(point.longitude) > 180) return;
  }
  const radians = Math.PI / 180;
  const halfChord = Math.hypot(
    Math.sin((p.latitude - q.latitude) * radians / 2),
    Math.sqrt(Math.cos(p.latitude * radians) * Math.cos(q.latitude * radians)) *
      Math.sin((p.longitude - q.longitude) * radians / 2)
  );
  return Math.round(6880.13 * Math.asin(Math.min(1, halfChord)) * 100) / 100;
}

export function select(snapshot, reference, { callsign, limit = 10 }) {
  const matches = [];
  for (const { aircraft, key } of snapshot) {
    const name = ident(aircraft.callsign);
    if (callsign && name?.toUpperCase() !== callsign.toUpperCase()) continue;
    const distance_nm = range(reference, aircraft.position);
    const usable = typeof key === 'string' && key.length > 0 && key.length <= 256;
    matches.push({ callsign: name, distance_nm, aircraft, key: usable ? key : null });
  }
  matches.sort((a, b) => (a.distance_nm ?? Infinity) - (b.distance_nm ?? Infinity));
  return { total: snapshot.length, matched: matches.length, rows: matches.slice(0, limit) };
}

export function trafficSummary({ total, matched, rows }) {
  const aircraft = rows.map(({ aircraft: a, callsign, distance_nm }) => ({
    callsign, type: ident(a.type), category: ident(a.category?.type),
    position: position(a), speed: speed(a), heading: heading(a),
    ...(distance_nm !== undefined && { distance_nm })
  }));
  return { total, matched, returned: aircraft.length, truncated: matched > aircraft.length,
    state: total ? 'ok' : 'empty', aircraft };
}

export function planSummary({ total, matched, rows }, { state, value }) {
  const summary = { total, matched, truncated: matched > Math.min(rows.length, 5), state };
  if (state === 'ok' && !record(value)) summary.state = 'invalid';
  summary.items = rows.slice(0, 5).map(({ key, callsign }) => {
    if (!key) return { callsign, state: 'missing_key' };
    if (summary.state !== 'ok') return { callsign, state: summary.state };
    if (!Object.hasOwn(value, key)) return { callsign, state: 'missing' };
    const item = value[key];
    if (item === null) return { callsign, state: 'unavailable' };
    if (!record(item) || (Object.hasOwn(item, 'key') && item.key !== key)) {
      return { callsign, state: 'invalid' };
    }
    const stats = item.stats;
    return {
      callsign, state: 'ok', aircraft: ident(item.aircraft), origin: ident(item.origin?.ident),
      destination: ident(item.destination?.ident), phase: ident(item.status),
      route: excerpt(summary, item.route, 640), eta: date(stats?.eta), etd: date(stats?.etd),
      flown_nm: finite(stats?.depDist), remaining_nm: finite(stats?.toGoDist)
    };
  });
  summary.available = summary.items.filter(item => item.state === 'ok').length;
  return summary;
}

export function atisSummary(icao, values) {
  if (!Array.isArray(values)) return { state: 'invalid' };
  const result = { truncated: values.length > 6, reports: [] };
  function runways(list) {
    if (!Array.isArray(list)) return null;
    if (list.length > 12) result.truncated = true;
    return list.slice(0, 12).map(ident).filter(Boolean);
  }
  for (const entry of values.slice(0, 6)) {
    if (entry?.icao !== icao) continue;
    result.reports.push({
      icao, type: ['ARR', 'DEP', 'DEP/ARR'].includes(entry.type) ? entry.type : null,
      letter: ident(entry.letter), issued: date(entry.dateIssued),
      arriving: runways(entry.arrivingRunways), departing: runways(entry.departingRunways),
      message: excerpt(result, entry.message, 1500)
    });
  }
  result.state = !values.length ? 'empty' : result.reports.length ? 'ok' : 'invalid';
  return result;
}
