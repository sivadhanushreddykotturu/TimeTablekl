import { getSlotTimes, getMaxSlots, formatTimeStr, classEndTime } from "./slotTimes";
import { extractMainCode } from "./subjectMapper";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const LTPS_WEIGHTS = {
  L: 100, // Lecture
  T: 100, // Tutorial
  P: 50,  // Practical / Lab
  S: 25,  // Skilling
  O: 1    // Other
};

/**
 * Extracts component type (L, T, P, S) from timetable slot string.
 * e.g., "ASE-L - S-65" -> "L", "24CS3105-P - S-12" -> "P"
 */
export function extractComponentType(slotContent) {
  if (!slotContent) return "L";
  const upper = slotContent.toUpperCase();

  // Pattern 1: -L, -P, -T, -S separated by dash or space
  const match = upper.match(/[-_ ]([LTPS])(\b|[-_ ])/);
  if (match) return match[1];

  if (upper.includes("LAB") || upper.includes("PRACTICAL")) return "P";
  if (upper.includes("SKILLING")) return "S";
  if (upper.includes("TUTORIAL")) return "T";
  if (upper.includes("LECTURE")) return "L";

  return "L";
}

/**
 * Merges consecutive identical slots in a day's timetable.
 * Calculates duration in hours as (endSlot - startSlot + 1).
 */
export function mergeDaySlotsWithHours(slots = {}, maxSlots = 14) {
  const slotTimes = getSlotTimes();
  const formatSetting = (typeof window !== "undefined" && localStorage.getItem("time_format")) || "12";

  const entries = Object.entries(slots || {})
    .filter(([slot]) => parseInt(slot, 10) <= maxSlots)
    .map(([slot, value]) => [parseInt(slot, 10), value])
    .sort((a, b) => a[0] - b[0]);

  const merged = [];
  let i = 0;

  while (i < entries.length) {
    const [startSlot, value] = entries[i];
    if (!value || value === "-") {
      i++;
      continue;
    }

    let endSlot = startSlot;
    while (
      i + 1 < entries.length &&
      entries[i + 1][1] === value &&
      entries[i + 1][0] === endSlot + 1
    ) {
      endSlot++;
      i++;
    }

    const hours = endSlot - startSlot + 1;
    const startTimeRaw = slotTimes[startSlot]?.start || "";
    const nextFilled = entries.some(([slot, v]) => slot === endSlot + 1 && v && v !== "-");
    const endTimeRaw = classEndTime(slotTimes, endSlot, nextFilled) || "";
    const startTime = startTimeRaw ? formatTimeStr(startTimeRaw, formatSetting) : `Slot ${startSlot}`;
    const endTime = endTimeRaw ? formatTimeStr(endTimeRaw, formatSetting) : `Slot ${endSlot}`;
    const slotLabel = startSlot === endSlot ? `Slot ${startSlot}` : `Slot ${startSlot}–${endSlot}`;

    merged.push({
      content: value,
      startSlot,
      endSlot,
      hours,
      startTime,
      endTime,
      startTimeRaw,
      slotLabel
    });

    i++;
  }

  return merged;
}

/**
 * Checks if a timetable slot content belongs to the selected course.
 * Slots look like "24AD3107-L - S-55 - RoomNo-M202": the leading token is the course code (or the
 * user's custom name for it). It must match exactly: loose substring matching made "DS" match "24EDS3308HF".
 */
export function matchesCourse(slotContent, courseCode) {
  if (!slotContent || slotContent === "-" || !courseCode) return false;

  const lead = slotContent.toUpperCase().trim().match(/^[A-Z0-9]+/);
  if (!lead) return false;
  const token = lead[0];

  const mainCode = extractMainCode(courseCode).toUpperCase();
  if (token === mainCode || token === courseCode.toUpperCase()) return true;

  // The timetable may already show the user's custom subject name instead of the code
  try {
    const subjectMappings = JSON.parse(localStorage.getItem("subjectMappings") || "{}");
    const mapped = subjectMappings[extractMainCode(courseCode)] || subjectMappings[courseCode];
    if (mapped && token === String(mapped).toUpperCase().replace(/[^A-Z0-9]/g, "")) return true;
  } catch { /* ignore */ }

  return false;
}

/** Component types (L/T/P/S) this course actually has, from its attendance sections. */
export function courseComponentTypes(course) {
  const types = (course?.sections || [])
    .map(s => (s.ltps || "").charAt(0).toUpperCase())
    .filter(t => ["L", "T", "P", "S"].includes(t));
  return types.length > 0 ? new Set(types) : null;
}

/**
 * Finds all classes scheduled for a course between startDate and endDate (inclusive).
 * Initial status is 'neutral' (scheduled, not yet modified).
 */
export function findClassesInRange(timetable = {}, courseCode = "", courseName = "", startDateStr, endDateStr, includeStarted = false, allowedTypes = null) {
  if (!startDateStr || !endDateStr || !timetable) return [];

  const start = new Date(startDateStr);
  const end = new Date(endDateStr);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) return [];

  const maxSlots = getMaxSlots();
  const classes = [];
  const current = new Date(start);

  while (current <= end) {
    const dayIndex = current.getDay();
    const dayName = DAY_NAMES[dayIndex];

    // Skip Sundays
    if (dayName !== "Sun" && timetable[dayName]) {
      const daySlots = mergeDaySlotsWithHours(timetable[dayName], maxSlots);
      const year = current.getFullYear();
      const month = String(current.getMonth() + 1).padStart(2, "0");
      const dateNum = String(current.getDate()).padStart(2, "0");
      const isoDate = `${year}-${month}-${dateNum}`;

      const dateDisplay = current.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric"
      });

      const now = new Date();
      daySlots.forEach(block => {
        // Attendance is taken as a class starts, so a class that has begun is normally in the ERP numbers already.
        // With includeStarted they are returned too (flagged) so the user can add one the ERP hasn't registered yet.
        let started = false;
        if (block.startTimeRaw) {
          const [sh, sm] = block.startTimeRaw.split(":").map(Number);
          started = new Date(current.getFullYear(), current.getMonth(), current.getDate(), sh, sm) <= now;
          if (started && !includeStarted) return;
        }
        if (matchesCourse(block.content, courseCode, courseName)) {
          let room = "";
          const componentType = extractComponentType(block.content);
          // Skip components this course doesn't have (e.g. no tutorial or skilling for it)
          if (allowedTypes && !allowedTypes.has(componentType)) return;

          const parts = block.content.split("-").map(p => p.trim());
          parts.forEach(part => {
            if (/^RoomNo/i.test(part) || /^Room/i.test(part) || /^[A-Z]\d{3}/.test(part)) {
              room = part;
            }
          });

          const componentLabels = {
            L: "Lecture",
            T: "Tutorial",
            P: "Practical (Lab)",
            S: "Skilling"
          };

          classes.push({
            id: `${isoDate}_${block.startSlot}_${block.endSlot}`,
            date: isoDate,
            dateDisplay,
            dayName,
            hours: block.hours,
            startSlot: block.startSlot,
            endSlot: block.endSlot,
            slotLabel: block.slotLabel,
            time: `${block.startTime} – ${block.endTime}`,
            content: block.content,
            room: room || "Regular Hall",
            componentType,
            componentLabel: componentLabels[componentType] || "Lecture",
            weight: LTPS_WEIGHTS[componentType] || 100,
            started,
            status: "attend" // 'attend' (present, default) | 'bunk' (absent) | 'off' (no class held)
          });
        }
      });
    }

    current.setDate(current.getDate() + 1);
  }

  return classes;
}

/**
 * Calculates current and simulated attendance using the official ERP LTPS WEIGHTED formula.
 * Formula: Overall % = Sum(Attended_i * Weight_i) / Sum((Conducted_i - TCBR_i) * Weight_i) * 100
 */
export function calculateAttendanceImpact(course, classesList = [], includeTcbr = true, targetPercentage = 85) {
  if (!course) {
    return {
      currentPercentage: 0,
      simulatedPercentage: 0,
      delta: 0,
      currentAttended: 0,
      currentConducted: 0,
      simulatedAttended: 0,
      simulatedConducted: 0,
      tcbr: 0,
      bunkedHours: 0,
      attendedHours: 0,
      hasChanges: false,
      isSafe: true,
      targetPercentage
    };
  }

  // Clone sections for simulation
  const sections = (course.sections && course.sections.length > 0)
    ? course.sections.map(s => {
        const typeChar = (s.ltps || "L").charAt(0).toUpperCase();
        return {
          type: typeChar,
          weight: LTPS_WEIGHTS[typeChar] || LTPS_WEIGHTS.O,
          attended: parseInt(s.totalAttended || s.attended || "0", 10),
          conducted: parseInt(s.totalConducted || s.conducted || "0", 10),
          tcbr: parseInt(s.tcbr || s.Tcbr || "0", 10),
          simAttended: parseInt(s.totalAttended || s.attended || "0", 10),
          simConducted: parseInt(s.totalConducted || s.conducted || "0", 10)
        };
      })
    : [{
        type: "L",
        weight: 100,
        attended: parseInt(course.attended || "0", 10),
        conducted: parseInt(course.conducted || "0", 10),
        tcbr: parseInt(course.tcbr || "0", 10),
        simAttended: parseInt(course.attended || "0", 10),
        simConducted: parseInt(course.conducted || "0", 10)
      }];

  // Track hours modified by user
  let bunkedHours = 0;
  let attendedHours = 0;
  let hasChanges = false;

  classesList.forEach(item => {
    // "off" = no class that day (holiday / cancelled): not counted at all
    if (item.status === "neutral" || item.status === "off") return;

    const hours = item.hours || 1;
    const cType = item.componentType || "L";

    // Only count against a component the course really has
    let targetSection = sections.find(s => s.type === cType);
    if (!targetSection) {
      if (course.sections && course.sections.length > 0) return;
      targetSection = sections[0];
    }

    hasChanges = true;
    if (item.status === "attend") {
      targetSection.simAttended += hours;
      targetSection.simConducted += hours;
      attendedHours += hours;
    } else if (item.status === "bunk") {
      targetSection.simConducted += hours;
      bunkedHours += hours;
    }
  });

  // Calculate Weighted ERP sums
  let currentWeightedAttended = 0;
  let currentWeightedConducted = 0;
  let simWeightedAttended = 0;
  let simWeightedConducted = 0;

  let totalCurrentAttended = 0;
  let totalCurrentConducted = 0;
  let totalSimAttended = 0;
  let totalSimConducted = 0;
  let totalTcbr = 0;

  sections.forEach(sec => {
    const effectiveTcbr = includeTcbr ? Math.max(0, sec.tcbr) : 0;
    const currentDenom = Math.max(0, sec.conducted - effectiveTcbr);
    const simDenom = Math.max(0, sec.simConducted - effectiveTcbr);

    currentWeightedAttended += sec.attended * sec.weight;
    currentWeightedConducted += currentDenom * sec.weight;

    simWeightedAttended += sec.simAttended * sec.weight;
    simWeightedConducted += simDenom * sec.weight;

    totalCurrentAttended += sec.attended;
    totalCurrentConducted += sec.conducted;
    totalSimAttended += sec.simAttended;
    totalSimConducted += sec.simConducted;
    totalTcbr += effectiveTcbr;
  });

  // ERP rounds percentages up to the next whole number
  const currentPercentage = currentWeightedConducted > 0
    ? Math.ceil((currentWeightedAttended / currentWeightedConducted) * 100 - 1e-9)
    : 0;

  const simulatedPercentage = simWeightedConducted > 0
    ? Math.ceil((simWeightedAttended / simWeightedConducted) * 100 - 1e-9)
    : 0;

  const delta = simulatedPercentage - currentPercentage;
  const isSafe = (hasChanges ? simulatedPercentage : currentPercentage) >= targetPercentage;

  return {
    currentPercentage,
    simulatedPercentage: hasChanges ? simulatedPercentage : currentPercentage,
    delta: hasChanges ? delta : 0,
    currentAttended: totalCurrentAttended,
    currentConducted: totalCurrentConducted,
    simulatedAttended: totalSimAttended,
    simulatedConducted: totalSimConducted,
    tcbr: totalTcbr,
    bunkedHours,
    attendedHours,
    hasChanges,
    isSafe,
    targetPercentage
  };
}
