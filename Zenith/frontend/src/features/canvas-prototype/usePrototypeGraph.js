import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { canConnect, getConstellations } from "./graph/graph.js";

export function usePrototypeGraph(graph, dispatchGraph, canEdit, options = {}) {
  const {
    selectedStar: controlledSelectedStar,
    onSelectStar,
    selectedEdge: controlledSelectedEdge,
    onSelectEdge,
    onClearSelection,
    onAddStar,
    onRenameStar,
    onRemoveStar,
    onInspectEntity,
    getStarColor,
    showInspectInToolbar = false,
    hideNodeToolbar = false,
    onMessage,
    onBlockedAction,
    onConnectModeChange,
    openEdgeCardOnSelect = true,
  } = options;

  const isStarControlled = controlledSelectedStar !== undefined;
  const isEdgeControlled = controlledSelectedEdge !== undefined;

  const [internalSelectedStar, setInternalSelectedStar] = useState(null);
  const [internalSelectedEdge, setInternalSelectedEdge] = useState(null);
  const [connectingFrom, setConnectingFrom] = useState(null);
  const [cardEdge, setCardEdge] = useState(null);
  const initialMessage = canEdit
    ? "Select a star, then choose Connect."
    : "Select a star or link to inspect it.";
  const [message, setMessage] = useState(initialMessage);

  const selectedStar = isStarControlled ? controlledSelectedStar : internalSelectedStar;
  const selectedEdge = isEdgeControlled ? controlledSelectedEdge : internalSelectedEdge;

  const onSelectStarRef = useRef(onSelectStar);
  const onSelectEdgeRef = useRef(onSelectEdge);
  const onClearSelectionRef = useRef(onClearSelection);
  const onAddStarRef = useRef(onAddStar);
  const onRenameStarRef = useRef(onRenameStar);
  const onRemoveStarRef = useRef(onRemoveStar);
  const onInspectEntityRef = useRef(onInspectEntity);
  const getStarColorRef = useRef(getStarColor);
  const onMessageRef = useRef(onMessage);
  const onBlockedActionRef = useRef(onBlockedAction);
  const onConnectModeChangeRef = useRef(onConnectModeChange);

  useEffect(() => {
    onSelectStarRef.current = onSelectStar;
    onSelectEdgeRef.current = onSelectEdge;
    onClearSelectionRef.current = onClearSelection;
    onAddStarRef.current = onAddStar;
    onRenameStarRef.current = onRenameStar;
    onRemoveStarRef.current = onRemoveStar;
    onInspectEntityRef.current = onInspectEntity;
    getStarColorRef.current = getStarColor;
    onMessageRef.current = onMessage;
    onBlockedActionRef.current = onBlockedAction;
    onConnectModeChangeRef.current = onConnectModeChange;
  });

  const emitMessage = useCallback((text) => {
    setMessage(text);
    onMessageRef.current?.(text);
  }, []);

  const setConnectSource = useCallback((sourceId) => {
    setConnectingFrom(sourceId);
    onConnectModeChangeRef.current?.(sourceId);
  }, []);

  const activeConnectingFrom = useMemo(() => {
    if (!connectingFrom) return null;
    return graph.stars.some((star) => star.id === connectingFrom) ? connectingFrom : null;
  }, [connectingFrom, graph.stars]);

  const activeCardEdge = useMemo(() => {
    if (!cardEdge) return null;
    return graph.connections.some((edge) => edge.id === cardEdge) ? cardEdge : null;
  }, [cardEdge, graph.connections]);

  const isolatedStarIds = useMemo(() => {
    const connected = new Set();
    for (const edge of graph.connections) {
      connected.add(edge.source);
      connected.add(edge.target);
    }
    const isolated = new Set();
    for (const star of graph.stars) {
      if (!connected.has(star.id)) isolated.add(star.id);
    }
    return isolated;
  }, [graph.stars, graph.connections]);

  const constellations = useMemo(() => getConstellations(graph), [graph]);

  const dispatch = useCallback((action) => {
    if (canEdit) dispatchGraph(action);
  }, [canEdit, dispatchGraph]);

  const startConnection = useCallback((id) => {
    if (!canEdit) return;
    if (!graph.stars.some((star) => star.id === id)) return;
    setConnectSource(id);
    if (onSelectStarRef.current) {
      onSelectStarRef.current(id);
    } else if (!isStarControlled) {
      setInternalSelectedStar(id);
      if (!isEdgeControlled) setInternalSelectedEdge(null);
    }
    setCardEdge(null);
    emitMessage("Choose another star. Escape cancels.");
  }, [canEdit, graph.stars, isStarControlled, isEdgeControlled, setConnectSource, emitMessage]);

  const cancelConnection = useCallback(() => {
    setConnectSource(null);
    emitMessage(initialMessage);
  }, [setConnectSource, emitMessage, initialMessage]);

  const chooseTarget = useCallback((target) => {
    if (!canEdit || !activeConnectingFrom) return;
    const decision = canConnect(graph, activeConnectingFrom, target);
    if (!decision.allowed) {
      emitMessage(decision.reason);
      onBlockedActionRef.current?.();
      return;
    }
    const id = crypto.randomUUID();
    dispatch({ type: "connect", id, source: activeConnectingFrom, target });
    setConnectSource(null);
    if (onSelectEdgeRef.current) {
      onSelectEdgeRef.current(id);
    } else {
      if (!isStarControlled) setInternalSelectedStar(null);
      if (!isEdgeControlled) setInternalSelectedEdge(id);
    }
    setCardEdge(openEdgeCardOnSelect ? id : null);
    emitMessage("Connection created. A name and tags are optional.");
  }, [
    canEdit,
    activeConnectingFrom,
    graph,
    dispatch,
    setConnectSource,
    isStarControlled,
    isEdgeControlled,
    openEdgeCardOnSelect,
    emitMessage,
  ]);

  const removeConnection = useCallback((id) => {
    if (!canEdit) return;
    dispatch({ type: "remove-connection", id });
    if (selectedEdge === id) {
      if (onSelectEdgeRef.current) {
        onSelectEdgeRef.current(null);
      } else if (!isEdgeControlled) {
        setInternalSelectedEdge(null);
      }
    }
    setCardEdge((current) => (current === id ? null : current));
    emitMessage("Connection removed.");
  }, [canEdit, dispatch, selectedEdge, isEdgeControlled, emitMessage]);

  const selectStar = useCallback((id, selectOptions) => {
    if (canEdit && activeConnectingFrom) {
      chooseTarget(id);
      return;
    }
    if (onSelectStarRef.current) {
      onSelectStarRef.current(id, selectOptions);
    } else {
      if (!isStarControlled) setInternalSelectedStar(id);
      if (!isEdgeControlled) setInternalSelectedEdge(null);
    }
    setCardEdge(null);
    emitMessage(canEdit ? "Choose Connect to link this star to another." : "Star selected.");
  }, [canEdit, activeConnectingFrom, chooseTarget, isStarControlled, isEdgeControlled, emitMessage]);

  const selectEdge = useCallback((id) => {
    setConnectSource(null);
    if (onSelectEdgeRef.current) {
      onSelectEdgeRef.current(id);
    } else {
      if (!isStarControlled) setInternalSelectedStar(null);
      if (!isEdgeControlled) setInternalSelectedEdge(id);
    }
    setCardEdge(openEdgeCardOnSelect ? id : null);
    emitMessage(canEdit ? "Edit the connection name and tags, or delete it." : "Viewing connection details.");
  }, [canEdit, setConnectSource, isStarControlled, isEdgeControlled, openEdgeCardOnSelect, emitMessage]);

  const openEdgeCard = useCallback((id) => {
    setConnectSource(null);
    if (onSelectEdgeRef.current) {
      onSelectEdgeRef.current(id);
    } else {
      if (!isStarControlled) setInternalSelectedStar(null);
      if (!isEdgeControlled) setInternalSelectedEdge(id);
    }
    setCardEdge(id);
  }, [setConnectSource, isStarControlled, isEdgeControlled]);

  const clearSelection = useCallback(() => {
    setConnectSource(null);
    if (onClearSelectionRef.current) {
      onClearSelectionRef.current();
    } else {
      if (onSelectStarRef.current) onSelectStarRef.current(null);
      else if (!isStarControlled) setInternalSelectedStar(null);

      if (onSelectEdgeRef.current) onSelectEdgeRef.current(null);
      else if (!isEdgeControlled) setInternalSelectedEdge(null);
    }
    setCardEdge(null);
    emitMessage(initialMessage);
  }, [setConnectSource, isStarControlled, isEdgeControlled, emitMessage, initialMessage]);

  const closeCard = useCallback(() => setCardEdge(null), []);

  const hasAddStar = Boolean(onAddStar);
  const hasRenameStar = Boolean(onRenameStar);
  const hasRemoveStar = Boolean(onRemoveStar);
  const hasInspectEntity = Boolean(onInspectEntity);
  const hasGetStarColor = Boolean(getStarColor);

  const addStar = useCallback((payload) => {
    if (!canEdit) return;
    onAddStarRef.current?.(payload);
  }, [canEdit]);

  const renameStar = useCallback((payload) => {
    if (!canEdit) return;
    onRenameStarRef.current?.(payload);
  }, [canEdit]);

  const removeStar = useCallback((id) => {
    if (!canEdit) return;
    if (activeConnectingFrom === id) setConnectSource(null);
    setCardEdge((current) => {
      if (!current) return null;
      const edge = graph.connections.find((item) => item.id === current);
      return edge && (edge.source === id || edge.target === id) ? null : current;
    });
    if (!isStarControlled && selectedStar === id) {
      setInternalSelectedStar(null);
    }
    onRemoveStarRef.current?.(id);
    emitMessage("Star removed.");
  }, [canEdit, activeConnectingFrom, setConnectSource, graph.connections, isStarControlled, selectedStar, emitMessage]);

  const inspectStar = useCallback((id) => {
    if (onInspectEntityRef.current) {
      onInspectEntityRef.current("star", id);
    } else {
      selectStar(id);
    }
  }, [selectStar]);

  const resolveStarColor = useCallback((id) => {
    return getStarColorRef.current?.(id);
  }, []);

  const isStarIsolated = useCallback((id) => {
    return isolatedStarIds.has(id);
  }, [isolatedStarIds]);

  const hasOpenEdgeCard = Boolean(activeCardEdge);

  const actions = useMemo(() => ({
    canEdit,
    startConnection,
    cancelConnection,
    chooseTarget,
    removeConnection,
    selectStar,
    selectEdge,
    openEdgeCard,
    isStarIsolated,
    showInspectInToolbar,
    hideNodeToolbar,
    hasOpenEdgeCard,
    ...(hasAddStar ? { addStar } : {}),
    ...(hasRenameStar ? { renameStar } : {}),
    ...(hasRemoveStar ? { removeStar } : {}),
    ...(hasInspectEntity ? { inspectStar } : {}),
    ...(hasGetStarColor ? { getStarColor: resolveStarColor } : {}),
  }), [
    canEdit,
    startConnection,
    cancelConnection,
    chooseTarget,
    removeConnection,
    selectStar,
    selectEdge,
    openEdgeCard,
    isStarIsolated,
    showInspectInToolbar,
    hideNodeToolbar,
    hasOpenEdgeCard,
    hasAddStar,
    addStar,
    hasRenameStar,
    renameStar,
    hasRemoveStar,
    removeStar,
    hasInspectEntity,
    inspectStar,
    hasGetStarColor,
    resolveStarColor,
  ]);

  return {
    graph,
    dispatch,
    selectedStar,
    selectedEdge,
    connectingFrom: activeConnectingFrom,
    cardEdge: activeCardEdge,
    message,
    constellations,
    isolatedStarIds,
    actions,
    selectStar,
    selectEdge,
    openEdgeCard,
    clearSelection,
    closeCard,
  };
}
