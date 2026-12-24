/**
 * TimeTable Admin: publish the event background and the announcement without
 * opening GitHub. Everything runs in the browser with the user's own GitHub
 * token (kept in this browser only) and commits to the `announcements` branch,
 * which holds data only. The app itself (main) is never touched.
 */
const REPO = "sivadhanushreddykotturu/TimeTablekl";
const BRANCH = "announcements";
const API = "https://api.github.com";
const RAW = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/`;
const TOKEN_KEY = "tt_admin_token";
const PHONE_WIDTH = 1280; // the picture phones download (about 3x a phone screen, so it stays sharp)
const LAPTOP_WIDTH = 1600; // the picture tablets and laptops download (sharp on retina screens too)

const $ = (id) => document.getElementById(id);

/* ---------------- token ---------------- */

const getToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
};
const setToken = (value) => {
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable */
  }
};

/* ---------------- GitHub ---------------- */

const toB64 = (text) => btoa(unescape(encodeURIComponent(text)));
const fromB64 = (b64) => decodeURIComponent(escape(atob(b64.replace(/\n/g, ""))));

function friendly(status, data) {
  if (status === 401) return "GitHub did not accept the token. Make a new one and sign in again.";
  if (status === 403) {
    return /rate/i.test(data?.message || "")
      ? "GitHub rate limit. Try again in a minute."
      : "The token cannot write to this repo. It needs Contents: Read and write.";
  }
  if (status === 404) {
    return "Not found. Check the token only needs the TimeTablekl repo, and that the 'announcements' branch exists.";
  }
  if (status === 409 || status === 422) {
    return "GitHub says the file changed while saving (another publish at the same moment?). Wait a few seconds and try again.";
  }
  return data?.message || `GitHub error ${status}`;
}

async function gh(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${getToken()}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Could not reach GitHub. Check your connection.");
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    const error = new Error(friendly(res.status, data));
    error.status = res.status;
    throw error;
  }
  return data;
}

const filePath = (path) => `/repos/${REPO}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;

async function readFile(path) {
  try {
    const data = await gh(`${filePath(path)}?ref=${BRANCH}`);
    return { sha: data.sha, text: fromB64(data.content) };
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

async function readJson(path) {
  const file = await readFile(path);
  if (!file) return { sha: null, data: {} };
  try {
    return { sha: file.sha, data: JSON.parse(file.text) };
  } catch {
    return { sha: file.sha, data: {} };
  }
}

/** Writes a JSON file next to what is already there; retries once if it changed meanwhile. */
async function saveJson(path, patch, message) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
    const { sha, data } = await readJson(path);
    const text = `${JSON.stringify({ ...data, ...patch }, null, 2)}\n`;
    try {
      return await gh(filePath(path), {
        method: "PUT",
        body: { message, content: toB64(text), branch: BRANCH, ...(sha ? { sha } : {}) },
      });
    } catch (error) {
      lastError = error;
      if (error.status === 409 || error.status === 422) continue;
      throw error;
    }
  }
  throw lastError;
}

async function saveImage(path, base64, message) {
  return gh(filePath(path), { method: "PUT", body: { message, content: base64, branch: BRANCH } });
}

/* ---------------- small UI helpers ---------------- */

let toastTimer;
function toast(text, { error = false, link = "" } = {}) {
  const el = $("toast");
  el.textContent = text;
  el.classList.toggle("is-error", error);
  if (link) {
    const a = document.createElement("a");
    a.href = link;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = "View commit";
    el.appendChild(a);
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), error ? 7000 : 5000);
}

function showError(id, text) {
  const el = $(id);
  el.textContent = text || "";
  el.hidden = !text;
}

function confirmSheet(title, text, okLabel = "Publish") {
  return new Promise((resolve) => {
    $("sheet-title").textContent = title;
    $("sheet-text").textContent = text;
    $("sheet-ok").textContent = okLabel;
    $("sheet").hidden = false;
    $("sheet-ok").focus();
    const done = (value) => {
      $("sheet").hidden = true;
      $("sheet-ok").onclick = null;
      $("sheet-cancel").onclick = null;
      resolve(value);
    };
    $("sheet-ok").onclick = () => done(true);
    $("sheet-cancel").onclick = () => done(false);
  });
}

async function busy(buttons, work) {
  const list = buttons.map((id) => $(id));
  list.forEach((b) => (b.disabled = true));
  try {
    return await work();
  } finally {
    list.forEach((b) => (b.disabled = false));
  }
}

/* ---------------- background tab ---------------- */

const state = {
  large: null, // the new picture for tablets and laptops (JPEG)
  largeUrl: "", // preview link for it
  phone: null, // the new smaller picture for phones, or null when one picture is enough
  phoneUrl: "",
  liveImage: "", // path of the picture that is live now (relative to the branch)
  liveImageMobile: "",
  liveSeparate: false, // the live phone picture was chosen on its own, not made from the main one
  liveDevices: [],
  own: null, // a new picture just for phones
  ownUrl: "",
  target: "main", // where the next picture chosen goes
  liveImageTablet: "",
  liveUrlTablet: "",
  ownTablet: null, // a new picture just for tablets
  ownTabletUrl: "",
  liveVersion: "",
  liveUrl: "", // full links of the live pictures, for the preview
  liveUrlMobile: "",
};

const kb = (blob) => `${Math.round(blob.size / 1024)} KB`;

const devicesChecked = () => [...document.querySelectorAll("#devices input:checked")].map((i) => i.value);
const focusValue = () => `${$("fx").value}% ${$("fy").value}%`;

/** The on/off box says plainly what publishing will do. */
function syncActiveLabel() {
  const on = $("active").checked;
  $("active-label").textContent = on ? "Background is ON: people will see it" : "Background is OFF: publishing will hide it";
}

/** "same" picture everywhere, "phone" has its own, or "all" three differ. */
const mode = () => ($("all").checked ? "all" : $("separate").checked ? "phone" : "same");
const separate = () => mode() !== "same";

function selectTarget(target) {
  const allowed = { same: ["main"], phone: ["main", "phone"], all: ["main", "tablet", "phone"] }[mode()];
  state.target = allowed.includes(target) ? target : "main";
  $("slot-phone").hidden = !separate();
  $("slot-tablet").hidden = mode() !== "all";
  const mainName = { same: "All screens", phone: "Tablets and laptops", all: "Laptops" }[mode()];
  $("slot-main-name").textContent = mainName;
  $("adding-for").textContent = { main: mainName.toLowerCase(), tablet: "tablets", phone: "phones" }[state.target];
  document.querySelectorAll("[data-target]").forEach((tile) => tile.classList.toggle("is-on", tile.dataset.target === state.target));
}

const isoDay = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const daysFromNow = (days) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return isoDay(date);
};
const prettyDay = (value) =>
  new Date(`${value}T00:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/** The end date in words (the app shows it through the end of that day). */
function renderUntil() {
  const value = $("expires").value;
  const text = !value
    ? "It stays until you turn it off."
    : value < isoDay(new Date())
    ? "That day has passed, so nobody would see it."
    : `Last day: ${prettyDay(value)}. It goes away by itself at midnight.`;
  $("until-text").textContent = text;
  document.querySelectorAll("#until-chips .chip").forEach((chip) => {
    const days = chip.dataset.days;
    chip.classList.toggle("is-on", days === "" ? !value : value === daysFromNow(Number(days)));
  });
}

/** One sentence saying what publishing will do. */
function renderSummary() {
  const names = { mobile: "phones", tablet: "tablets", desktop: "laptops" };
  const where = devicesChecked().map((d) => names[d]);
  const list = where.length > 1 ? `${where.slice(0, -1).join(", ")} and ${where.at(-1)}` : where[0];
  const value = $("expires").value;
  $("summary").textContent = !$("active").checked
    ? "Nobody will see a background."
    : !where.length
    ? "Every screen is switched off. Turn at least one on."
    : `People on ${list} will see it ${value ? `until ${prettyDay(value)}` : "until you turn it off"}.`;
}

/** What tablets would show if published now. */
function tabletPreview() {
  if (mode() === "all") return state.ownTabletUrl || state.liveUrlTablet || state.liveUrl || state.largeUrl;
  return state.largeUrl || state.liveUrl;
}

/** What phones would show if published now. */
function phonePreview() {
  if (separate()) return state.ownUrl || state.liveUrlMobile || state.liveUrl || state.largeUrl;
  if (state.largeUrl) return state.phoneUrl || state.largeUrl;
  return (state.liveSeparate ? "" : state.liveUrlMobile) || state.liveUrl;
}

function renderPreview() {
  const phoneUrl = phonePreview();
  const laptopUrl = state.largeUrl || state.liveUrl;
  for (const [id, url] of [["pv-phone", phoneUrl], ["pv-tablet", tabletPreview()], ["pv-laptop", laptopUrl]]) {
    const el = $(id);
    el.closest(".screen").classList.toggle("is-off", !el.closest(".screen").querySelector("input").checked);
    el.style.setProperty("--img", url ? `url("${url}")` : "none");
    el.style.setProperty("--strength", String(Number($("strength").value) / 100));
    el.style.setProperty("--focus", focusValue());
    el.classList.toggle("hero--glow", $("glow").checked);
  }
  for (const [id, url] of [["thumb-main", laptopUrl], ["thumb-tablet", tabletPreview()], ["thumb-phone", phoneUrl]]) $(id).style.backgroundImage = url ? `url("${url}")` : "none";
  renderUntil();
  renderSummary();
  $("strength-val").textContent = `${$("strength").value}%`;
  $("fx-val").textContent = `${$("fx").value}%`;
  $("fy-val").textContent = `${$("fy").value}%`;
}

/** Scales a decoded picture down to at most maxWidth (never up) and returns a JPEG. */
async function resizeJpeg(bitmap, maxWidth, quality) {
  const scale = Math.min(1, maxWidth / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  return { blob, width: canvas.width, height: canvas.height };
}

/** How sharp the picture will look, judged on the original's width. */
function judgeQuality(width) {
  if (width >= 1400) return { ok: true, text: "Sharp on phones and laptops." };
  if (width >= 1000) return { ok: true, text: "Good on phones. A little soft on big laptop screens." };
  if (width >= 800) {
    return { ok: false, text: "Fine on phones but soft on laptops. A pin with a larger picture would look better." };
  }
  return { ok: false, text: "Too small: it will look blurry. Pick a pin with a larger picture." };
}

async function setPicture(source, { gotOriginal = true } = {}) {
  showError("pin-error", "");
  const bitmap = await createImageBitmap(source);
  if (state.target !== "main") return setOwnPicture(state.target, bitmap, gotOriginal);
  const large = await resizeJpeg(bitmap, LAPTOP_WIDTH, 0.85);
  if (!large.blob) throw new Error("Could not read that picture.");
  // phones get their own, smaller file; if the picture is already that small one file does both jobs
  const needsPhone = bitmap.width > PHONE_WIDTH + 40;
  const phone = needsPhone ? await resizeJpeg(bitmap, PHONE_WIDTH, 0.86) : null;

  for (const url of [state.largeUrl, state.phoneUrl]) if (url) URL.revokeObjectURL(url);
  state.large = large.blob;
  state.largeUrl = URL.createObjectURL(large.blob);
  state.phone = phone?.blob || null;
  state.phoneUrl = phone?.blob ? URL.createObjectURL(phone.blob) : "";

  // a new picture means you want it shown: switch the background on for this publish
  $("active").checked = true;
  syncActiveLabel();

  const parts = [`Original ${bitmap.width} × ${bitmap.height}`];
  parts.push(phone ? `phone ${phone.width} px · ${kb(phone.blob)}` : "phone: same picture");
  parts.push(`laptop ${large.width} px · ${kb(large.blob)}`);
  $("img-info").hidden = false;
  $("img-info").textContent = parts.join("  ·  ");

  const quality = judgeQuality(bitmap.width);
  const lines = [];
  if (!gotOriginal) lines.push("Pinterest only gave the small version of this pin.");
  lines.push(quality.text);
  if (bitmap.width / bitmap.height < 1.3) {
    lines.push("Square or tall pictures are cropped to a strip on laptops. They suit phones best.");
  }
  const warn = $("img-warn");
  warn.hidden = false;
  warn.className = quality.ok && gotOriginal ? "good" : "warn";
  warn.textContent = lines.join(" ");
  renderPreview();
}

/** A picture used on one kind of screen only; the others keep theirs. */
async function setOwnPicture(kind, bitmap, gotOriginal) {
  const forPhone = kind === "phone";
  const picture = await resizeJpeg(bitmap, forPhone ? PHONE_WIDTH : LAPTOP_WIDTH, 0.86);
  if (!picture.blob) throw new Error("Could not read that picture.");
  const [blobKey, urlKey] = forPhone ? ["own", "ownUrl"] : ["ownTablet", "ownTabletUrl"];
  if (state[urlKey]) URL.revokeObjectURL(state[urlKey]);
  state[blobKey] = picture.blob;
  state[urlKey] = URL.createObjectURL(picture.blob);
  $("active").checked = true;
  syncActiveLabel();
  $("img-info").hidden = false;
  $("img-info").textContent = `${forPhone ? "Phone" : "Tablet"} picture: ${picture.width} × ${picture.height} · ${kb(picture.blob)}`;
  const sharp = bitmap.width >= (forPhone ? 800 : 1000) && gotOriginal;
  const warn = $("img-warn");
  warn.hidden = false;
  warn.className = sharp ? "good" : "warn";
  warn.textContent = sharp ? `Sharp on ${forPhone ? "phones" : "tablets"}.` : "This picture is small and may look soft. Pick a larger one.";
  renderPreview();
}

async function downloadVia(src) {
  if (!src) return null;
  try {
    const res = await fetch(`/api/pinimg?src=${encodeURIComponent(src)}`);
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.type.startsWith("image/") ? blob : null;
  } catch {
    return null;
  }
}

async function fetchPin() {
  const link = $("pin").value.trim();
  if (!link) {
    showError("pin-error", "Paste a Pinterest link first.");
    return;
  }
  await busy(["fetch-pin"], async () => {
    try {
      const res = await fetch(`/api/pinterest?url=${encodeURIComponent(link)}`);
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Could not read that link.");
      // the original is the sharpest; the small version is only a fallback, and we say so
      let blob = await downloadVia(data.original);
      let gotOriginal = Boolean(blob);
      if (!blob) {
        blob = await downloadVia(data.image);
        gotOriginal = false;
      }
      if (!blob) throw new Error("Could not download that picture.");
      await setPicture(blob, { gotOriginal });
    } catch (error) {
      showError("pin-error", error.message || "Something went wrong.");
    }
  });
}

function themeFromControls(extra = {}) {
  return {
    active: $("active").checked,
    strength: Number((Number($("strength").value) / 100).toFixed(2)),
    focus: focusValue(),
    glow: $("glow").checked,
    devices: devicesChecked(),
    expires: $("expires").value || "",
    ...extra,
  };
}

function describeTheme(theme) {
  const names = { mobile: "phones", tablet: "tablets", desktop: "laptops" };
  const where = theme.devices.map((d) => names[d]).join(", ");
  return [
    theme.active ? `ON for ${where}` : "OFF, so people will not see it",
    `strength ${Math.round(theme.strength * 100)}%`,
    theme.expires ? `ends ${theme.expires}` : "",
    pictureSummary(),
  ]
    .filter(Boolean)
    .join(" · ");
}

function pictureSummary() {
  const which = (blob) => (blob ? "a new picture" : "the current picture");
  if (mode() === "all") return `phones: ${which(state.own)} · tablets: ${which(state.ownTablet)} · laptops: ${which(state.large)}`;
  if (separate()) return `phones: ${which(state.own)} · laptops and tablets: ${which(state.large)}`;
  if (state.large) return `the new picture on every device (laptop ${kb(state.large)})`;
  return state.liveSeparate ? "one picture on every device (the current laptop one)" : "keeping the current picture";
}

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function publishBackground() {
  showError("bg-error", "");
  const devices = devicesChecked();
  if (devices.length === 0) {
    showError("bg-error", "Pick at least one kind of device.");
    return;
  }
  if (!state.large && !state.liveImage) {
    showError("bg-error", separate() ? "Pick the laptop and tablet picture too." : "Pick a picture first.");
    return;
  }
  if (mode() === "all" && !state.ownTablet && !state.liveImage) {
    showError("bg-error", "Pick the tablet picture too.");
    return;
  }
  if (separate() && !state.own && !state.liveImage) {
    showError("bg-error", "Pick the phone picture, or untick the different picture for phones.");
    return;
  }
  const theme = themeFromControls();
  const staysOff = !theme.active;
  if (
    !(await confirmSheet(
      staysOff ? "Publish with the background OFF?" : "Publish this background?",
      describeTheme(theme),
      staysOff ? "Publish (stays off)" : "Publish"
    ))
  )
    return;

  await busy(["publish", "turnoff"], async () => {
    try {
      const stamp = Date.now();
      let image = state.liveImage;
      let imageMobile = state.liveImageMobile;
      // a different picture for phones, but none chosen now: they keep the one they have
      if (separate() && !state.own) imageMobile = state.liveImageMobile || state.liveImage;
      // back to one picture everywhere: forget the phone's own one
      if (!separate() && state.liveSeparate) imageMobile = "";
      if (state.large) {
        image = `theme/event-${stamp}-l.jpg`;
        await saveImage(image, await toBase64(state.large), "theme: add event image (laptop size)");
        if (!separate()) imageMobile = "";
        if (!separate() && state.phone) {
          imageMobile = `theme/event-${stamp}-m.jpg`;
          await saveImage(imageMobile, await toBase64(state.phone), "theme: add event image (phone size)");
        }
      }
      if (separate() && state.own) {
        imageMobile = `theme/event-${stamp}-m.jpg`;
        await saveImage(imageMobile, await toBase64(state.own), "theme: add event image (phones)");
      }
      // tablets have their own only in "every screen its own"; otherwise they follow the laptop picture
      let imageTablet = "";
      if (mode() === "all") {
        imageTablet = state.liveImageTablet || state.liveImage;
        if (state.ownTablet) {
          imageTablet = `theme/event-${stamp}-t.jpg`;
          await saveImage(imageTablet, await toBase64(state.ownTablet), "theme: add event image (tablets)");
        }
      }
      const result = await saveJson(
        "theme.json",
        { ...theme, image, imageMobile, imageTablet, separateMobile: separate(), version: String(stamp) },
        theme.active ? "theme: publish event background" : "theme: switch event background off"
      );
      toast(theme.active ? "Published. Users get it within a few minutes." : "Switched off.", {
        link: result?.commit?.html_url || "",
      });
      state.large = null;
      state.phone = null;
      state.own = null;
      state.ownUrl = "";
      state.ownTablet = null;
      state.ownTabletUrl = "";
      await loadLive();
    } catch (error) {
      showError("bg-error", error.message);
      toast(error.message, { error: true });
    }
  });
}

async function turnOff() {
  showError("bg-error", "");
  if (!(await confirmSheet("Turn it off for everyone?", "The normal header comes back within a few minutes.", "Turn off"))) return;
  await busy(["publish", "turnoff"], async () => {
    try {
      const result = await saveJson("theme.json", { active: false }, "theme: switch event background off");
      toast("Switched off.", { link: result?.commit?.html_url || "" });
      await loadLive();
    } catch (error) {
      showError("bg-error", error.message);
      toast(error.message, { error: true });
    }
  });
}

/* ---------------- announcement tab ---------------- */

async function publishAnnouncement() {
  showError("a-error", "");
  const active = $("a-active").checked;
  const title = $("a-title").value.trim();
  const message = $("a-message").value.trim();
  if (active && !title) {
    showError("a-error", "Add a title first.");
    return;
  }
  const summary = active ? `Show: "${title}"` : "Hide the announcement";
  if (!(await confirmSheet("Publish this announcement?", summary))) return;

  await busy(["a-publish"], async () => {
    try {
      const result = await saveJson(
        "announcements.json",
        { active, type: $("a-type").value, title, message },
        active ? "announcement: publish" : "announcement: switch off"
      );
      toast(active ? "Published. Users get it within a few minutes." : "Hidden.", { link: result?.commit?.html_url || "" });
      await loadLive();
    } catch (error) {
      showError("a-error", error.message);
      toast(error.message, { error: true });
    }
  });
}

/* ---------------- features tab ---------------- */

const featureBoxes = () => [...document.querySelectorAll("#features input")];

/** Only an explicit false is off, the same rule the app uses. Publishing stays disabled until this has loaded. */
async function loadFeatures() {
  $("f-publish").disabled = true;
  try {
    const { data } = await readJson("features.json");
    featureBoxes().forEach((box) => (box.checked = data[box.value] !== false));
    const off = featureBoxes().filter((box) => !box.checked).length;
    $("f-status").textContent = off ? `Live now: ${off} switched off` : "Live now: everything on";
    $("f-publish").disabled = false;
  } catch (error) {
    $("f-status").textContent = error.message;
  }
}

async function publishFeatures() {
  showError("f-error", "");
  const flags = Object.fromEntries(featureBoxes().map((box) => [box.value, box.checked]));
  const off = featureBoxes().filter((box) => !box.checked).map((box) => box.parentElement.textContent.trim());
  const summary = off.length ? `Switched off: ${off.join(", ")}` : "Everything on";
  if (!(await confirmSheet("Publish these features?", summary))) return;

  await busy(["f-publish"], async () => {
    try {
      const result = await saveJson("features.json", flags, off.length ? "features: switch some off" : "features: all on");
      toast("Published. Users get it within a few minutes.", { link: result?.commit?.html_url || "" });
      await loadFeatures();
    } catch (error) {
      showError("f-error", error.message);
      toast(error.message, { error: true });
    }
  });
}

/* ---------------- what is live now ---------------- */

async function loadLive() {
  try {
    const [{ data: theme }, { data: ann }] = await Promise.all([readJson("theme.json"), readJson("announcements.json")]);

    // background
    // past its last day the app no longer shows it, so neither do we: it starts again from a new picture
    const over = Boolean(theme.expires) && theme.expires < isoDay(new Date());
    const hasImage = !over && typeof theme.image === "string" && theme.image.trim() !== "";
    const v = theme.version ? `?v=${encodeURIComponent(theme.version)}` : "";
    const hasMobile = !over && typeof theme.imageMobile === "string" && theme.imageMobile.trim() !== "";
    state.liveImage = hasImage ? theme.image : "";
    state.liveImageMobile = hasMobile ? theme.imageMobile : "";
    state.liveSeparate = hasMobile && theme.separateMobile === true;
    state.liveDevices = hasImage && Array.isArray(theme.devices) ? theme.devices : [];
    const hasTablet = !over && typeof theme.imageTablet === "string" && theme.imageTablet.trim() !== "";
    state.liveImageTablet = hasTablet ? theme.imageTablet : "";
    state.liveUrlTablet = hasTablet ? `${RAW}${theme.imageTablet}${v}` : "";
    $(hasTablet ? "all" : state.liveSeparate ? "separate" : "same").checked = true;
    selectTarget("main");
    state.liveVersion = theme.version || "";
    state.liveUrl = hasImage ? `${RAW}${theme.image}${v}` : "";
    state.liveUrlMobile = hasMobile ? `${RAW}${theme.imageMobile}${v}` : "";
    $("active").checked = !over && theme.active === true;
    syncActiveLabel();
    if (Number.isFinite(Number(theme.strength))) $("strength").value = String(Math.round(Number(theme.strength) * 100));
    const match = /^(\d{1,3})%\s+(\d{1,3})%$/.exec(theme.focus || "");
    if (match) {
      $("fx").value = match[1];
      $("fy").value = match[2];
    }
    $("glow").checked = theme.glow === true;
    $("expires").value = over ? "" : theme.expires || "";
    const devices = Array.isArray(theme.devices) ? theme.devices : ["mobile", "tablet", "desktop"];
    document.querySelectorAll("#devices input").forEach((i) => (i.checked = devices.includes(i.value)));
    $("bg-status").textContent = over
      ? `The last one ended on ${prettyDay(theme.expires)}. Add a new picture to show one again.`
      : theme.active
      ? `Live now: on${hasImage ? ` · ${theme.image}` : ""}`
      : hasImage
      ? "Live now: off (the last picture is kept)"
      : "Live now: off, no picture yet";
    renderPreview();

    // announcement
    $("a-active").checked = ann.active === true;
    $("a-type").value = ["info", "warning", "critical", "success"].includes(ann.type) ? ann.type : "warning";
    $("a-title").value = ann.title || "";
    $("a-message").value = ann.message || "";
    $("a-status").textContent = ann.active ? "Live now: showing" : "Live now: hidden";
  } catch (error) {
    $("bg-status").textContent = error.message;
    $("a-status").textContent = error.message;
    if (error.status === 401) signOut();
  }
}

/* ---------------- sign in / out ---------------- */

function showApp() {
  $("login").hidden = true;
  $("app").hidden = false;
  $("signout").hidden = false;
  loadLive();
  loadFeatures();
}

function signOut() {
  setToken("");
  $("app").hidden = true;
  $("signout").hidden = true;
  $("login").hidden = false;
  $("token").value = "";
}

async function connect() {
  const token = $("token").value.trim();
  showError("login-error", "");
  if (!token) {
    showError("login-error", "Paste the token first.");
    return;
  }
  await busy(["connect"], async () => {
    setToken(token);
    try {
      const repo = await gh(`/repos/${REPO}`);
      if (repo.permissions && repo.permissions.push === false) {
        throw new Error("This token can read the repo but not write. Give it Contents: Read and write.");
      }
      showApp();
    } catch (error) {
      setToken("");
      showError("login-error", error.message);
    }
  });
}

/* ---------------- wiring ---------------- */

function selectTab(name) {
  for (const tab of ["bg", "ann", "feat"]) {
    const on = tab === name;
    $(`tab-${tab}`).hidden = !on;
    $(`tab-${tab}-btn`).classList.toggle("is-on", on);
    $(`tab-${tab}-btn`).setAttribute("aria-selected", String(on));
  }
}

$("connect").onclick = connect;
$("token").addEventListener("keydown", (e) => e.key === "Enter" && connect());
$("signout").onclick = signOut;
$("tab-bg-btn").onclick = () => selectTab("bg");
$("tab-ann-btn").onclick = () => selectTab("ann");
$("tab-feat-btn").onclick = () => selectTab("feat");
$("f-publish").onclick = publishFeatures;
$("fetch-pin").onclick = fetchPin;
for (const id of ["same", "separate", "all"]) {
  $(id).addEventListener("change", () => {
    const phonesOnly = state.liveDevices.join() === "mobile";
    const missing = !(state.large || state.liveImage) || phonesOnly;
    selectTarget(missing ? "main" : mode() === "all" ? "tablet" : "phone");
    renderPreview();
  });
}
document.querySelectorAll("[data-target]").forEach((chip) => (chip.onclick = () => selectTarget(chip.dataset.target)));
$("pin").addEventListener("keydown", (e) => e.key === "Enter" && fetchPin());

/* upload from this device: a file button, drag and drop, or paste */
const MAX_FILE_MB = 60;

async function useFile(file) {
  showError("pin-error", "");
  if (!file || !file.type.startsWith("image/")) {
    showError("pin-error", "That is not a picture. Use a JPG, PNG or WebP file.");
    return;
  }
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    showError("pin-error", `That file is over ${MAX_FILE_MB} MB. Pick a smaller one.`);
    return;
  }
  try {
    await setPicture(file, { gotOriginal: true });
  } catch {
    showError("pin-error", "Could not open that picture. Try a JPG, PNG or WebP file.");
  }
}

$("file").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (file) useFile(file);
});

const dropZone = $("picture-card");
for (const name of ["dragenter", "dragover"]) {
  dropZone.addEventListener(name, (e) => {
    e.preventDefault();
    dropZone.classList.add("is-drop");
  });
}
for (const name of ["dragleave", "drop"]) {
  dropZone.addEventListener(name, (e) => {
    e.preventDefault();
    dropZone.classList.remove("is-drop");
  });
}
dropZone.addEventListener("drop", (e) => {
  const file = [...(e.dataTransfer?.files || [])].find((f) => f.type.startsWith("image/")) || e.dataTransfer?.files?.[0];
  if (file) useFile(file);
});

document.addEventListener("paste", (e) => {
  if ($("app").hidden) return;
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
  const file = item?.getAsFile();
  if (!file) return; // text pastes go into the box as usual
  e.preventDefault();
  useFile(file);
});

for (const id of ["strength", "fx", "fy", "glow"]) $(id).addEventListener("input", renderPreview);
document.querySelectorAll("#devices input").forEach((box) => box.addEventListener("change", renderPreview));
$("expires").addEventListener("input", renderPreview);
document.querySelectorAll("#until-chips .chip").forEach((chip) => {
  chip.onclick = () => {
    $("expires").value = chip.dataset.days === "" ? "" : daysFromNow(Number(chip.dataset.days));
    renderPreview();
  };
});
$("publish").onclick = publishBackground;
$("turnoff").onclick = turnOff;
$("a-publish").onclick = publishAnnouncement;
$("active").addEventListener("change", () => {
  syncActiveLabel();
  renderSummary();
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
}

renderPreview();
if (getToken()) showApp();
else $("login").hidden = false;
