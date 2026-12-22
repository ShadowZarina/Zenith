import { demoModeLabels } from "./demo-permissions.js";

export function SessionStatus({ mode }) {
  return (
    <footer className="zenith-status" aria-label="Session and future server status">
      <p>{demoModeLabels[mode]} · Local fixture data · Edits reset on a new sandbox session or refresh.</p>
      <dl className="zenith-status-list">
        <div><dt>Loading:</dt><dd>Local fixtures available</dd></div>
        <div><dt>Save (placeholder):</dt><dd>Server saving pending</dd></div>
        <div><dt>Conflict (placeholder):</dt><dd>Revision checks pending</dd></div>
        <div><dt>Live (placeholder):</dt><dd>No live connection</dd></div>
      </dl>
    </footer>
  );
}

export function StarInspector({ star }) {
  return (
    <section className="zenith-inspector" aria-labelledby="star-inspector-title">
      <h3 id="star-inspector-title">Star inspector (placeholder)</h3>
      <p>{star ? `${star.name} selected.` : "Select a star to inspect it."} Full star details are pending.</p>
    </section>
  );
}
