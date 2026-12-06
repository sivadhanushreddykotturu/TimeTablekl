// What the app remembers from the ERP profile: { username, campus, status, isHosteller, at }.
// No imports on purpose, so low-level helpers (campus / slot timings) can read it.
export const PROFILE_KEY = "hostel_status_v1";

export function readProfile(username) {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
    return username && saved && saved.username === username ? saved : null;
  } catch {
    return null;
  }
}
