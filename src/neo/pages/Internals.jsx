import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { MdChevronRight, MdExpandMore } from "react-icons/md";
import NeoShell, { NeoModal, NeoLoading, NeoSkeleton } from "../Shell.jsx";
import GuestAuthModal from "../../components/GuestAuthModal.jsx";
import { getCredentials } from "../../../utils/storage.js";
import { titleCase } from "../../utils/text.js";
import { clearInternals, formatMark, loadComponent, loadInternals,
  previousTerm, readComponent, totalsFor } from "../../utils/internals.js";

const KIND_LETTER = { summative: "S", formative: "F" };
const keyOf = (course, component) => `${course.course_code}|${component.name}`;

/** One line under a component's name. */
function describe(entry) {
  if (!entry || entry.status === "loading") return "Loading…";
  if (entry.status === "error") return "Couldn't load · tap to retry";
  const r = entry.reading;
  if (r.state === "unpublished") return "Not published yet";
  if (r.state !== "ok") return "Not fully calculated yet";
  return `${formatMark(r.total)} of ${formatMark(r.max)} · weight ${formatMark(r.weight)}`;
}

/** The marks / weight / weighted rows, leaving out any value ERP has not filled in. */
function summaryRows(r) {
  const known = (n) => n !== null && n !== undefined && n >= 0;
  const rows = [];
  if (known(r.total) && known(r.max)) rows.push({ label: "Marks", value: `${formatMark(r.total)} / ${formatMark(r.max)}` });
  if (known(r.weight)) rows.push({ label: "Weight", value: formatMark(r.weight) });
  if (known(r.weighted)) rows.push({ label: "Weighted marks", value: formatMark(r.weighted) });
  return rows;
}

const PICKS_KEY = "internals_picks_v1";

const readPicks = () => {
  try {
    return JSON.parse(localStorage.getItem(PICKS_KEY) || "{}") || {};
  } catch {
    return {};
  }
};

const writePick = (key, value) => {
  try {
    localStorage.setItem(PICKS_KEY, JSON.stringify({ ...readPicks(), [key]: value }));
  } catch {
    /* storage unavailable: the choices just last until the sheet closes */
  }
};

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * For a component ERP has not totalled yet (often because of choice questions: answer 3 or 4, 5 or 6):
 * tick the questions that count and the marks are added up here. It is an estimate and stays on this phone.
 */
function PickQuestions({ reading, storeKey, heading }) {
  const [pick, setPick] = useState(() => {
    const saved = readPicks()[storeKey] || {};
    return {
      off: saved.off || [],
      outOf: saved.outOf ?? "",
      weight: saved.weight ?? (reading.weight > 0 ? String(reading.weight) : ""),
    };
  });

  const update = (next) => {
    setPick(next);
    writePick(storeKey, next);
  };
  const toggle = (label) =>
    update({ ...pick, off: pick.off.includes(label) ? pick.off.filter((l) => l !== label) : [...pick.off, label] });

  const counted = reading.parts.filter((part) => part.kind === null && !pick.off.includes(part.label));
  const sum = round2(counted.reduce((total, part) => total + (parseFloat(part.value) || 0), 0));
  const outOf = parseFloat(pick.outOf);
  const weight = parseFloat(pick.weight);
  const estimate = outOf > 0 && weight > 0 ? round2((sum / outOf) * weight) : null;

  return (
    <>
      <p className="np-note" style={{ marginBottom: 14 }}>
        ERP hasn't fully calculated this one yet. Tick the ones that count and we'll add them up. This is only an
        estimate.
      </p>

      <h3 className="np-shelf__title" style={{ margin: "0 0 8px" }}>{heading}</h3>
      <div className="np-reglist">
        {reading.parts.map((part) => {
          const hasMarks = part.kind === null;
          const on = hasMarks && !pick.off.includes(part.label);
          return (
            <label
              key={part.label}
              className="np-reglist__row"
              style={{ cursor: hasMarks ? "pointer" : "default", opacity: hasMarks ? 1 : 0.55 }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!hasMarks}
                  onChange={() => toggle(part.label)}
                  style={{ width: 18, height: 18, accentColor: "var(--np-acid)" }}
                />
                {part.label}
              </span>
              <b>{formatMark(part.value)}</b>
            </label>
          );
        })}
      </div>

      <div className="np-reglist" style={{ marginTop: 14 }}>
        <div className="np-reglist__row">
          <span>Counted so far</span>
          <b>{formatMark(sum)}</b>
        </div>
        {estimate !== null && (
          <div className="np-reglist__row">
            <span>Weighted estimate</span>
            <b>{formatMark(estimate)}</b>
          </div>
        )}
      </div>

      <div className="np-row" style={{ marginTop: 14 }}>
        <div className="np-field">
          <div className="np-field__head">
            <label className="np-field__label" htmlFor="np-pick-outof">Out of</label>
          </div>
          <input
            id="np-pick-outof"
            className="np-field__input"
            type="number"
            inputMode="decimal"
            min="0"
            placeholder="50"
            value={pick.outOf}
            onChange={(e) => update({ ...pick, outOf: e.target.value })}
          />
        </div>
        <div className="np-field">
          <div className="np-field__head">
            <label className="np-field__label" htmlFor="np-pick-weight">Weight</label>
          </div>
          <input
            id="np-pick-weight"
            className="np-field__input"
            type="number"
            inputMode="decimal"
            min="0"
            placeholder="14"
            value={pick.weight}
            onChange={(e) => update({ ...pick, weight: e.target.value })}
          />
        </div>
      </div>
      <p className="np-note" style={{ marginTop: 10 }}>
        Fill in the paper's total marks and its weight to see the weighted marks. Your choices stay on this phone only.
      </p>
    </>
  );
}

export default function NeoInternals() {
  const location = useLocation();
  const friend = location.state?.friendCredentials || null;
  const [session, setSession] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState({});
  const [data, setData] = useState({});
  const [detail, setDetail] = useState(null);
  const [previous, setPrevious] = useState(false); // look at last semester without changing Profile
  const term = useRef(0); // bumps on each switch, so a slow answer for the other semester is ignored
  const [showGuestModal, setShowGuestModal] = useState(() => !friend && !getCredentials());
  const started = useRef(new Set());

  const fetchList = useCallback(async (force = false) => {
    const asked = term.current;
    setIsLoading(true);
    setError(null);
    try {
      const next = await loadInternals({ force, friend, previous });
      if (asked === term.current) setSession(next);
    } catch (err) {
      if (asked !== term.current) return;
      setSession(null);
      setError(err);
    } finally {
      if (asked === term.current) setIsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [friend?.username, friend?.semester, friend?.academicYear, previous]);

  useEffect(() => {
    if (friend || getCredentials()) fetchList(false);
  }, [fetchList, friend]);

  const refresh = async () => {
    if (!friend && !getCredentials()) {
      setShowGuestModal(true);
      return;
    }
    clearInternals();
    started.current = new Set();
    setData({});
    setOpen({});
    await fetchList(true);
  };

  const fetchOne = async (course, component) => {
    const key = keyOf(course, component);
    const asked = term.current;
    setData((prev) => ({ ...prev, [key]: { status: "loading" } }));
    try {
      const res = await loadComponent(course.course_code, component.name, friend, previous);
      if (asked !== term.current) return;
      setData((prev) => ({ ...prev, [key]: { status: "done", reading: readComponent(res) } }));
    } catch (err) {
      if (asked !== term.current) return;
      started.current.delete(key);
      setData((prev) => ({ ...prev, [key]: { status: "error", message: err.message } }));
    }
  };

  /** Opens a course and reads its components two at a time (ERP rate-limits logins). */
  const toggleCourse = async (course) => {
    const opening = !open[course.course_code];
    setOpen((prev) => ({ ...prev, [course.course_code]: opening }));
    if (!opening) return;

    const queue = course.components.filter((component) => {
      const key = keyOf(course, component);
      if (started.current.has(key)) return false;
      started.current.add(key);
      return true;
    });

    const asked = term.current;
    const worker = async () => {
      while (queue.length && asked === term.current) {
        await fetchOne(course, queue.shift());
      }
    };
    await Promise.all([worker(), worker()]);
  };

  const switchTerm = (value) => {
    if (value === previous) return;
    term.current += 1;
    started.current = new Set();
    setSession(null);
    setError(null);
    setData({});
    setOpen({});
    setDetail(null);
    setPrevious(value);
  };

  const openDetail = (course, component) => {
    const entry = data[keyOf(course, component)];
    if (entry?.status === "error") {
      started.current.add(keyOf(course, component));
      fetchOne(course, component);
      return;
    }
    if (entry?.status === "done") setDetail({ course, component, reading: entry.reading });
  };

  const courses = session?.courses || [];
  const detailReading = detail?.reading;

  return (
    <NeoShell onRefresh={refresh}>
      <div className="np-pagehead">
        <div className="np-pagehead__row">
          <h1 className="np-pagehead__title">{friend ? `${friend.name}'s internals` : "Internals"}</h1>
        </div>
        {courses.length > 0 && (
          <p className="np-pagehead__sub">Tap a subject to see its marks</p>
        )}
      </div>

      {!friend && (
        <div className="np-termswitch" role="group" aria-label="Semester">
          <button type="button" className={`np-opt${previous ? "" : " is-active"}`} aria-pressed={!previous} onClick={() => switchTerm(false)}>
            This semester
          </button>
          <button type="button" className={`np-opt${previous ? " is-active" : ""}`} aria-pressed={previous} onClick={() => switchTerm(true)}>
            Previous · {previousTerm().semester === "even" ? "Even" : "Odd"} {previousTerm().year}
          </button>
        </div>
      )}

      {isLoading ? (
        <NeoSkeleton variant="card" count={4} text="Fetching your internals…" />
      ) : error ? (
        error.code === "NO_LOGIN" || error.code === "BAD_LOGIN" ? (
          <div className="np-empty">
            <h2 className="np-empty__title">{friend ? "Couldn't log in" : "See your internals"}</h2>
            <p className="np-empty__text">{error.message}</p>
            {!friend && (
              <button type="button" className="np-btn" onClick={() => setShowGuestModal(true)}>Log in</button>
            )}
          </div>
        ) : error.code === "EMPTY" ? (
          <div className="np-empty">
            <h2 className="np-empty__title">No internals yet</h2>
            <p className="np-empty__text">{error.message}</p>
          </div>
        ) : (
          <div className="np-empty">
            <h2 className="np-empty__title">Couldn't load internals</h2>
            <p className="np-empty__text">{error.message}</p>
            <button type="button" className="np-btn" onClick={() => fetchList(true)}>Try again</button>
          </div>
        )
      ) : courses.length === 0 ? (
        <div className="np-empty">
          <h2 className="np-empty__title">No internals yet</h2>
          <p className="np-empty__text">Nothing came back from ERP for this semester.</p>
        </div>
      ) : (
        courses.map((course) => {
          const isOpen = Boolean(open[course.course_code]);
          const readings = course.components.map((component) => {
            const entry = data[keyOf(course, component)];
            return entry?.status === "done" ? entry.reading : null;
          });
          const totals = totalsFor(readings);
          return (
            <article key={course.course_code} className="np-att">
              <button
                type="button"
                className="np-att__section"
                style={{ padding: "18px 14px 16px 18px" }}
                aria-expanded={isOpen}
                onClick={() => toggleCourse(course)}
              >
                <span className="np-att__section-info">
                  <span className="np-att__name">{titleCase(course.course_name)}</span>
                  <span className="np-att__code">
                    {course.course_code} · {course.components.length} components
                  </span>
                </span>
                {isOpen && totals.outOf > 0 ? (
                  <span className="np-att__nums">
                    <span className="np-att__pct">{formatMark(totals.got)}</span>
                    <span className="np-att__hint">of {formatMark(totals.outOf)} so far</span>
                  </span>
                ) : null}
                <MdExpandMore
                  className="np-att__chev"
                  size={22}
                  aria-hidden="true"
                  style={{ transform: isOpen ? "rotate(180deg)" : "none", transition: "transform 0.2s" }}
                />
              </button>

              {isOpen &&
                course.components.map((component) => {
                  const entry = data[keyOf(course, component)];
                  const reading = entry?.status === "done" ? entry.reading : null;
                  const showWeighted = reading?.state === "ok" && reading.weighted !== null && reading.weighted >= 0;
                  return (
                    <button
                      key={component.name}
                      type="button"
                      className="np-att__section"
                      onClick={() => openDetail(course, component)}
                    >
                      <span className="np-att__ltps">{KIND_LETTER[component.kind] || "•"}</span>
                      <span className="np-att__section-info">
                        <span className="np-att__section-name">{component.name}</span>
                        <span className="np-att__detail">{describe(entry)}</span>
                      </span>
                      {showWeighted && (
                        <span className="np-att__nums">
                          <span className="np-att__pct">{formatMark(reading.weighted)}</span>
                          <span className="np-att__hint">of {formatMark(reading.weight)}</span>
                        </span>
                      )}
                      <MdChevronRight className="np-att__chev" size={20} aria-hidden="true" />
                    </button>
                  );
                })}
            </article>
          );
        })
      )}

      <NeoModal open={Boolean(detail)} title={detail?.component.name || "Marks"} onClose={() => setDetail(null)}>
        {detail && (
          <>
            <p className="np-note" style={{ marginBottom: 14 }}>
              {titleCase(detail.course.course_name)} ·{" "}
              {detail.component.kind === "summative" ? "Exam" : detail.component.kind === "formative" ? "Continuous evaluation" : "Other"}
            </p>

            {!detailReading ? (
              <NeoLoading text="Fetching marks…" />
            ) : detailReading.state === "unpublished" ? (
              <p className="np-note">Not published yet.</p>
            ) : (
              <>
                {detailReading.state !== "ok" && detailReading.parts.length === 0 && (
                  <p className="np-note" style={{ marginBottom: 14 }}>
                    ERP hasn't fully calculated this one yet, so these numbers aren't final.
                  </p>
                )}

                {summaryRows(detailReading).length > 0 && (
                  <div className="np-reglist">
                    {summaryRows(detailReading).map((row) => (
                      <div key={row.label} className="np-reglist__row">
                        <span>{row.label}</span>
                        <b>{row.value}</b>
                      </div>
                    ))}
                  </div>
                )}

                {detailReading.parts.length > 0 && detailReading.state !== "ok" && (
                  <PickQuestions
                    key={`${friend?.username || "me"}|${detail.course.course_code}|${detail.component.name}`}
                    reading={detailReading}
                    storeKey={`${friend?.username || "me"}|${detail.course.course_code}|${detail.component.name}`}
                    heading={detail.component.kind === "formative" ? "By course outcome" : "By question"}
                  />
                )}

                {detailReading.parts.length > 0 && detailReading.state === "ok" && (
                  <>
                    <h3 className="np-shelf__title" style={{ margin: "20px 0 8px" }}>
                      {detail.component.kind === "formative" ? "By course outcome" : "By question"}
                    </h3>
                    <div className="np-reglist">
                      {detailReading.parts.map((part) => (
                        <div key={part.label} className="np-reglist__row">
                          <span>{part.label}</span>
                          <b>{formatMark(part.value)}</b>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
      </NeoModal>

      <GuestAuthModal
        isOpen={showGuestModal}
        onClose={() => setShowGuestModal(false)}
        pageType="internals"
        onSuccess={async () => {
          setShowGuestModal(false);
          await fetchList(true);
        }}
      />
    </NeoShell>
  );
}
