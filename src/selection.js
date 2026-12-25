import { record } from './fields.js';

export const metrics = [
  'latitude_deg', 'longitude_deg', 'true_ft', 'agl_ft', 'indicated_ft', 'gs_kt', 'ias_kt', 'tas_kt',
  'vertical_fpm', 'true_deg', 'track_true_deg', 'pitch_deg', 'bank_deg', 'turn_deg_s', 'load_g'
];
export const fields = [...metrics, 'load_min_g', 'load_max_g', 'vertical_min_fpm', 'vertical_max_fpm',
  'connected', 'source_count', 'received_seconds', 'paused', 'slew', 'valid'];

const pattern = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
export const historySchema = {
  type: 'object', additionalProperties: false, required: ['start'],
  description: 'Use history alone. Local MSFS ownship, up to 300 buckets, null gaps and per-field counts. No exact touchdown measurements.',
  properties: {
    start: { type: 'string', pattern: pattern.source, description: 'Inclusive YYYY-MM-DDTHH:mm:ss with Z or numeric offset ±HH:mm.' },
    seconds: { type: 'integer', minimum: 1, maximum: 86400, default: 86400 },
    fields: { type: 'array', uniqueItems: true, minItems: 1, maxItems: 6, items: { type: 'string', enum: fields },
      description: 'Default agl_ft, gs_kt, vertical_fpm, vertical_min_fpm. true_deg is heading, received_seconds is Unix time.' }
  }
};

export function validHistory(h) {
  if (!record(h) || ![Object.prototype, null].includes(Object.getPrototypeOf(h)) ||
      Object.keys(h).some(k => !Object.hasOwn(historySchema.properties, k))) return false;
  const { start, seconds, fields: names } = h;
  if (typeof start !== 'string' || !pattern.test(start) || !Number.isFinite(Date.parse(start))) return false;
  // Date.parse normalizes impossible dates and 24:00. Check the wall clock before applying the offset.
  const local = start.slice(0, 19);
  if (new Date(local + 'Z').toISOString().slice(0, 19) !== local) return false;
  if (Object.hasOwn(h, 'seconds') && (!Number.isInteger(seconds) || seconds < 1 || seconds > 86400)) return false;
  return !Object.hasOwn(h, 'fields') || (Array.isArray(names) && names.length > 0 && names.length <= 6 &&
    new Set(names).size === names.length && [...names].every(k => fields.includes(k)));
}
