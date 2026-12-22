import { useCallback, useMemo, useState } from "react";
import { canConnect, getConstellations } from "./graph/graph.js";

export function usePrototypeGraph(graph, dispatchGraph, canEdit) {
  const [selectedStar, setSelectedStar] = useState(null);
  const [selectedEdge, setSelectedEdge] = useState(null);
  const [connectingFrom, setConnectingFrom] = useState(null);
  const [cardEdge, setCardEdge] = useState(null);
  const initialMessage = canEdit ? "Select a star, then choose Connect." : "Select a star or link to inspect it.";
  const [message, setMessage] = useState(initialMessage);

  const dispatch = useCallback((action) => {
    if (canEdit) dispatchGraph(action);
  }, [canEdit, dispatchGraph]);

  const startConnection = useCallback((id) => {
    if (!canEdit) return;
    setConnectingFrom(id);
    setSelectedStar(id);
    setSelectedEdge(null);
    setCardEdge(null);
    setMessage("Choose another star. Escape cancels.");
  }, [canEdit]);

  const chooseTarget = useCallback((target) => {
    if (!canEdit || !connectingFrom) return;
    const decision = canConnect(graph, connectingFrom, target);
    if (!decision.allowed) { setMessage(decision.reason); return; }
    const id = crypto.randomUUID();
    dispatch({ type: "connect", id, source: connectingFrom, target });
    setConnectingFrom(null);
    setSelectedStar(null);
    setSelectedEdge(id);
    setCardEdge(id);
    setMessage("Connection created. A name and tags are optional.");
  }, [canEdit, connectingFrom, graph, dispatch]);

  const removeConnection = useCallback((id) => {
    if (!canEdit) return;
    dispatch({ type: "remove-connection", id });
    setSelectedEdge((current) => current === id ? null : current);
    setCardEdge((current) => current === id ? null : current);
    setMessage("Connection removed.");
  }, [canEdit, dispatch]);

  const selectStar = useCallback((id) => {
    if (canEdit && connectingFrom) { chooseTarget(id); return; }
    setSelectedStar(id);
    setSelectedEdge(null);
    setCardEdge(null);
    setMessage(canEdit ? "Choose Connect to link this star to another." : "Star selected.");
  }, [canEdit, connectingFrom, chooseTarget]);

  const selectEdge = useCallback((id) => {
    setConnectingFrom(null);
    setSelectedStar(null);
    setSelectedEdge(id);
    setCardEdge(id);
    setMessage(canEdit ? "Edit the connection name and tags, or delete it." : "Viewing connection details.");
  }, [canEdit]);

  const clearSelection = useCallback(() => {
    setConnectingFrom(null);
    setSelectedStar(null);
    setSelectedEdge(null);
    setCardEdge(null);
    setMessage(initialMessage);
  }, [initialMessage]);

  const actions = useMemo(() => ({ canEdit, startConnection, chooseTarget, removeConnection, selectStar }),
    [canEdit, startConnection, chooseTarget, removeConnection, selectStar]);

  return {
    graph, dispatch, selectedStar, selectedEdge, connectingFrom, cardEdge, message,
    constellations: getConstellations(graph),
    actions,
    selectStar, selectEdge, clearSelection,
    closeCard: () => setCardEdge(null),
  };
}
