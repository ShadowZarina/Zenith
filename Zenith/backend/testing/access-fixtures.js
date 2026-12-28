import { randomUUID } from "node:crypto";
import { createUniverse } from "../universes/create.js";
import { memoryDatabase } from "./memory-database.js";

export const origin = "https://zenith.example";

export function apiRequest(path, { method = "GET", cookie, body, headers = {} } = {}) {
  const requestHeaders = new Headers({ Origin: origin, "X-Zenith-Request": "1", ...headers });
  if (cookie) requestHeaders.set("Cookie", cookie);
  if (body !== undefined) requestHeaders.set("Content-Type", "application/json");
  return new Request(origin + path, { method, headers: requestHeaders, body: JSON.stringify(body) });
}

export function sessionCookiePair(response) {
  return response.headers.get("set-cookie").split(";")[0];
}

export async function accessFixture(database = memoryDatabase()) {
  const request = apiRequest("/api/universes", { method: "POST" });
  const response = await createUniverse(database, request, {
    name: "Example", creationAttemptId: randomUUID(), recovery: { kind: "code" },
  });
  const { data } = await response.json();
  return { database, request, ...data, cookie: sessionCookiePair(response) };
}
