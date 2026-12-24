// Utility to detect campus and get appropriate slot times
// The campus saved from the ERP profile decides: "KLVZA" = Vijayawada, any other code = Hyderabad.
// Until it is known (or for a friend, whose profile isn't read) the ID pattern is used:
// XX0?0XXXXX (digit 3 is 0, digit 4 is anything, digit 5 is 0) = Vijayawada, any other 10-digit ID = Hyderabad.
import { readProfile } from './profileCache.js';
import { featureOn } from './features.js';

const VIJAYAWADA_CAMPUS = 'KLVZA';

// Vijayawada slot times (14 slots)
export const vijayawadaSlotTimes = {
  1: { start: "07:10", end: "08:00" },
  2: { start: "08:00", end: "08:50" },
  3: { start: "09:20", end: "10:10" },
  4: { start: "10:10", end: "11:00" },
  5: { start: "11:10", end: "12:00" },
  6: { start: "12:00", end: "12:50" },
  7: { start: "13:00", end: "13:50" },
  8: { start: "13:50", end: "14:40" },
  // Slot 9 starts at 14:40, not 14:50. The 10-minute gap caused the
  // homepage current-class detector to miss ongoing double periods.
  9: { start: "14:40", end: "15:30" },
  10: { start: "15:50", end: "16:40" },
  11: { start: "16:40", end: "17:30" },
  12: { start: "17:30", end: "18:20" },
  13: { start: "18:20", end: "19:10" },
  14: { start: "19:10", end: "20:00" },
};

// Hyderabad slot times (9 slots)
export const hyderabadSlotTimes = {
  1: { start: "08:10", end: "09:00" },
  2: { start: "09:00", end: "09:50" },
  3: { start: "10:00", end: "10:50" },
  4: { start: "10:50", end: "11:40" },
  5: { start: "11:50", end: "12:40" },
  6: { start: "12:40", end: "13:20" },
  7: { start: "13:20", end: "14:10" },
  8: { start: "14:10", end: "15:00" },
  9: { start: "15:00", end: "15:50" },
};

/**
 * When a class really ends. Vijayawada's slot 10 is listed as 15:50-16:40, but a class that sits in slot 10
 * with nothing in slot 11 (the usual last period of first years) finishes at 16:30. A class that runs on
 * into slot 11, or has another class straight after it, keeps the listed time.
 * @param {Object} slotTimes - the table in use (getSlotTimes())
 * @param {number} endSlot - last slot of the class
 * @param {boolean} nextFilled - whether the following slot has a class
 */
export function classEndTime(slotTimes, endSlot, nextFilled) {
  const listed = slotTimes[endSlot]?.end;
  if (slotTimes === vijayawadaSlotTimes && endSlot === 10 && !nextFilled) return '16:30';
  return listed;
}

/**
 * Campus of an ID: the saved ERP campus when we have it, otherwise the ID pattern
 * @param {string} username - 10-digit username/ID
 * @returns {string} 'vijayawada' or 'hyderabad'
 */
export function detectCampus(username) {
  if (!username || typeof username !== 'string') {
    // Default to vijayawada if username is not available
    return 'vijayawada';
  }

  const campus = (readProfile(username)?.campus || '').trim().toUpperCase();
  if (campus) {
    return campus === VIJAYAWADA_CAMPUS ? 'vijayawada' : 'hyderabad';
  }

  // Remove any non-digit characters and check if it's 10 digits
  const digits = username.replace(/\D/g, '');
  
  if (digits.length !== 10) {
    // If not 10 digits, default to vijayawada
    return 'vijayawada';
  }

  // Digits 3 and 5 (0-indexed 2 and 4) are zeros and digit 4 can be anything: 000, 010, 020 ...
  if (digits[2] === '0' && digits[4] === '0') {
    return 'vijayawada';
  }

  return 'hyderabad';
}

/**
 * Only Vijayawada students have exam dates and seating in the ERP, so Exams is hidden for everyone else.
 * An ID that is missing or not a 10-digit number counts as Vijayawada (same default as detectCampus).
 * @param {string} username - ERP ID (optional, defaults to the logged-in user)
 */
export function hasExamSeating(username = null) {
  if (!featureOn("exams")) return false;
  const id = username || JSON.parse(localStorage.getItem("erp_creds") || "{}").username;
  return detectCampus(id) === 'vijayawada';
}

/**
 * The official KL timings for a campus, whatever the person has changed (Nanar and free rooms use these:
 * room data is kept by slot number, so a personal time would point at the wrong rooms).
 * @param {string} username - 10-digit username/ID (optional, defaults to current user)
 */
export function getDefaultSlotTimes(username = null) {
  let targetUsername = username;
  if (!targetUsername) {
    const credentials = JSON.parse(localStorage.getItem("erp_creds") || "{}");
    targetUsername = credentials.username;
  }
  return detectCampus(targetUsername) === 'vijayawada' ? vijayawadaSlotTimes : hyderabadSlotTimes;
}

// ── personal class timings (Profile → Class timings) ──
// Kept on this device as { "<campus>": { "<slot>": { start, end } } }, only for the slots that were changed.
const CUSTOM_KEY = 'custom_slot_times';

const campusKeyOf = (table) => (table === vijayawadaSlotTimes ? 'vijayawada' : 'hyderabad');

function readCustom(table) {
  try {
    const all = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '{}');
    const own = all?.[campusKeyOf(table)];
    return own && typeof own === 'object' ? own : {};
  } catch {
    return {};
  }
}

const sameTime = (a, b) => a?.start === b?.start && a?.end === b?.end;

/** Slots changed from the KL timings: { "3": { start, end } } (empty when nothing is changed). */
export function getCustomSlotTimes(username = null) {
  const table = getDefaultSlotTimes(username);
  const custom = readCustom(table);
  const kept = {};
  Object.entries(custom).forEach(([slot, value]) => {
    if (table[slot] && value?.start && value?.end && !sameTime(value, table[slot])) kept[slot] = value;
  });
  return kept;
}

export const hasCustomSlotTimes = () => Object.keys(getCustomSlotTimes()).length > 0;

/** Keeps only what differs from the KL timings. Pass the whole table ({ 1: {start,end}, … }). */
export function saveCustomSlotTimes(full, username = null) {
  const table = getDefaultSlotTimes(username);
  const changed = {};
  Object.entries(full || {}).forEach(([slot, value]) => {
    if (table[slot] && value?.start && value?.end && !sameTime(value, table[slot])) {
      changed[slot] = { start: value.start, end: value.end };
    }
  });
  try {
    const all = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '{}') || {};
    const key = campusKeyOf(table);
    if (Object.keys(changed).length) all[key] = changed;
    else delete all[key];
    if (Object.keys(all).length) localStorage.setItem(CUSTOM_KEY, JSON.stringify(all));
    else localStorage.removeItem(CUSTOM_KEY);
  } catch {
    /* storage full: it just isn't kept */
  }
}

/** Back to the KL timings, all slots at once. */
export const resetCustomSlotTimes = (username = null) => saveCustomSlotTimes({}, username);

/**
 * Gets slot times based on campus, with the person's own changes laid over the KL timings.
 * With nothing changed the campus table itself is returned.
 * @param {string} username - 10-digit username/ID (optional, defaults to current user)
 * @returns {Object} Slot times object
 */
export function getSlotTimes(username = null) {
  const table = getDefaultSlotTimes(username);
  const custom = getCustomSlotTimes(username);
  if (Object.keys(custom).length === 0) return table;
  const merged = { ...table };
  Object.entries(custom).forEach(([slot, value]) => {
    merged[slot] = value;
  });
  return merged;
}

/**
 * Gets the maximum number of slots for a campus
 * @param {string} username - 10-digit username/ID (optional, defaults to current user)
 * @returns {number} Maximum slot number
 */
export function getMaxSlots(username = null) {
  const slotTimes = getSlotTimes(username);
  return Math.max(...Object.keys(slotTimes).map(Number));
}

/**
 * Formats a time string (HH:mm) to 12-hour or 24-hour format
 * @param {string} timeStr - Time string in HH:mm format
 * @param {string} formatSetting - '12' or '24' (defaults to '12')
 * @returns {string} Formatted time string
 */
export function formatTimeStr(timeStr, formatSetting = "12") {
  if (!timeStr) return "";
  if (formatSetting === "24") return timeStr;
  const parts = timeStr.split(":");
  if (parts.length < 2) return timeStr;
  const [hStr, mStr] = parts;
  const h = parseInt(hStr, 10);
  if (isNaN(h)) return timeStr;
  const ampm = h >= 12 ? "PM" : "AM";
  const displayH = h % 12 === 0 ? 12 : h % 12;
  return `${displayH}:${mStr} ${ampm}`;
}


