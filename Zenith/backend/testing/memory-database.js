// Test double for the small set of collection operations used by the API.
// Clone each snapshot to keep failed replacements from mutating stored state.
export function memoryDatabase() {
  const records = new Map();

  function getField(record, path) {
    return path.split(".").reduce((value, key) => (value == null ? undefined : value[key]), record);
  }

  function matchesCondition(actual, expected) {
    if (expected && typeof expected === "object" && !(expected instanceof Date) && !Array.isArray(expected)) {
      if ("$eq" in expected && actual !== expected.$eq) return false;
      if ("$exists" in expected && (actual !== undefined) !== expected.$exists) return false;
      if ("$gt" in expected && !(actual > expected.$gt)) return false;
      if ("$lt" in expected && !(actual < expected.$lt)) return false;
      return true;
    }
    if (actual instanceof Date && expected instanceof Date) return actual.getTime() === expected.getTime();
    return actual === expected;
  }

  function matches(record, filter) {
    return Object.entries(filter).every(([field, value]) => {
      if (field === "sessions.tokenVerifier") {
        return Array.isArray(record.sessions)
          && record.sessions.some((grant) => matchesCondition(grant.tokenVerifier, value));
      }
      if (value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date) && "$elemMatch" in value) {
        const list = getField(record, field);
        return Array.isArray(list) && list.some((item) => matches(item, value.$elemMatch));
      }
      return matchesCondition(getField(record, field), value);
    });
  }

  function applyProjection(record, projection) {
    const copy = structuredClone(record);
    if (!projection) return copy;
    for (const [path, include] of Object.entries(projection)) {
      if (include !== 0) continue;
      const parts = path.split(".");
      if (parts.length === 1) {
        delete copy[parts[0]];
      } else if (parts.length === 2 && Array.isArray(copy[parts[0]])) {
        for (const item of copy[parts[0]]) {
          if (item && typeof item === "object") delete item[parts[1]];
        }
      }
    }
    return copy;
  }

  const universes = {
    listIndexes() {
      return { async toArray() {
        return [
          { name: "unique_room_code", key: { roomCode: 1 }, unique: true },
          { name: "unique_creation_attempt", key: { creationAttemptId: 1 }, unique: true },
          { name: "universe_state", key: { state: 1 } },
          {
            name: "unique_universe_session_token", key: { "sessions.tokenVerifier": 1 }, unique: true,
            partialFilterExpression: { "sessions.tokenVerifier": { $exists: true } },
          },
        ];
      } };
    },
    async findOne(filter, options) {
      const found = [...records.values()].find((record) => matches(record, filter));
      return found ? applyProjection(found, options?.projection) : null;
    },
    find(filter, { limit }) {
      return { async toArray() {
        return [...records.values()].filter((record) => matches(record, filter))
          .slice(0, limit).map(({ _id }) => ({ _id }));
      } };
    },
    async insertOne(record) {
      for (const stored of records.values()) {
        for (const field of ["_id", "creationAttemptId", "roomCode"]) {
          if (stored[field] === record[field]) {
            throw Object.assign(new Error("Duplicate key"), { code: 11000, keyPattern: { [field]: 1 } });
          }
        }
      }
      records.set(record._id, structuredClone(record));
      return { acknowledged: true };
    },
    async replaceOne(filter, next, options) {
      const current = records.get(filter._id);
      if (options.upsert !== false) throw new Error("Unexpected upsert.");
      if (!current || !matches(current, filter)) return { matchedCount: 0 };
      records.set(next._id, structuredClone(next));
      return { matchedCount: 1 };
    },
    async updateOne(filter, update, options) {
      if (options?.upsert !== undefined && options.upsert !== false) throw new Error("Unexpected upsert.");
      const current = "_id" in filter
        ? records.get(filter._id)
        : [...records.values()].find((record) => matches(record, filter));
      if (!current || !matches(current, filter)) return { matchedCount: 0, modifiedCount: 0 };

      // Resolve arrayFilters against the pre-update state, matching MongoDB.
      const matchedIndicesByAlias = new Map();
      for (const filterObj of options?.arrayFilters ?? []) {
        const keys = Object.keys(filterObj);
        if (keys.length === 0) continue;
        const alias = keys[0].split(".")[0];
        const subFilter = Object.fromEntries(keys.map((key) => [key.slice(alias.length + 1), filterObj[key]]));
        const indices = [];
        if (Array.isArray(current.systems)) {
          for (let i = 0; i < current.systems.length; i++) {
            if (matches(current.systems[i], subFilter)) indices.push(i);
          }
        }
        matchedIndicesByAlias.set(alias, indices);
      }

      const next = structuredClone(current);
      for (const [path, value] of Object.entries(update.$set ?? {})) {
        const arrayMatch = /^systems\.\$\[([A-Za-z0-9_]+)\]\.(.+)$/.exec(path);
        if (arrayMatch) {
          const [, alias, prop] = arrayMatch;
          for (const index of matchedIndicesByAlias.get(alias) ?? []) {
            next.systems[index][prop] = structuredClone(value);
          }
        } else {
          next[path] = structuredClone(value);
        }
      }
      for (const [path, delta] of Object.entries(update.$inc ?? {})) {
        next[path] = (next[path] ?? 0) + delta;
      }

      records.set(next._id, next);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async deleteOne(filter) {
      const current = records.get(filter._id);
      if (!current || !matches(current, filter)) return { deletedCount: 0 };
      records.delete(filter._id);
      return { deletedCount: 1 };
    },
  };
  return {
    records, universes,
    collection(name) {
      if (name !== "universes") throw new Error("Unexpected collection.");
      return universes;
    },
  };
}
