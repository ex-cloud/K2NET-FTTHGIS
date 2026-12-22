import * as React from "react";

/**
 * Bulletproof drag-and-drop overlay hook for the File Manager explorer canvas.
 * Uses a drag-depth counter + window dragend/drop/blur/Escape listeners so the
 * drop overlay never gets stuck if the user drags out to OS Explorer or cancels.
 */
export function useCanvasFileDrop({
  enabled,
  onFileDropped,
}: {
  enabled: boolean;
  onFileDropped: (file: File) => void;
}) {
  const [dragActive, setDragActive] = React.useState(false);
  const dragDepthRef = React.useRef(0);

  const clearDragOverlay = React.useCallback(() => {
    dragDepthRef.current = 0;
    setDragActive(false);
  }, []);

  React.useEffect(() => {
    if (!dragActive) return undefined;
    const handleDismiss = () => clearDragOverlay();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") clearDragOverlay();
    };
    window.addEventListener("dragend", handleDismiss);
    window.addEventListener("drop", handleDismiss);
    window.addEventListener("blur", handleDismiss);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("dragend", handleDismiss);
      window.removeEventListener("drop", handleDismiss);
      window.removeEventListener("blur", handleDismiss);
      window.removeEventListener("keydown", handleKey);
    };
  }, [clearDragOverlay, dragActive]);

  const onDragEnter = React.useCallback(
    (e: React.DragEvent) => {
      if (!enabled || !e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setDragActive(true);
    },
    [enabled]
  );

  const onDragOver = React.useCallback(
    (e: React.DragEvent) => {
      if (!enabled || !e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
    },
    [enabled]
  );

  const onDragLeave = React.useCallback(
    (e: React.DragEvent<HTMLElement>) => {
      if (!enabled) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      const nextTarget = e.relatedTarget as Node | null;
      if (dragDepthRef.current === 0 || !nextTarget || !e.currentTarget.contains(nextTarget)) {
        clearDragOverlay();
      }
    },
    [clearDragOverlay, enabled]
  );

  const onDrop = React.useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      clearDragOverlay();
      if (!enabled) return;
      const file = e.dataTransfer.files?.[0];
      if (file) onFileDropped(file);
    },
    [clearDragOverlay, enabled, onFileDropped]
  );

  return {
    dragActive,
    clearDragOverlay,
    dragHandlers: {
      onDragEnter,
      onDragOver,
      onDragLeave,
      onDrop,
    },
  };
}
