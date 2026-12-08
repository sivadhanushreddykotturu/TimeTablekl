import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { MdExpandMore } from "react-icons/md";
import { getDefaultSlotTimes, formatTimeStr } from "../../utils/slotTimes";
import { formatDuration, getTimeFormat } from "../../utils/schedule";
import { DAY_INDEX, roomsNear, slotWord, useRooms } from "../../utils/rooms";

const SHOWN = 8; // rooms listed per block before "+ more"

/**
 * A free stretch between two classes. Tap it to see which classrooms nobody has booked right then,
 * in the blocks of the classes either side first. Only used where free rooms are available (Vijayawada).
 */
export default function GapRooms({ day, from, to, minutes, classRooms }) {
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState({});
  const { rooms, status, retry } = useRooms();
  const format = getTimeFormat();
  const times = getDefaultSlotTimes(); // room data is by slot number, so these stay the official KL times

  const nearKey = classRooms.join(",");
  const found = useMemo(
    () => (open && rooms.length ? roomsNear(rooms, DAY_INDEX[day], from, to, nearKey ? nearKey.split(",") : []) : null),
    [open, rooms, day, from, to, nearKey]
  );

  const range = `${formatTimeStr(times[from].start, format)} – ${formatTimeStr(times[to].end, format)}`;

  return (
    <div className={`np-gaprooms${open ? " is-open" : ""}`}>
      <button type="button" className="np-gaprooms__bar" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{formatDuration(minutes)} free</span>
        <span className="np-gaprooms__hint">
          free rooms <MdExpandMore size={16} aria-hidden="true" />
        </span>
      </button>

      {open && (
        <div className="np-gaprooms__panel">
          <p className="np-gaprooms__when">
            {slotWord(from, to)} · {range}
          </p>

          {status === "loading" && <p className="np-gaprooms__note">Checking the rooms…</p>}
          {status === "error" && (
            <p className="np-gaprooms__note">
              Couldn't load the room list.{" "}
              <button type="button" className="np-gaprooms__link" onClick={retry}>Try again</button>
            </p>
          )}

          {found && found.total === 0 && (
            <p className="np-gaprooms__note">Every classroom has a class in that time.</p>
          )}

          {found &&
            found.near.map(({ block, rooms: list }) => {
              const all = more[block];
              const shown = all ? list : list.slice(0, SHOWN);
              return (
                <div key={block} className="np-gaprooms__group">
                  <p className="np-gaprooms__label">
                    <b>{block} block</b> · {list.length} free
                  </p>
                  <div className="np-chips">
                    {shown.map((name) => (
                      <span key={name} className="np-roomchip">{name}</span>
                    ))}
                    {!all && list.length > SHOWN && (
                      <button type="button" className="np-roomchip np-roomchip--more" onClick={() => setMore((m) => ({ ...m, [block]: true }))}>
                        +{list.length - SHOWN} more
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

          {found && found.total > 0 && found.near.length === 0 && (
            <p className="np-gaprooms__note">Nothing free in the blocks of your classes.</p>
          )}

          {found && found.others.length > 0 && (
            <div className="np-gaprooms__group">
              <p className="np-gaprooms__label">Other blocks</p>
              <div className="np-chips">
                {found.others.map(({ block, count }) => (
                  <Link key={block} className="np-roomchip np-roomchip--block" to={`/nanar?day=${day}&from=${from}&to=${to}&block=${block}`}>
                    {block} · {count}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {found && (
            <p className="np-gaprooms__foot">
              Free means no class is scheduled there. Nanar can make mistakes, so peek in first.{" "}
              <Link to="/nanar" className="np-gaprooms__link">Ask Nanar</Link> for another time or block.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
