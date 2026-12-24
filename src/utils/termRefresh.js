// After a new semester or academic year is saved: fetch that term's timetable and attendance straight away.
import axios from "axios";
import { API_CONFIG, getFormData } from "../config/api.js";
import { getCredentials, handleSessionRefresh } from "../../utils/storage.js";
import { syncTimetable } from "../../utils/syncTimetable.js";
import { autoNameSubjects } from "./subjectAutoNames.js";

export const TIMETABLE_UPDATED = "timetable-updated";

export const termKey = () =>
  `${localStorage.getItem("semester") || "odd"}|${localStorage.getItem("academicYear") || "2026-27"}`;

async function fetchBoth() {
  const creds = getCredentials();
  if (!creds) return { timetable: false, attendance: false };
  const term = termKey();
  const semester = localStorage.getItem("semester") || "odd";
  const academicYear = localStorage.getItem("academicYear") || "2026-27";
  const result = { timetable: false, attendance: false };

  // the saved attendance belongs to the old term: showing it for the new one would mislead
  localStorage.removeItem("cached_attendance");
  localStorage.removeItem("cached_attendance_time");
  // stops Today from starting a second sync while this one runs; taken back if it fails
  localStorage.setItem("timetable_last_sync", new Date().toDateString());

  // one after the other, so the second call reuses the ERP session the first one opened
  try {
    await syncTimetable();
    result.timetable = true;
    window.dispatchEvent(new Event(TIMETABLE_UPDATED));
  } catch {
    localStorage.removeItem("timetable_last_sync");
  }

  try {
    const form = getFormData(creds.username, creds.password, "", semester, academicYear, "");
    const res = await axios.post(API_CONFIG.ATTENDANCE_URL, form);
    if (res.data?.success && termKey() === term) {
      handleSessionRefresh(res.data);
      autoNameSubjects(res.data.attendance);
      localStorage.setItem("cached_attendance", JSON.stringify(res.data.attendance));
      localStorage.setItem("cached_attendance_time", new Date().toISOString());
      result.attendance = true;
    }
  } catch {
    /* the Attendance screen fetches it when opened */
  }
  return result;
}

let queue = Promise.resolve();

/** Changes made while one is still fetching wait their turn, so the last choice is the one that stays. */
export function refetchForNewTerm() {
  queue = queue.then(fetchBoth, fetchBoth);
  return queue;
}
