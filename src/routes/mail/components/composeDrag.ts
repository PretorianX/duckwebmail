export type DragPoint = {
  x: number;
  y: number;
};

export type DragFrame = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type DragViewport = {
  width: number;
  height: number;
};

const BLOCKED = "button, input, textarea, select, a, [role='toolbar'], [contenteditable='true']";

export function canStartComposeDrag(target: EventTarget | null): boolean {
  const element = target instanceof Element ? target : target instanceof Text ? target.parentElement : null;
  if (!element) return false;
  return element.closest(BLOCKED) === null;
}

export function dragFrame(rect: Pick<DOMRect, "left" | "top" | "width" | "height">, origin: DragPoint): DragFrame {
  return {
    left: rect.left - origin.x,
    top: rect.top - origin.y,
    width: rect.width,
    height: rect.height
  };
}

export function clampDragOffset(proposed: DragPoint, frame: DragFrame, viewport: DragViewport): DragPoint {
  const maxLeft = Math.max(0, viewport.width - frame.width);
  const maxTop = Math.max(0, viewport.height - frame.height);
  const left = Math.min(Math.max(0, frame.left + proposed.x), maxLeft);
  const top = Math.min(Math.max(0, frame.top + proposed.y), maxTop);
  return {
    x: Math.round(left - frame.left),
    y: Math.round(top - frame.top)
  };
}

export function dragTransform(offset: DragPoint): string | undefined {
  if (offset.x === 0 && offset.y === 0) return undefined;
  return `translate(${offset.x}px, ${offset.y}px)`;
}
