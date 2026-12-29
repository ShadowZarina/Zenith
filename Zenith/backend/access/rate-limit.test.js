import { expect, test } from "bun:test";
import { ROOM_CODE_ALPHABET } from "../contracts/model.js";
import { createAccessLimiter } from "./rate-limit.js";

const client = "192.0.2.1";
const otherClient = "2001:db8::2";
const room = "ABCDEF";
const otherRoom = "ABCDEG";

function makeRoomCode(index) {
  let n = index;
  let code = "";
  for (let i = 0; i < 6; i++) {
    code = ROOM_CODE_ALPHABET[n & 31] + code;
    n = Math.floor(n / 32);
  }
  return code;
}

function admit(count, check) {
  for (let index = 0; index < count; index++) expect(check(index)).toBe(0);
}

test("client limits follow a peer across rooms and expire without extending on rejection", () => {
  let time = 0;
  const limiter = createAccessLimiter({ now: () => time });
  const join = (index) => limiter.checkJoin(client, makeRoomCode(index));
  admit(30, join);
  expect(join(30)).toBe(60);
  expect(limiter.checkJoin(otherClient, room)).toBe(0);
  time = 58_999;
  expect(join(30)).toBe(2);
  time = 59_999;
  expect(join(30)).toBe(1);
  time = 60_000;
  expect(join(30)).toBe(0);
});

test("room limits combine normalized variants across clients and isolate other rooms", () => {
  const limiter = createAccessLimiter({ now: () => 0 });
  admit(15, (index) => limiter.checkJoin(`192.0.2.${index + 1}`, " abcdef "));
  expect(limiter.checkJoin(otherClient, room)).toBe(60);
  expect(limiter.checkJoin(otherClient, otherRoom)).toBe(0);
  expect(limiter.checkRecovery(otherClient, room)).toBe(0);
  expect(limiter.checkCreate(otherClient)).toBe(0);
});

test("creation limits apply per client and globally, even across distinct clients", () => {
  let time = 0;
  const limiter = createAccessLimiter({ now: () => time });
  admit(5, () => limiter.checkCreate(client));
  expect(limiter.checkCreate(client)).toBe(60);
  admit(15, (index) => limiter.checkCreate(`192.0.2.${index + 2}`));
  expect(limiter.checkCreate(otherClient)).toBe(60);
  expect(limiter.checkJoin(otherClient, room)).toBe(0);
  time = 60_000;
  expect(limiter.checkCreate(otherClient)).toBe(0);
});

test("recovery limits survive IP changes and outlast the client's minute", () => {
  let time = 0;
  const limiter = createAccessLimiter({ now: () => time });
  admit(5, () => limiter.checkRecovery(client, room));
  expect(limiter.checkRecovery(client, otherRoom)).toBe(60);
  expect(limiter.checkRecovery(client, room)).toBe(600);
  expect(limiter.checkRecovery(otherClient, room.toLowerCase())).toBe(600);
  time = 60_000;
  expect(limiter.checkRecovery(client, otherRoom)).toBe(0);
  expect(limiter.checkRecovery(client, room)).toBe(540);
  expect(limiter.checkJoin(client, room)).toBe(0);
  time = 600_000;
  expect(limiter.checkRecovery(client, room)).toBe(0);
});

test("blocked attempts leave the other quotas available", () => {
  const limiter = createAccessLimiter({ now: () => 0 });
  admit(15, () => limiter.checkJoin(client, room));
  for (let index = 0; index < 30; index++) {
    expect(limiter.checkJoin(otherClient, room)).toBe(60);
  }
  expect(limiter.checkJoin(otherClient, otherRoom)).toBe(0);
});

test("distributed recovery attempts also share a process-wide cost limit", () => {
  const limiter = createAccessLimiter({ now: () => 0 });
  admit(12, (index) => limiter.checkRecovery(`192.0.2.${index + 1}`, makeRoomCode(index)));
  expect(limiter.checkRecovery(otherClient, room)).toBe(60);
  expect(limiter.checkCreate(otherClient)).toBe(0);
});

test("missing and invalid connection addresses use a single bounded fallback", () => {
  const limiter = createAccessLimiter({ now: () => 0 });
  for (const address of [undefined, null, "", "unknown", "192.0.2.1, 192.0.2.2"]) {
    expect(limiter.checkCreate(address)).toBe(0);
  }
  expect(limiter.checkCreate("not-an-ip")).toBe(60);
  expect(limiter.checkCreate(client)).toBe(0);
});

test("full tables refuse new keys without evicting active limits and reclaim expired slots", () => {
  let time = 0;
  const limiter = createAccessLimiter({ now: () => time, maxEntries: 2 });
  admit(15, () => limiter.checkJoin(client, room));
  time = 10_000;
  expect(limiter.checkJoin(otherClient, otherRoom)).toBe(0);
  expect(limiter.checkJoin("192.0.2.3", otherRoom)).toBe(50);
  expect(limiter.checkJoin(otherClient, makeRoomCode(1))).toBe(50);
  expect(limiter.checkJoin(client, room)).toBe(50);
  time = 60_000;
  expect(limiter.checkJoin("192.0.2.3", makeRoomCode(1))).toBe(0);
  expect(limiter.checkJoin(client, room)).toBe(10);
  time = 70_000;
  expect(limiter.checkJoin(client, room)).toBe(0);
});

test("malformed room codes cannot become limiter keys", () => {
  const limiter = createAccessLimiter({ now: () => 0, maxEntries: 1 });
  for (const value of ["x".repeat(43), "a password", null, {}, "ABCDEF123456", "ABC-DEF", "0BCDEF", "OBCDEF", "1BCDEF", "IBCDEF"]) {
    expect(() => limiter.checkJoin(client, value)).toThrow("Valid access is required.");
  }
  expect(limiter.checkJoin(client, room)).toBe(0);
});
