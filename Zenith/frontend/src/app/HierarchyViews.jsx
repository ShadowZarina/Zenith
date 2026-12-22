export function EntryView({ onEnter, children }) {
  return (
    <section aria-labelledby="entry-title" className="zenith-page">
      <h2 id="entry-title">Open Zenith</h2>
      <p>Explore a local fixture universe. Starting a new sandbox or refreshing resets your changes.</p>
      <button onClick={onEnter}>Enter sandbox</button>
      {children}
    </section>
  );
}

export function UniverseView({ universe, galaxies, onOpenGalaxy, children }) {
  return (
    <section aria-labelledby="universe-title" className="zenith-page">
      <h2 id="universe-title">{universe.name}</h2>
      <h3>Galaxies</h3>
      <ul className="zenith-entities">
        {galaxies.map((galaxy) => (
          <li key={galaxy.id}><button onClick={() => onOpenGalaxy(galaxy.id)}>{galaxy.name}</button></li>
        ))}
      </ul>
      {children}
    </section>
  );
}

export function GalaxyView({ universe, galaxy, systems, onOpenSystem, children }) {
  return (
    <section aria-labelledby="galaxy-title" className="zenith-page">
      <p>{universe.name} / {galaxy.name}</p>
      <h2 id="galaxy-title">{galaxy.name}</h2>
      <h3>Star systems</h3>
      <ul className="zenith-entities">
        {systems.map((system) => (
          <li key={system.id}><button onClick={() => onOpenSystem(system.id)}>{system.name}</button></li>
        ))}
      </ul>
      {children}
    </section>
  );
}
