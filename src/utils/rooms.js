// Free classrooms (Vijayawada only). The backend serves one small grid of every room's booked slots
// (Mon..Sun x slots 1-11, '1' = a class is booked); everything else, "who is free when", is worked out here.
// The grid is kept on this device so the screens open instantly; it is refreshed in the background.
import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { API_CONFIG } from "../config/api.js";
import { getCredentials } from "../../utils/storage.js";
import { readProfile } from "./profileCache.js";
import { featureOn } from "./features.js";

const KEY = "rooms_v2:";
const FRESH_MS = 30 * 60 * 1000; // newer than this: no request at all
const RETRY_MS = 2 * 60 * 1000; // after a failed request, wait before trying again

export const DAY_INDEX = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

// The campuses that have room data, by the campus code saved from the ERP profile.
//  slots:  how many slots of each day are covered (Vijayawada 1-11 = 07:10 - 17:30; Hyderabad's day has 9)
//  blocks: only these blocks count as classrooms (Bachupally: H and K are classes, HC… are labs, and labs aren't for sitting in)
//  minBusy: a room with fewer classes than this in the week is probably a store, a staff room or a lab corner, not somewhere to sit
//           (a normal classroom has 20-50). Hyderabad's lists have several of those; Vijayawada's name filter already handles it.
export const ROOM_CAMPUSES = {
  KLVZA: { slots: 11 },
  KLAZIZ: { slots: 9, minBusy: 8 },
  KLBCH: { slots: 9, blocks: ["H", "K"], minBusy: 8 },
};

/** The campus code saved from the ERP profile. "" until it is saved (the ID pattern is not trusted here). */
export function roomsCampus() {
  const username = getCredentials()?.username;
  return username ? (readProfile(username)?.campus || "").trim().toUpperCase() : "";
}

/** Whether this person's campus has room data, and the endpoint is configured. */
export function roomsEnabled() {
  return featureOn("nanar") && Boolean(API_CONFIG.ROOMS_URL && ROOM_CAMPUSES[roomsCampus()]);
}

/** Slots of each day this campus covers (what the screens offer). */
export const roomSlots = () => ROOM_CAMPUSES[roomsCampus()]?.slots || 11;

function readSaved(campus = roomsCampus()) {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY + campus) || "null");
    return saved && saved.data?.rooms ? saved : null;
  } catch {
    return null;
  }
}

let inflight = null;
let failedAt = 0;

/** { data, at } — from this device when fresh, otherwise from the server (the saved copy stands in if the server can't be reached). */
export async function loadRooms({ force = false } = {}) {
  const campus = roomsCampus();
  if (!ROOM_CAMPUSES[campus]) throw new Error("No room data for this campus");
  const saved = readSaved(campus);
  if (!force && saved && Date.now() - saved.at < FRESH_MS) return saved;
  if (!force && saved && Date.now() - failedAt < RETRY_MS) return saved;
  if (!inflight) {
    inflight = axios
      .get(API_CONFIG.ROOMS_URL, { params: { campus }, timeout: 20000 })
      .then((res) => {
        const fresh = { at: Date.now(), data: res.data };
        try {
          localStorage.setItem(KEY + campus, JSON.stringify(fresh));
        } catch {
          /* storage full: it just isn't kept */
        }
        failedAt = 0;
        return fresh;
      })
      .catch((error) => {
        failedAt = Date.now();
        throw error;
      })
      .finally(() => {
        inflight = null;
      });
  }
  try {
    return await inflight;
  } catch (error) {
    if (saved) return saved;
    throw error;
  }
}

/** Classrooms only (no courts, labs or halls): [{ name: "C408", block: "C", floor: 4, busy: "0100…", n: 11 }] — busy holds `n` slots per day. */
export function parseRooms(data, campus = roomsCampus()) {
  const setup = ROOM_CAMPUSES[campus] || { slots: 11 };
  const stride = data?.slots || 11;
  const n = Math.min(setup.slots, stride);
  return (data?.rooms || []).flatMap(([raw, busy]) => {
    const name = String(raw).replace(/\s+/g, "").toUpperCase();
    const match = name.match(/^([A-Z]{1,2})-?(\d+)/); // C408, H-104, G1-04
    if (!match || name.includes("LAB")) return [];
    if (setup.blocks && !setup.blocks.includes(match[1])) return [];
    let days = "";
    for (let day = 0; day < 7; day += 1) days += busy.slice(day * stride, day * stride + n);
    if (setup.minBusy && days.split("1").length - 1 < setup.minBusy) return [];
    return [{ name, block: match[1], floor: Number(match[2][0]), busy: days, n }];
  });
}

export const blockOf = (roomCode) => (String(roomCode || "").replace(/\s+/g, "").toUpperCase().match(/^([A-Z]{1,2})(?=-?\d|$)/) || [])[1] || "";
export const floorOf = (roomCode) => Number((String(roomCode || "").replace(/\s+/g, "").match(/^[A-Za-z]{1,2}-?(\d)/) || [])[1] ?? NaN);

const isBusy = (room, day, slot) => room.busy[day * room.n + slot - 1] === "1";

/** Rooms with no class in any of slots from..to on that day (day 0 = Mon). `block` narrows it to one block. */
export function freeRooms(rooms, day, from, to, block = "") {
  return rooms.filter((room) => {
    if (block && room.block !== block) return false;
    for (let slot = from; slot <= to; slot += 1) if (isBusy(room, day, slot)) return false;
    return true;
  });
}

/** The last slot of the free stretch a room is in from `from` (that slot is assumed free). */
export function freeUntil(room, day, from) {
  let last = from;
  while (last < room.n && !isBusy(room, day, last + 1)) last += 1;
  return last;
}

/** [{ block, count }] — how many rooms are free in each block, the fullest first (zero-count blocks last, A to Z). */
export function blockCounts(rooms, day, from, to) {
  const counts = new Map();
  rooms.forEach((room) => counts.set(room.block, counts.get(room.block) || 0));
  freeRooms(rooms, day, from, to).forEach((room) => counts.set(room.block, counts.get(room.block) + 1));
  return [...counts.entries()]
    .map(([block, count]) => ({ block, count }))
    .sort((a, b) => b.count - a.count || a.block.localeCompare(b.block));
}

/** [{ floor, rooms: ["C401", …] }] from the ground floor up. */
export function groupByFloor(list) {
  const floors = new Map();
  list.forEach((room) => floors.set(room.floor, [...(floors.get(room.floor) || []), room.name]));
  return [...floors.entries()].sort((a, b) => a[0] - b[0]).map(([floor, names]) => ({ floor, rooms: names.sort() }));
}

/**
 * Free rooms for a gap in the day, in the blocks of the classes either side of it (you won't want to walk across campus),
 * nearest floor first. Returns { near: [{ block, rooms: [name…] }], others: [{ block, count }] }.
 */
export function roomsNear(rooms, day, from, to, classRooms = []) {
  const wanted = [];
  classRooms.forEach((code) => {
    const block = blockOf(code);
    if (block && !wanted.some((entry) => entry.block === block)) wanted.push({ block, floor: floorOf(code) });
  });
  const free = freeRooms(rooms, day, from, to);
  const near = wanted
    .map(({ block, floor }) => ({
      block,
      rooms: free
        .filter((room) => room.block === block)
        .sort((a, b) => Math.abs(a.floor - floor) - Math.abs(b.floor - floor) || a.name.localeCompare(b.name))
        .map((room) => room.name),
    }))
    .filter((entry) => entry.rooms.length > 0);
  const others = blockCounts(rooms, day, from, to).filter(
    (entry) => entry.count > 0 && !wanted.some((w) => w.block === entry.block)
  );
  return { near, others, total: free.length };
}

/** "Slot 6" / "Slots 3–4" */
export const slotWord = (from, to) => (from === to ? `Slot ${from}` : `Slots ${from}–${to}`);

/** The saved grid plus a loader: { rooms, status: "loading" | "ready" | "error", updatedAt, retry } */
export function useRooms() {
  const initial = readSaved();
  const [state, setState] = useState(() =>
    initial ? { rooms: parseRooms(initial.data), status: "ready", updatedAt: initial.data.fetched_at } : { rooms: [], status: "loading", updatedAt: null }
  );

  const load = useCallback((force = false) => {
    if (!roomsEnabled()) return undefined; // nothing to fetch for a campus without room data
    let alive = true;
    loadRooms({ force })
      .then(({ data }) => alive && setState({ rooms: parseRooms(data), status: "ready", updatedAt: data.fetched_at }))
      .catch(() => alive && setState((prev) => (prev.rooms.length ? prev : { rooms: [], status: "error", updatedAt: null })));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => load(), [load]);

  const retry = useCallback(() => {
    setState((prev) => ({ ...prev, status: prev.rooms.length ? "ready" : "loading" }));
    load(true);
  }, [load]);

  return { ...state, retry };
}
