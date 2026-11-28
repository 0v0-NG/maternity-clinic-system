const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const {
  LAGOS_TIMEZONE,
  getLagosToday,
  formatLagosDateTime,
  parseLagosDateTime,
  isWithinCutoffLagos,
  getReminderWindowLagos,
} = require('./timezone');

// Unambiguous uppercase alphanumeric alphabet (excludes 0, O, 1, I, L)
const ACTIVATION_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ID_NUMBER_REGEX = /^[A-Za-z0-9/-]{3,30}$/;

/**
 * Generate a queue number for a clinic on a given date.
 * Format: ANC-001 or PNC-001
 * @param {string} clinicPrefix - 'ANC' or 'PNC'
 * @param {number} currentCount - Current number of checked-in patients
 * @returns {string} Queue number
 */
const generateQueueNumber = (clinicPrefix, currentCount) => {
  const num = (currentCount + 1).toString().padStart(3, '0');
  return `${clinicPrefix}-${num}`;
};

/**
 * Format a Nigerian phone number to international format.
 * Accepts 08012345678, +2348012345678, 2348012345678, 8012345678
 * @param {string} phone - Raw phone number
 * @returns {string} Formatted phone number in +234 format
 */
const formatPhone = (phone) => {
  let cleaned = phone.replace(/[\s\-\(\)]/g, '');

  if (cleaned.startsWith('+234')) {
    return cleaned;
  }
  if (cleaned.startsWith('234')) {
    return `+${cleaned}`;
  }
  if (cleaned.startsWith('0')) {
    return `+234${cleaned.substring(1)}`;
  }
  if (cleaned.length === 10) {
    return `+234${cleaned}`;
  }

  return `+234${cleaned}`;
};

/**
 * Generate a 6-digit OTP code.
 * @returns {string} 6-digit OTP
 */
const generateOTP = () => {
  return Math.floor(100000 + Math.random() * 900000).toString();
};

/**
 * Check if an appointment can still be cancelled/rescheduled
 * based on the cutoff hours (anchored in Africa/Lagos timezone).
 * @param {string|Date} appointmentDate - The appointment date or slotDate
 * @param {string|number} [startTimeOrCutoff] - The start_time or cutoffHours
 * @param {number} [cutoffHours=4] - Hours before appointment when changes are locked
 * @returns {boolean}
 */
const isWithinCutoff = (appointmentDate, startTimeOrCutoff, cutoffHours = 4) => {
  if (typeof startTimeOrCutoff === 'number') {
    return isWithinCutoffLagos(appointmentDate, undefined, startTimeOrCutoff);
  }
  return isWithinCutoffLagos(appointmentDate, startTimeOrCutoff, cutoffHours);
};

/**
 * Generate a UUID v4.
 * @returns {string}
 */
const generateId = () => uuidv4();

/**
 * Generate a cryptographically random activation code without look-alike characters.
 * @param {number} [length=8]
 * @returns {string}
 */
const generateActivationCode = (length = 8) => {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ACTIVATION_CODE_ALPHABET[crypto.randomInt(0, ACTIVATION_CODE_ALPHABET.length)];
  }
  return code;
};

/**
 * Parse a timestamp returned from either PostgreSQL or SQLite into a Date.
 * @param {Date|string|number|null} val
 * @returns {Date|null}
 */
const parseDbTimestamp = (val) => {
  if (!val) return null;
  if (val instanceof Date) return val;
  if (typeof val === 'number') return new Date(val);
  if (typeof val === 'string' && /^\d+$/.test(val)) return new Date(Number(val));
  return new Date(val);
};

/**
 * Detect database unique constraint violations caused by duplicate id_number.
 * @param {Error} err
 * @returns {boolean}
 */
const isDuplicateIdNumberError = (err) => {
  if (!err) return false;
  const isUniqueCode =
    err.code === '23505' ||
    err.code === 'SQLITE_CONSTRAINT' ||
    err.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    (err.message && err.message.toLowerCase().includes('unique constraint'));
  if (!isUniqueCode) return false;
  return Boolean(
    (err.constraint && err.constraint.includes('id_number')) ||
      (err.detail && err.detail.includes('id_number')) ||
      (err.message && (err.message.includes('id_number') || err.message.includes('idx_mothers_id_number_unique')))
  );
};

/**
 * Derive uppercase initials from a staff member's full name.
 * @param {string|null|undefined} name
 * @returns {string}
 */
const deriveStaffInitials = (name) => {
  if (!name || typeof name !== 'string') return '';
  const parts = name
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/[^A-Za-z]/g, ''))
    .filter(Boolean);
  if (!parts.length) return '';
  return parts.map((part) => part[0].toUpperCase()).join('');
};

/**
 * Normalize a DB date value (Date or string) to 'YYYY-MM-DD' or null.
 * @param {Date|string|null|undefined} val
 * @returns {string|null}
 */
const normalizeDateOnly = (val) => {
  if (!val) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  return null;
};

/**
 * Validate a strict calendar date string in YYYY-MM-DD format.
 * @param {string} val
 * @returns {boolean}
 */
const isValidDateString = (val) => {
  if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    return false;
  }
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
};

module.exports = {
  generateQueueNumber,
  formatPhone,
  generateOTP,
  isWithinCutoff,
  generateId,
  generateActivationCode,
  parseDbTimestamp,
  isDuplicateIdNumberError,
  deriveStaffInitials,
  normalizeDateOnly,
  isValidDateString,
  ID_NUMBER_REGEX,
  ACTIVATION_CODE_ALPHABET,
  LAGOS_TIMEZONE,
  getLagosToday,
  formatLagosDateTime,
  parseLagosDateTime,
  isWithinCutoffLagos,
  getReminderWindowLagos,
};
