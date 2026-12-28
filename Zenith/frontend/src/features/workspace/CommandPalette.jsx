import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Dialog, DialogPopup } from "../../components/ui/index.js";

export function CommandPalette({
  open = false,
  onOpenChange,
  galaxies = [],
  systems = [],
  graphs = {},
  revisions = {},
  canEdit = false,
  onAddStar,
  onCreateGalaxy,
  onCreateSystem,
  onFitView,
  onZoomOutLevel,
  onToggleWayfinder,
  onToggleInspector,
  onOpenSharing,
  onOpenLab,
  onGoEntry,
  onNavigateLevel,
  portalContainer,
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const itemRefs = useRef([]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  const items = useMemo(() => {
    const galaxyById = new Map(galaxies.map((galaxy) => [galaxy.id, galaxy]));
    const list = [];

    if (canEdit) {
      list.push({ id: "act-add-star", group: "Actions", label: "Add star", meta: "N", run: () => onAddStar?.() });
      list.push({ id: "act-new-galaxy", group: "Actions", label: "Create galaxy", meta: "New", run: () => onCreateGalaxy?.() });
      list.push({ id: "act-new-system", group: "Actions", label: "Create star system", meta: "New", run: () => onCreateSystem?.() });
    }
    list.push({ id: "act-fit", group: "Actions", label: "Fit view", meta: "F", run: () => onFitView?.() });
    list.push({ id: "act-zoom-out", group: "Actions", label: "Zoom out one level", meta: "Up", run: () => onZoomOutLevel?.() });
    list.push({ id: "act-wayfinder", group: "Actions", label: "Toggle Wayfinder", meta: "Rail", run: () => onToggleWayfinder?.() });
    list.push({ id: "act-inspector", group: "Actions", label: "Toggle Inspector", meta: "Rail", run: () => onToggleInspector?.() });
    list.push({ id: "act-sharing", group: "Actions", label: "Open Sharing & Keys", meta: "Keys", run: () => onOpenSharing?.() });
    list.push({ id: "act-lab", group: "Actions", label: "Open Lab", meta: "Sim", run: () => onOpenLab?.() });
    list.push({ id: "act-entry", group: "Actions", label: "Back to Entry", meta: "Page 1", run: () => onGoEntry?.() });

    for (const galaxy of galaxies) {
      list.push({
        id: `gal-${galaxy.id}`,
        group: "Galaxies",
        label: galaxy.name,
        meta: `${systems.filter((sys) => sys.galaxyId === galaxy.id).length} systems`,
        run: () => onNavigateLevel?.({ level: "galaxy", galaxyId: galaxy.id, systemId: null }),
      });
    }

    for (const sys of systems) {
      const parentName = galaxyById.get(sys.galaxyId)?.name ?? "Galaxy";
      list.push({
        id: `sys-${sys.id}`,
        group: "Star systems",
        label: `${parentName} / ${sys.name}`,
        meta: `rev ${revisions[sys.id] ?? 0}`,
        run: () => onNavigateLevel?.({ level: "system", galaxyId: sys.galaxyId, systemId: sys.id }),
      });
    }

    for (const sys of systems) {
      const parentName = galaxyById.get(sys.galaxyId)?.name ?? "Galaxy";
      for (const star of graphs[sys.id]?.stars ?? []) {
        const tag = star.tags?.[0];
        list.push({
          id: `star-${star.id}`,
          group: "Stars",
          label: star.name,
          meta: `${parentName} / ${sys.name}${tag ? ` · #${tag}` : ""}`,
          run: () => onNavigateLevel?.({
            level: "system",
            galaxyId: sys.galaxyId,
            systemId: sys.id,
            starId: star.id,
          }),
        });
      }
    }

    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.label.toLowerCase().includes(q)
        || item.group.toLowerCase().includes(q)
        || item.meta.toLowerCase().includes(q),
    );
  }, [
    galaxies,
    systems,
    graphs,
    revisions,
    canEdit,
    query,
    onAddStar,
    onCreateGalaxy,
    onCreateSystem,
    onFitView,
    onZoomOutLevel,
    onToggleWayfinder,
    onToggleInspector,
    onOpenSharing,
    onOpenLab,
    onGoEntry,
    onNavigateLevel,
  ]);

  useEffect(() => {
    setActiveIndex((prev) => (items.length === 0 ? 0 : Math.min(prev, items.length - 1)));
  }, [items.length]);

  useEffect(() => {
    itemRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  function executeItem(item) {
    if (!item) return;
    onOpenChange?.(false);
    item.run();
  }

  function handleKeyDown(event) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (items.length > 0) setActiveIndex((prev) => (prev + 1) % items.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length > 0) setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      executeItem(items[activeIndex]);
    }
  }

  let lastGroup = "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup
        command
        showClose={false}
        title="Search and commands"
        aria-label="Search and commands"
        initialFocus={inputRef}
        container={portalContainer}
      >
        <div className="cmd-input-row">
          <Search size={15} strokeWidth={1.5} style={{ color: "var(--ink-caption)", flexShrink: 0 }} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search actions, galaxies, systems, or stars…"
            aria-label="Filter commands"
            aria-activedescendant={items[activeIndex] ? `cmd-opt-${items[activeIndex].id}` : undefined}
          />
          <kbd className="kbd">Esc</kbd>
        </div>

        <div className="cmd-results" role="listbox" aria-label="Command results">
          {items.length === 0 ? (
            <p className="inline-hint" style={{ padding: "16px 10px", textAlign: "center" }}>
              No matching commands or stars.
            </p>
          ) : (
            items.map((item, idx) => {
              const showHeader = item.group !== lastGroup;
              lastGroup = item.group;
              const isActive = idx === activeIndex;
              return (
                <div key={item.id}>
                  {showHeader ? <div className="cmd-group-label">{item.group}</div> : null}
                  <button
                    id={`cmd-opt-${item.id}`}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    className={`cmd-item ${isActive ? "is-active" : ""}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => executeItem(item)}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {item.label}
                    </span>
                    <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)", flexShrink: 0 }}>
                      {item.meta}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </DialogPopup>
    </Dialog>
  );
}
