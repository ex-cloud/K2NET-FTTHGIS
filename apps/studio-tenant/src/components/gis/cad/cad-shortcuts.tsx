import * as React from "react";
import type { CadTool, ScreenSelectionBox, SnapTarget } from "./cad-types";

export const TOOL_SHORTCUTS: Record<string, CadTool> = {
  v: "select",
  b: "box_select",
  h: "pan",
  l: "distribution",
  f: "feeder",
  d: "drop",
  p: "pole",
  o: "odp",
  c: "odc",
  j: "closure",
  n: "homepass",
  k: "pop",
  g: "polygon",
  r: "rectangle",
  q: "circle",
  e: "redline",
  x: "split",
  m: "measure",
  y: "measure_area",
  a: "annotation",
};

export function CadSelectionBoxOverlay({ box }: { box: ScreenSelectionBox | null }) {
  if (!box) return null;
  return (
    <div
      className="pointer-events-none absolute z-20 border-2 border-primary bg-primary/15"
      style={{
        left: Math.min(box.x1, box.x2),
        top: Math.min(box.y1, box.y2),
        width: Math.abs(box.x2 - box.x1),
        height: Math.abs(box.y2 - box.y1),
      }}
    />
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  const tag = (target as HTMLElement)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function handleModifierShortcut(
  e: KeyboardEvent,
  key: string,
  selectedCount: number,
  actions: { undo: () => void; redo: () => void; copy: () => void; paste: () => void; duplicate: () => void }
): boolean {
  if (key === "z") { e.preventDefault(); if (e.shiftKey) actions.redo(); else actions.undo(); return true; }
  if (key === "y") { e.preventDefault(); actions.redo(); return true; }
  if (key === "c" && selectedCount > 0) { e.preventDefault(); actions.copy(); return true; }
  if (key === "v") { e.preventDefault(); actions.paste(); return true; }
  if (key === "d" && selectedCount > 0) { e.preventDefault(); actions.duplicate(); return true; }
  return false;
}

export function useCadKeyboardShortcuts({
  isLocked,
  toolRef,
  activeLineRef,
  selectedCount,
  handleSelectTool,
  finishPolygonShape,
  finishCurrentLine,
  handleUndo,
  handleRedo,
  handleCopy,
  handlePaste,
  handleDuplicate,
  handleBulkDelete,
  onEscape,
}: {
  isLocked: boolean;
  toolRef: React.MutableRefObject<CadTool>;
  activeLineRef: React.MutableRefObject<[number, number][]>;
  selectedCount: number;
  handleSelectTool: (t: CadTool) => void;
  finishPolygonShape: (ring: [number, number][]) => void;
  finishCurrentLine: (s: SnapTarget | null) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  handleCopy: () => void;
  handlePaste: () => void;
  handleDuplicate: () => void;
  handleBulkDelete: () => void;
  onEscape: () => void;
}) {
  React.useEffect(() => {
    const modActions = { undo: handleUndo, redo: handleRedo, copy: handleCopy, paste: handlePaste, duplicate: handleDuplicate };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isLocked || isEditableTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) { handleModifierShortcut(e, key, selectedCount, modActions); return; }
      if (!e.altKey && TOOL_SHORTCUTS[key]) { e.preventDefault(); handleSelectTool(TOOL_SHORTCUTS[key]); return; }
      if (e.key === "Enter") {
        if (toolRef.current === "polygon" && activeLineRef.current.length >= 3) { e.preventDefault(); finishPolygonShape(activeLineRef.current); }
        else if (activeLineRef.current.length >= 2) { e.preventDefault(); finishCurrentLine(null); }
      } else if (e.key === "Escape") {
        onEscape();
      } else if (e.key === "Delete" && selectedCount > 0) {
        e.preventDefault(); handleBulkDelete();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isLocked, toolRef, activeLineRef, selectedCount, handleSelectTool, finishPolygonShape, finishCurrentLine, handleUndo, handleRedo, handleCopy, handlePaste, handleDuplicate, handleBulkDelete, onEscape]);
}
