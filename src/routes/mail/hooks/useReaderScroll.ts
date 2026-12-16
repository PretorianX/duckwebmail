import { useLayoutEffect, useRef } from "react";

// Keep the reading position separate from the temporary attachment view.
// HTML email can grow after mount when the viewer measures its iframe.
export function useReaderScroll(
  id: string,
  enabled: boolean,
  focused: boolean,
  filesOpen: boolean,
  offsets: Map<string, number>
) {
  const pane = useRef<HTMLDivElement>(null);
  const fileOffset = useRef(0);
  useLayoutEffect(() => {
    const el = pane.current;
    if (!enabled || !el) return;
    if (!filesOpen) fileOffset.current = 0;
    let target = filesOpen ? fileOffset.current : (offsets.get(id) ?? 0);
    function update() {
      if (!el) return;
      el.dataset.above = String(el.scrollTop > 1);
      el.dataset.below = String(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
    }
    function restore() {
      if (!el) return;
      if (target > 0) el.scrollTop = target;
      update();
    }
    function remember() {
      if (!el) return;
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      if (target > max + 1) return;
      target = el.scrollTop;
      if (filesOpen) fileOffset.current = target;
      else offsets.set(id, target);
      update();
    }
    el.scrollTop = target;
    const observer = new ResizeObserver(restore);
    observer.observe(el);
    observer.observe(el.firstElementChild!);
    el.addEventListener("scroll", remember);
    update();
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", remember);
    };
  }, [id, enabled, filesOpen, focused, offsets]);
  return pane;
}
