// Campus and hostel status, read once from the ERP profile (/fetch-profile) and kept on this device per ERP ID.
// Once saved it is never fetched again (logout or a different ID clears / replaces it). While it is missing,
// any ERP request the app makes (login, timetable resync, attendance …) triggers the one fetch in the background.
//
// Hostel status decides the Outpass entry:
//   "yes"      the ERP says hostler          -> opens the outpass screen
//   "no"       anything else (day scholar)   -> the entry is hidden
//   "unknown"  not fetched yet               -> the entry is shown; tapping it runs the check
// Campus decides Exams and slot timings (see slotTimes.js). A failed fetch is never saved.
import { useEffect, useState } from "react";
import axios from "axios";
import { API_CONFIG, getFormData } from "../config/api.js";
import { getCredentials, handleSessionRefresh } from "../../utils/storage.js";
import { PROFILE_KEY, readProfile } from "./profileCache.js";

// Local testing only: VITE_FORCE_HOSTLER=true treats any logged-in ID as a hostler. Ignored in production builds.
const FORCED = import.meta.env.DEV && import.meta.env.VITE_FORCE_HOSTLER === "true";

const EVENT = "hostel-status-changed";
const RETRY_AFTER = 5 * 60 * 1000; // after a failed fetch, don't try again on every request

let pending = null; // { username, promise }
let failed = { username: "", at: 0 };

export const hostelEnabled = () => Boolean(API_CONFIG.PROFILE_URL);

/** "yes" | "no" | "unknown" for the logged-in ID, straight from this device. */
export function hostelState() {
  const creds = getCredentials();
  if (FORCED && creds) return "yes";
  const saved = readProfile(creds?.username);
  if (!saved) return "unknown";
  return saved.isHosteller ? "yes" : "no";
}

export function clearHostelStatus() {
  failed = { username: "", at: 0 };
  try {
    localStorage.removeItem(PROFILE_KEY);
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Asks the ERP and saves the answer. Throws if the ERP could not be reached or gave no clear answer. */
async function askErp(creds) {
  const form = getFormData(
    creds.username,
    creds.password,
    "",
    localStorage.getItem("semester") || "odd",
    localStorage.getItem("academicYear") || "2026-27",
    ""
  );
  const res = await axios.post(API_CONFIG.PROFILE_URL, form);
  if (!res.data?.success || typeof res.data.hostel?.is_hosteller !== "boolean") {
    throw new Error("No clear answer from the ERP profile");
  }
  handleSessionRefresh(res.data);
  try {
    localStorage.setItem(
      PROFILE_KEY,
      JSON.stringify({
        username: creds.username,
        campus: res.data.profile?.campus || "",
        status: res.data.hostel.status || "",
        isHosteller: res.data.hostel.is_hosteller,
        at: Date.now(),
      })
    );
  } catch {
    /* storage unavailable: the answer just isn't remembered */
  }
  window.dispatchEvent(new Event(EVENT));
  return res.data.hostel.is_hosteller;
}

/** One request at a time per ID, however many screens ask. */
function fetchProfile(creds) {
  if (pending?.username !== creds.username) {
    const promise = askErp(creds)
      .catch((error) => {
        failed = { username: creds.username, at: Date.now() };
        throw error;
      })
      .finally(() => {
        pending = null;
      });
    pending = { username: creds.username, promise };
  }
  return pending.promise;
}

/** Fetches the profile only if campus and hostel status aren't saved yet. Never throws. */
export async function ensureProfile() {
  const creds = getCredentials();
  if (!creds || !hostelEnabled()) return;
  if (typeof readProfile(creds.username)?.campus === "string") return;
  if (failed.username === creds.username && Date.now() - failed.at < RETRY_AFTER) return;
  try {
    await fetchProfile(creds);
  } catch {
    /* tried again on a later request */
  }
}

/** Call once at startup: any successful ERP request (and opening the app) fills in a missing profile. */
export function watchErpRequests() {
  const urls = Object.entries(API_CONFIG)
    .filter(([name, url]) => url && name !== "PROFILE_URL" && name !== "ROOMS_URL") // the rooms grid isn't an ERP request
    .map(([, url]) => url);
  // the delay lets the login screen save the credentials, and the screen being loaded go first
  const soon = () => setTimeout(ensureProfile, 1500);
  axios.interceptors.response.use((response) => {
    if (urls.includes(response.config?.url)) soon();
    return response;
  });
  soon();
}

/** The check behind the Outpass tap. Uses the saved answer when there is one. -> "yes" | "no" | "error" */
export async function checkHostel() {
  const creds = getCredentials();
  if (!creds || !hostelEnabled()) return "error";
  const saved = hostelState();
  if (saved !== "unknown") return saved;
  try {
    return (await fetchProfile(creds)) ? "yes" : "no";
  } catch {
    return "error";
  }
}

/** React: "yes" | "no" | "unknown", kept in step with this device's saved answer. */
export function useHostelState() {
  const [state, setState] = useState(hostelState);

  useEffect(() => {
    const sync = () => setState(hostelState());
    window.addEventListener(EVENT, sync);
    sync();
    return () => window.removeEventListener(EVENT, sync);
  }, []);

  return state;
}
