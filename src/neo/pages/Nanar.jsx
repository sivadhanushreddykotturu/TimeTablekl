import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import NeoShell from "../Shell.jsx";
import { getDefaultSlotTimes, formatTimeStr } from "../../utils/slotTimes";
import { DAYS, getDayBlocks, getTimeFormat } from "../../utils/schedule";
import { blockCounts, blockOf, freeRooms, freeUntil, groupByFloor, roomSlots, roomsEnabled, roomsNear, useRooms } from "../../utils/rooms";

// Nanar: a small question-and-answer helper (no AI). It asks for a day, a time and a block, then lists the empty classrooms,
// and when the exact time has nothing it points at nearby times and other blocks.

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const dayIndexOf = (date) => (date.getDay() + 6) % 7; // Mon = 0 … Sun = 6
const dateLabel = (date) => `${DAYS[date.getDay()]}, ${date.getDate()} ${MONTHS[date.getMonth()]}`;
const inputValue = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

function nextSeven() {
  const today = startOfDay(new Date());
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(today.getTime() + i * DAY_MS);
    const short = i === 0 ? "Today" : i === 1 ? "Tomorrow" : `${DAYS[date.getDay()]} ${date.getDate()}`;
    return { date, short };
  });
}

/** The slot that is on now, or the next one to start, today. null when the day's slots are over. */
function currentSlot(times, limit, now = new Date()) {
  const minutes = now.getHours() * 60 + now.getMinutes();
  for (let slot = 1; slot <= limit; slot += 1) {
    const [eh, em] = times[slot].end.split(":").map(Number);
    if (minutes < eh * 60 + em) return slot;
  }
  return null;
}

const SOON = 60; // minutes: a gap that starts within this is worth mentioning
const NEAR_SHOWN = 6;

const minutesOf = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/**
 * The free stretch in this person's own day that is on now or about to start, with a class still to come after it.
 * { from, to, next, rooms: [class rooms around it] } or null.
 */
function ownGap(times, limit, now = new Date()) {
  let blocks = [];
  try {
    blocks = getDayBlocks(JSON.parse(localStorage.getItem("timetable") || "null"), DAYS[now.getDay()]);
  } catch {
    return null;
  }
  if (!blocks.length) return null;
  const minutes = now.getHours() * 60 + now.getMinutes();
  const busy = (slot) => blocks.some((b) => slot >= b.startSlot && slot <= b.endSlot);
  let from = currentSlot(times, limit, now);
  while (from && from <= limit && busy(from)) from += 1;
  if (!from || from > limit || minutesOf(times[from].start) - minutes > SOON) return null;
  const next = blocks.find((b) => b.startSlot > from);
  if (!next) return null;
  const previous = [...blocks].reverse().find((b) => b.endSlot < from);
  return { from, to: Math.min(next.startSlot - 1, limit), next, classRooms: [previous?.room, next.room].filter(Boolean) };
}

/** Nanar's little face: it blinks. */
function Face() {
  return (
    <span className="np-nanar-face" aria-hidden="true">
      <i />
      <i />
    </span>
  );
}

/** One thing Nanar says. It "types" for a moment first (not for the first message, and not when the page opens ready-made). */
function Say({ children, delay = 380 }) {
  const [typing, setTyping] = useState(delay > 0);
  useEffect(() => {
    if (!delay) return undefined;
    const timer = setTimeout(() => setTyping(false), delay);
    return () => clearTimeout(timer);
  }, [delay]);
  return (
    <div className="np-say">
      <Face />
      <div className="np-bubble np-bubble--nanar">
        {typing ? (
          <span className="np-typing" aria-label="Nanar is typing">
            <i />
            <i />
            <i />
          </span>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

function You({ children, onClick, label }) {
  return (
    <button type="button" className="np-bubble np-bubble--you" onClick={onClick} aria-label={label}>
      {children}
      <small>change</small>
    </button>
  );
}

function Options({ children, grid }) {
  return <div className={`np-opts${grid ? " np-opts--grid" : ""}`}>{children}</div>;
}

function Opt({ children, onClick, dim, active, wide }) {
  return (
    <button
      type="button"
      className={`np-opt${dim ? " is-dim" : ""}${active ? " is-active" : ""}${wide ? " is-wide" : ""}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

const pick = (list, seed) => list[Math.abs(seed) % list.length];

export default function Nanar() {
  const enabled = roomsEnabled();
  const { rooms, status, updatedAt, retry } = useRooms();
  const [params] = useSearchParams();
  const times = getDefaultSlotTimes(); // room data is by slot number, so these stay the official KL times
  const SLOTS = roomSlots();
  const format = getTimeFormat();
  const days = useMemo(nextSeven, []);
  const prefilled = useMemo(() => Boolean(params.get("day") && params.get("from") && params.get("to")), [params]);

  const [day, setDay] = useState(null); // a Date
  const [start, setStart] = useState(null); // first slot
  const [length, setLength] = useState(null); // slots in a row
  const [block, setBlock] = useState(undefined); // "" = any block
  const end = useRef(null);

  // opened from a gap in the Week: jump straight to the answer
  useEffect(() => {
    const wanted = params.get("day");
    const from = Number(params.get("from"));
    const to = Number(params.get("to"));
    if (!wanted || !DAYS.includes(wanted) || !from || !to) return;
    const date = days.find((d) => DAYS[d.date.getDay()] === wanted)?.date || startOfDay(new Date());
    setDay(date);
    setStart(from);
    setLength(Math.max(1, to - from + 1));
    setBlock(params.get("block") || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const step = day == null ? 0 : start == null ? 1 : length == null ? 2 : block === undefined ? 3 : 4;

  // keep the newest message in view as the chat grows (once more after the typing dots are replaced by the text);
  // not when the page first opens (even from a prefilled link), which should start at the top
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) return undefined;
    const scroll = () => end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    scroll();
    const later = setTimeout(scroll, 460);
    return () => clearTimeout(later);
  }, [step, block, start, rooms.length]);

  const range = (from, count) => `${formatTimeStr(times[from].start, format)} – ${formatTimeStr(times[from + count - 1].end, format)}`;
  const shortTime = (slot) => formatTimeStr(times[slot].end, format).replace(/\s?[AP]M$/i, "");

  // what Nanar can offer straight away: rooms for the person's own gap, or simply "right now"
  const todayIdx = dayIndexOf(new Date());
  const liveSlot = currentSlot(times, SLOTS);
  const gap = ownGap(times, SLOTS);
  let gapRooms = [];
  if (gap && rooms.length) {
    const free = freeRooms(rooms, todayIdx, gap.from, gap.to);
    const nearNames = new Set(roomsNear(rooms, todayIdx, gap.from, gap.to, gap.classRooms).near.flatMap((entry) => entry.rooms));
    const near = free.filter((room) => nearNames.has(room.name));
    gapRooms = (near.length ? near : free)
      .map((room) => ({ name: room.name, until: freeUntil(room, todayIdx, gap.from) }))
      .sort((a, b) => b.until - a.until);
  }
  const nearBlock = gap ? blockOf(gap.next.room) : "";

  const jump = (from, count, wantedBlock) => {
    touched.current = true;
    setDay(startOfDay(new Date()));
    setStart(from);
    setLength(count);
    setBlock(wantedBlock);
  };

  const dayIdx = day ? dayIndexOf(day) : 0;
  const stop = start != null && length != null ? start + length - 1 : start;

  const counts = useMemo(
    () => (day && start != null && length != null ? blockCounts(rooms, dayIdx, start, stop) : []),
    [rooms, day, start, length, dayIdx, stop]
  );

  const result = useMemo(() => {
    if (step !== 4) return null;
    const list = freeRooms(rooms, dayIdx, start, stop, block);
    // other times, same block: one slot-run earlier/later, and one slot either way
    const tries = [-length, length, -1, 1]
      .map((shift) => start + shift)
      .filter((from, i, all) => from >= 1 && from + length - 1 <= SLOTS && from !== start && all.indexOf(from) === i);
    const nearby = tries
      .map((from) => ({ from, count: freeRooms(rooms, dayIdx, from, from + length - 1, block).length }))
      .filter((entry) => entry.count > 0)
      .slice(0, 3);
    const others = block ? counts.filter((entry) => entry.block !== block && entry.count > 0).slice(0, 5) : [];
    return { list, floors: groupByFloor(list), nearby, others };
  }, [step, rooms, dayIdx, start, stop, block, length, counts]);

  const reset = () => {
    setDay(null);
    setStart(null);
    setLength(null);
    setBlock(undefined);
  };
  const changeTime = () => {
    setStart(null);
    setLength(null);
    setBlock(undefined);
  };

  if (!enabled) {
    return (
      <NeoShell>
        <div className="np-pagehead">
          <div className="np-pagehead__row">
            <h1 className="np-pagehead__title">Nanar</h1>
          </div>
        </div>
        <div className="np-empty">
          <h2 className="np-empty__title">No room data for your campus yet</h2>
          <p className="np-empty__text">Nanar finds empty classrooms for Vijayawada, Aziznagar and Bachupally. Log in with an account from one of them.</p>
          <Link to="/profile" className="np-pill">Open Profile</Link>
        </div>
      </NeoShell>
    );
  }

  const isToday = day && startOfDay(day).getTime() === startOfDay(new Date()).getTime();
  const nowSlot = isToday ? currentSlot(times, SLOTS) : null;
  const sunday = day && dayIdx === 6;
  const total = result ? result.list.length : 0;
  const where = block ? `${block} block` : "any block";
  const seed = day ? day.getDate() + (start || 0) + (length || 0) : 0;
  const first = prefilled ? 0 : 380; // the opening line shows straight away

  return (
    <NeoShell stickyTop onRefresh={async () => retry()}>
      <div className="np-pagehead">
        <div className="np-pagehead__row">
          <h1 className="np-pagehead__title">Nanar</h1>
        </div>
        <p className="np-note" style={{ marginTop: 6 }}>your empty-classroom finder</p>
      </div>

      <div className="np-chat" onClickCapture={() => { touched.current = true; }}>
        {step === 0 && gap && gapRooms.length > 0 && (
          <Say delay={0}>
            You're free <b>{range(gap.from, gap.to - gap.from + 1)}</b>
            {nearBlock ? `, and your next class is in ${nearBlock} block` : ""}. Empty for you:
            <div className="np-chips np-chat__gap">
              {gapRooms.slice(0, NEAR_SHOWN).map(({ name, until }) => (
                <span key={name} className="np-roomchip">{name}<small>till {shortTime(until)}</small></span>
              ))}
              {gapRooms.length > NEAR_SHOWN && (
                <button type="button" className="np-roomchip np-roomchip--more" onClick={() => jump(gap.from, gap.to - gap.from + 1, "")}>
                  +{gapRooms.length - NEAR_SHOWN} more
                </button>
              )}
            </div>
          </Say>
        )}
        <Say delay={0}>
          {gap && gapRooms.length > 0
            ? "Want a different time? Pick a day."
            : "Hey, I'm Nanar 👋 I sniff out empty classrooms so you've got somewhere to chill. Which day are we talking about?"}
        </Say>

        {step === 0 ? (
          <>
            <Options grid>
              {liveSlot && todayIdx !== 6 && (
                <Opt wide active onClick={() => jump(liveSlot, 1, "")}>
                  Right now · {formatTimeStr(times[liveSlot].start, format)}
                </Opt>
              )}
              {days.map(({ date, short }) => (
                <Opt key={date.getTime()} onClick={() => setDay(date)}>{short}</Opt>
              ))}
              <label className="np-opt np-opt--date">
                Pick a date
                <input
                  type="date"
                  value=""
                  min={inputValue(new Date())}
                  aria-label="Pick a date"
                  onChange={(event) => {
                    const [y, m, d] = event.target.value.split("-").map(Number);
                    if (y) setDay(new Date(y, m - 1, d));
                  }}
                />
              </label>
            </Options>
          </>
        ) : (
          <You onClick={reset} label="Change the day">{dateLabel(day)}</You>
        )}

        {day && (
          <>
            <Say delay={first}>
              {sunday ? "A Sunday! No classes at all, so every room is empty. 🎉 " : pick(["Noted. ", "Good choice. ", "Easy. "], seed)}What time should I look from?
            </Say>
            {step === 1 ? (
              <Options grid>
                {nowSlot && (
                  <Opt wide active onClick={() => setStart(nowSlot)}>
                    Right now · {formatTimeStr(times[nowSlot].start, format)}
                  </Opt>
                )}
                {Array.from({ length: SLOTS }, (_, i) => i + 1).map((slot) => (
                  <Opt key={slot} onClick={() => setStart(slot)}>
                    {formatTimeStr(times[slot].start, format)}
                  </Opt>
                ))}
              </Options>
            ) : (
              <You onClick={changeTime} label="Change the time">{formatTimeStr(times[start].start, format)}</You>
            )}
          </>
        )}

        {start != null && (
          <>
            <Say delay={first}>How long do you need the seat for?</Say>
            {step === 2 ? (
              <Options>
                {[1, 2, 3].map((n) => (
                  <Opt key={n} dim={start + n - 1 > SLOTS} onClick={() => start + n - 1 <= SLOTS && setLength(n)}>
                    {n === 1 ? "One slot" : `${n} slots`} · till {formatTimeStr(times[Math.min(start + n - 1, SLOTS)].end, format)}
                  </Opt>
                ))}
              </Options>
            ) : (
              <You
                onClick={() => {
                  setLength(null);
                  setBlock(undefined);
                }}
                label="Change how long"
              >
                {range(start, length)}
              </You>
            )}
          </>
        )}

        {length != null && (
          <>
            <Say delay={first}>Which block shall I check? The number is how many rooms are empty then.</Say>
            {step === 3 ? (
              <Options grid>
                <Opt wide active onClick={() => setBlock("")}>Any block · {counts.reduce((sum, c) => sum + c.count, 0)}</Opt>
                {counts.map(({ block: b, count }) => (
                  <Opt key={b} dim={count === 0} onClick={() => setBlock(b)}>{b} block · {count}</Opt>
                ))}
              </Options>
            ) : (
              <You onClick={() => setBlock(undefined)} label="Change the block">
                {block ? `${block} block` : "Any block"}
              </You>
            )}
          </>
        )}

        {status === "loading" && step > 0 && <Say delay={0}>Hold on, I'm checking the rooms…</Say>}
        {status === "error" && (
          <Say delay={0}>
            Hmm, I can't reach the room list right now.{" "}
            <button type="button" className="np-gaprooms__link" onClick={retry}>Try again</button>
          </Say>
        )}

        {result && (
          <>
            <Say key={`${dayIdx}-${start}-${length}-${block}`} delay={500}>
              {total > 0 ? (
                <>
                  <b>
                    {total === 1
                      ? "Just one room is empty"
                      : total > 40
                        ? `Loads of space! ${total} rooms are empty`
                        : `Found ${total} empty rooms`}
                  </b>{" "}
                  in {where}, {dateLabel(day)}, {range(start, length)}. {pick(["Take your pick.", "Go claim one.", "Grab a seat."], seed)}
                  <div className="np-chat__floors">
                    {result.floors.map(({ floor, rooms: names }) => (
                      <div key={floor} className="np-chat__floor">
                        <span className="np-chat__floorlabel">{floor === 0 ? "Ground floor" : `Floor ${floor}`}</span>
                        <div className="np-chips">
                          {names
                            .map((name) => ({ name, until: freeUntil(rooms.find((r) => r.name === name), dayIdx, start) }))
                            .sort((a, b) => b.until - a.until)
                            .map(({ name, until }) => (
                              <span key={name} className="np-roomchip">{name}<small>till {shortTime(until)}</small></span>
                            ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <>Bad news: not a single empty room in {where} for all of {range(start, length)}. Let me look around.</>
              )}
            </Say>

            {(result.nearby.length > 0 || result.others.length > 0) && (
              <Say delay={500}>
                {total > 0 ? "Not feeling those? Try these." : "These are close:"}
                {result.nearby.length > 0 && (
                  <Options>
                    {result.nearby.map(({ from, count }) => (
                      <Opt key={from} onClick={() => setStart(from)}>
                        {range(from, length)} · {count} empty
                      </Opt>
                    ))}
                  </Options>
                )}
                {result.others.length > 0 && (
                  <Options>
                    {result.others.map(({ block: b, count }) => (
                      <Opt key={b} onClick={() => setBlock(b)}>{b} block · {count} empty</Opt>
                    ))}
                  </Options>
                )}
              </Say>
            )}

            <Options>
              <Opt onClick={changeTime}>Another time</Opt>
              <Opt onClick={() => setBlock(undefined)}>Another block</Opt>
              <Opt onClick={reset}>Start over</Opt>
            </Options>

            <p className="np-note np-chat__foot">
              Empty means nothing is scheduled there, so peek in before you settle. I cover {formatTimeStr(times[1].start, format)} – {formatTimeStr(times[SLOTS].end, format)}
              {updatedAt ? `, using room data from ${new Date(updatedAt).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}.
            </p>
          </>
        )}
        <p className="np-note np-chat__foot np-chat__disclaimer">Nanar can make mistakes. Check the room before you settle in.</p>
        <div ref={end} className="np-chat__end" />
      </div>
    </NeoShell>
  );
}
