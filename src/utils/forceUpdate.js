// "Get the latest version": loads the newest deploy right now instead of waiting for the service worker's own
// check (sw.js is reused for some hours to save requests, see vercel.json). Only the app's saved files are
// thrown away; the login, timetable and settings in localStorage stay.

/** Throws (and changes nothing) when the server can't be reached, so an offline phone keeps a working app. */
export async function forceUpdate() {
  // "reload" goes to the server and replaces the browser's kept copy, which a plain reload would still use
  const res = await fetch("/sw.js", { cache: "reload" });
  if (!res.ok) throw new Error(`Could not reach the server (${res.status})`);
  await fetch("/manifest.json", { cache: "reload" }).catch(() => {});

  if ("serviceWorker" in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
  }
  if ("caches" in window) {
    const names = await caches.keys();
    await Promise.all(names.map((name) => caches.delete(name)));
  }
  window.location.reload();
}
