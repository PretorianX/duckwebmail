import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

import { canStartComposeDrag, clampDragOffset, dragFrame, dragTransform, type DragPoint } from "./composeDrag";

type DragSession = {
  pointerId: number;
  startX: number;
  startY: number;
  origin: DragPoint;
  frame: ReturnType<typeof dragFrame>;
};

const ZERO: DragPoint = { x: 0, y: 0 };

export function useComposeDrag(enabled: boolean) {
  const panelRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<DragSession | null>(null);
  const offsetRef = useRef<DragPoint>(ZERO);
  const [offset, setOffset] = useState<DragPoint>(ZERO);
  const [dragging, setDragging] = useState(false);
  const [trackedEnabled, setTrackedEnabled] = useState(enabled);

  if (enabled !== trackedEnabled) {
    setTrackedEnabled(enabled);
    if (!enabled) {
      sessionRef.current = null;
      offsetRef.current = ZERO;
      setOffset(ZERO);
      setDragging(false);
    }
  }

  useEffect(() => {
    if (!enabled) return;

    const onMove = (event: PointerEvent) => {
      const session = sessionRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      const next = clampDragOffset(
        {
          x: session.origin.x + (event.clientX - session.startX),
          y: session.origin.y + (event.clientY - session.startY)
        },
        session.frame,
        { width: window.innerWidth, height: window.innerHeight }
      );
      offsetRef.current = next;
      setOffset(next);
    };

    const onEnd = (event: PointerEvent) => {
      const session = sessionRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      sessionRef.current = null;
      setDragging(false);
    };

    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onEnd);
    document.addEventListener("pointercancel", onEnd);
    return () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onEnd);
      document.removeEventListener("pointercancel", onEnd);
    };
  }, [enabled]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!enabled || event.button !== 0 || !canStartComposeDrag(event.target)) return;
    const panel = panelRef.current;
    if (!panel) return;
    const origin = offsetRef.current;
    sessionRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin,
      frame: dragFrame(panel.getBoundingClientRect(), origin)
    };
    setDragging(true);
    event.preventDefault();
  };

  const transform = enabled ? dragTransform(offset) : undefined;

  return {
    panelRef,
    dragging: enabled && dragging,
    panelStyle: transform ? { transform } : undefined,
    headerProps: enabled ? { onPointerDown } : {}
  };
}
