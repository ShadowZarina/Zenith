import { ApiError } from "../contracts/errors.js";
import { isDomainId, isRevision, limits, MAX_JSON_BYTES } from "../contracts/model.js";

function invalid(field) {
  throw new ApiError("INVALID_GRAPH", { field });
}

function checkShape(value, allowed, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Object.keys(value).some((key) => !allowed.includes(key))) invalid(field);
}

function id(value, field) {
  if (!isDomainId(value)) invalid(field);
  return value;
}

function text(value, maxLength, field, allowEmpty = false) {
  if (typeof value !== "string" || value.length > maxLength || (!allowEmpty && !value.trim())) invalid(field);
  return value;
}

function tags(value, field) {
  if (!Array.isArray(value) || value.length > limits.tags) invalid(field);
  const normalized = value.map((tag, index) => text(tag, limits.tagLength, `${field}[${index}]`).trim());
  if (new Set(normalized).size !== normalized.length) invalid(field);
  return normalized;
}

function coordinate(value, field) {
  if (!Number.isFinite(value) || Math.abs(value) > limits.coordinate) invalid(field);
  return value;
}

function validateStar(star, parent, field) {
  checkShape(star, ["id", "name", "galaxyId", "systemId", "position", "description", "tags"], field);
  if (star.galaxyId !== parent.galaxyId || star.systemId !== parent.systemId) invalid(field);
  checkShape(star.position, ["x", "y"], `${field}.position`);
  const result = {
    id: id(star.id, `${field}.id`),
    name: text(star.name, limits.name, `${field}.name`).trim(),
    galaxyId: parent.galaxyId,
    systemId: parent.systemId,
    position: {
      x: coordinate(star.position.x, `${field}.position.x`),
      y: coordinate(star.position.y, `${field}.position.y`),
    },
  };
  if (star.description !== undefined) result.description = text(star.description, limits.description, `${field}.description`, true);
  if (star.tags !== undefined) result.tags = tags(star.tags, `${field}.tags`);
  return result;
}

function validateConnection(edge, starIds, field) {
  checkShape(edge, ["id", "source", "target", "label", "tags"], field);
  const source = id(edge.source, `${field}.source`);
  const target = id(edge.target, `${field}.target`);
  if (!starIds.has(source) || !starIds.has(target) || source === target) invalid(field);
  const result = { id: id(edge.id, `${field}.id`), source, target, tags: tags(edge.tags, `${field}.tags`) };
  if (edge.label !== undefined) {
    const label = text(edge.label, limits.label, `${field}.label`, true).trim();
    if (label) result.label = label;
  }
  return result;
}

// Parent IDs come from the authorized persisted system, never from the request body.
export function validateGraphSnapshot(graph, parent) {
  if (![parent?.universeId, parent?.galaxyId, parent?.systemId].every(isDomainId)) {
    throw new TypeError("Validated system context is required.");
  }
  checkShape(graph, ["stars", "connections"], "graph");
  if (!Array.isArray(graph.stars) || graph.stars.length > limits.stars) invalid("stars");
  if (!Array.isArray(graph.connections) || graph.connections.length > limits.connections) invalid("connections");

  const starIds = new Set();
  const stars = [];
  for (const [index, star] of graph.stars.entries()) {
    const field = `stars[${index}]`;
    const validated = validateStar(star, parent, field);
    if (starIds.has(validated.id)) invalid(`${field}.id`);
    starIds.add(validated.id);
    stars.push(validated);
  }
  const connectionIds = new Set();
  const pairs = new Set();
  const connections = [];
  for (const [index, edge] of graph.connections.entries()) {
    const field = `connections[${index}]`;
    const validated = validateConnection(edge, starIds, field);
    if (connectionIds.has(validated.id)) invalid(`${field}.id`);
    connectionIds.add(validated.id);
    // IDs exclude the separator. Sorting the two endpoints makes the pair undirected.
    const pair = [validated.source, validated.target].sort().join(":");
    if (pairs.has(pair)) invalid(field);
    pairs.add(pair);
    connections.push(validated);
  }
  return { stars, connections };
}

export function validateGraphSave(body, parent) {
  checkShape(body, ["expectedRevision", "stars", "connections"], "body");
  if (!isRevision(body.expectedRevision) || body.expectedRevision === Number.MAX_SAFE_INTEGER) invalid("expectedRevision");
  const graph = validateGraphSnapshot({ stars: body.stars, connections: body.connections }, parent);
  const save = { expectedRevision: body.expectedRevision, ...graph };
  if (new TextEncoder().encode(JSON.stringify(save)).byteLength > MAX_JSON_BYTES) {
    throw new ApiError("PAYLOAD_TOO_LARGE");
  }
  return save;
}
