import React, { useEffect, useMemo, useState } from "react";
import { NeoModal } from "../Shell.jsx";
import {
  getDefaultSlotTimes,
  getSlotTimes,
  saveCustomSlotTimes,
  resetCustomSlotTimes,
} from "../../utils/slotTimes";

const toMin = (hhmm) => {
  const [h, m] = (hhmm || "").split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN;
};

/** The slots as plain objects, in order: { 1: { start, end }, … } */
const copyTable = (table) =>
  Object.fromEntries(Object.keys(table).map((slot) => [slot, { start: table[slot].start, end: table[slot].end }]));

/**
 * Sheet for changing when each class slot starts and ends on this device, with one button that puts the
 * official KL timings back. Only the slots that differ are stored (see slotTimes.js).
 */
export default function ClassTimingsSheet({ open, onClose, onChanged }) {
  const official = useMemo(() => getDefaultSlotTimes(), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [times, setTimes] = useState(() => copyTable(official));

  useEffect(() => {
    if (open) setTimes(copyTable(getSlotTimes()));
  }, [open]);

  const slots = Object.keys(official).map(Number).sort((a, b) => a - b);
  const isChanged = (slot) => times[slot]?.start !== official[slot].start || times[slot]?.end !== official[slot].end;
  const changedCount = slots.filter(isChanged).length;

  // each row: its own problem, if any
  const problems = {};
  slots.forEach((slot) => {
    const start = toMin(times[slot]?.start);
    const end = toMin(times[slot]?.end);
    if (Number.isNaN(start) || Number.isNaN(end)) problems[slot] = "Set both times";
    else if (end <= start) problems[slot] = "Ends before it starts";
    else if (slot > slots[0] && !problems[slot]) {
      const before = toMin(times[slot - 1]?.end);
      if (!Number.isNaN(before) && start < before) problems[slot] = `Starts before slot ${slot - 1} ends`;
    }
  });
  const hasProblem = Object.keys(problems).length > 0;

  const change = (slot, field, value) =>
    setTimes((prev) => ({ ...prev, [slot]: { ...prev[slot], [field]: value } }));

  const save = () => {
    saveCustomSlotTimes(times);
    onChanged?.();
    onClose();
  };

  const reset = () => {
    resetCustomSlotTimes();
    setTimes(copyTable(official));
    onChanged?.();
  };

  return (
    <NeoModal open={open} title="Class timings" onClose={onClose}>
      <p className="np-note" style={{ marginBottom: 14 }}>
        If your classes run at different times, change them here. This only changes this phone. Free rooms keep the
        official times.
      </p>

      <div className="np-timing">
        {slots.map((slot) => {
          const minutes = toMin(times[slot]?.end) - toMin(times[slot]?.start);
          return (
            <div
              key={slot}
              className={`np-timing__row${isChanged(slot) ? " is-changed" : ""}${problems[slot] ? " has-problem" : ""}`}
            >
              <span className="np-timing__slot">{slot}</span>
              <input
                type="time"
                className="np-field__input"
                aria-label={`Slot ${slot} starts`}
                value={times[slot]?.start || ""}
                onChange={(e) => change(slot, "start", e.target.value)}
              />
              <span className="np-timing__to" aria-hidden="true">to</span>
              <input
                type="time"
                className="np-field__input"
                aria-label={`Slot ${slot} ends`}
                value={times[slot]?.end || ""}
                onChange={(e) => change(slot, "end", e.target.value)}
              />
              <span className="np-timing__len">{minutes > 0 ? `${minutes}m` : ""}</span>
              {problems[slot] && <p className="np-timing__err">{problems[slot]}</p>}
            </div>
          );
        })}
      </div>

      <p className="np-timing__sum">
        {changedCount === 0 ? "Using the official KL timings" : `${changedCount} ${changedCount === 1 ? "slot" : "slots"} changed`}
      </p>

      <div className="np-modal__actions">
        <button type="button" className="np-btn np-btn--quiet" onClick={reset} disabled={changedCount === 0}>
          Reset to KL timings
        </button>
        <button type="button" className="np-btn" onClick={save} disabled={hasProblem}>
          Save
        </button>
      </div>
    </NeoModal>
  );
}
