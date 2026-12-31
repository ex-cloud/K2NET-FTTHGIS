import * as React from "react";
import { Eraser } from "lucide-react";
import { Button } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";

export interface FieldSignaturePadHandle {
  isEmpty: () => boolean;
  clear: () => void;
  exportPngBlob: () => Promise<Blob | null>;
}

interface FieldSignaturePadProps {
  onHasStrokeChange?: (hasStroke: boolean) => void;
}

const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 240;

export const FieldSignaturePad = React.forwardRef<
  FieldSignaturePadHandle,
  FieldSignaturePadProps
>(function FieldSignaturePad({ onHasStrokeChange }, ref) {
  const { t } = useTranslation();
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const drawingRef = React.useRef(false);
  const hasStrokeRef = React.useRef(false);
  const [hasStroke, setHasStroke] = React.useState(false);

  const resetCanvasBackground = React.useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    // Subtle signature baseline guide for legible handover signing
    ctx.save();
    ctx.strokeStyle = "#e4e4e7";
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(32, CANVAS_HEIGHT - 44);
    ctx.lineTo(CANVAS_WIDTH - 32, CANVAS_HEIGHT - 44);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }, []);

  React.useEffect(() => {
    resetCanvasBackground();
  }, [resetCanvasBackground]);

  const handleClear = React.useCallback(() => {
    resetCanvasBackground();
    hasStrokeRef.current = false;
    setHasStroke(false);
    onHasStrokeChange?.(false);
  }, [resetCanvasBackground, onHasStrokeChange]);

  React.useImperativeHandle(
    ref,
    () => ({
      isEmpty: () => !hasStrokeRef.current,
      clear: handleClear,
      exportPngBlob: () =>
        new Promise<Blob | null>((resolve) => {
          const canvas = canvasRef.current;
          if (!canvas || !hasStrokeRef.current) {
            resolve(null);
            return;
          }
          canvas.toBlob((blob) => resolve(blob), "image/png");
        }),
    }),
    [handleClear]
  );

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH,
      y: ((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const { x, y } = getCoords(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    if (!hasStrokeRef.current) {
      hasStrokeRef.current = true;
      setHasStroke(true);
      onHasStrokeChange?.(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore pointer capture release errors
    }
  };

  return (
    <div className="space-y-2">
      <div className="relative rounded-lg border border-border overflow-hidden bg-background">
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-40 touch-none cursor-crosshair block"
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">
          {t("fieldOps.esign_canvas_hint")}
        </span>
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={!hasStroke}
          onClick={handleClear}
        >
          <Eraser className="size-3 mr-1" />
          {t("fieldOps.esign_clear_btn")}
        </Button>
      </div>
    </div>
  );
});
