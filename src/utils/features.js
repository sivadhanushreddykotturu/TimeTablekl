// Feature switches, controlled from GitHub with no deploy: features.json on the `announcements` branch, e.g.
// { "nanar": true, "internals": false }. Only an explicit false switches something off, so a missing file or a
// missing name means "on". The last answer is kept on this device, so a switched-off feature stays off offline
// and nothing flickers on open.
import { useEffect, useState } from "react";
import { BRANCH_BASE } from "./announcement.js";

const URL = `${BRANCH_BASE}features.json`;
const KEY = "features_v1";
const EVENT = "features-changed";
const CHECK_EVERY = 5 * 60 * 1000; // GitHub itself caches the file for about this long

function readSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

/** Whether a feature is switched on: nanar, internals, handouts, grades, outpass, exams, friends. */
export const featureOn = (name) => readSaved()[name] !== false;

function save(flags) {
  const next = JSON.stringify(flags);
  try {
    if (localStorage.getItem(KEY) === next) return;
    localStorage.setItem(KEY, next);
  } catch {
    return; // storage unavailable: everything stays on
  }
  window.dispatchEvent(new Event(EVENT));
}

let checkedAt = 0;

export async function refreshFeatures() {
  if (Date.now() - checkedAt < CHECK_EVERY) return;
  checkedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(URL, { signal: controller.signal });
    if (res.status === 404) save({}); // the file was removed: everything on
    else if (res.ok) {
      const data = await res.json();
      if (data && typeof data === "object" && !Array.isArray(data)) save(data);
    }
  } catch {
    checkedAt = 0; // offline or a broken file: keep what we had, try again next time
  } finally {
    clearTimeout(timer);
  }
}

/** Call once at the top of the app: checks on open and on return, and re-renders when a switch changes. */
export function useFeatures() {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const changed = () => setVersion((v) => v + 1);
    const visible = () => {
      if (document.visibilityState === "visible") refreshFeatures();
    };
    window.addEventListener(EVENT, changed);
    document.addEventListener("visibilitychange", visible);
    refreshFeatures();
    return () => {
      window.removeEventListener(EVENT, changed);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);
}
