import axios from "axios";
import { getCredentials, handleSessionRefresh } from "./storage.js";
import { getFormData, API_CONFIG } from "../src/config/api.js";
import { readProfile } from "../src/utils/profileCache.js";

export const syncTimetable = async (friendCredentials = null) => {
  const creds = friendCredentials || getCredentials();
  if (!creds) {
    throw new Error("Session expired. Please log in again.");
  }

  const semester = friendCredentials ? friendCredentials.semester : (localStorage.getItem("semester") || "odd");
  const academicYear = friendCredentials ? friendCredentials.academicYear : (localStorage.getItem("academicYear") || "2024-25");

  const form = getFormData(
    creds.username, 
    creds.password, 
    "", 
    semester, 
    academicYear, 
    "", 
    { useStoredCookies: friendCredentials ? false : true }
  );
  // The saved campus code goes with your own timetable sync so the backend can note which rooms are in use
  // (a friend's sync is never tagged: their campus isn't known here).
  const campus = friendCredentials ? "" : readProfile(creds.username)?.campus;
  if (campus) form.append("campus", campus);
  const res = await axios.post(API_CONFIG.FETCH_URL, form);

  if (res.data.success) {
    if (!friendCredentials) {
      handleSessionRefresh(res.data);
      localStorage.setItem("timetable", JSON.stringify(res.data.timetable));
    }
    return res.data.timetable;
  } else {
    throw new Error(res.data.message || "Failed to resync. Please try again.");
  }
};
