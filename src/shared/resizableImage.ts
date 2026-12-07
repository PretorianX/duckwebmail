import Image from "@tiptap/extension-image";
import type { Node as ProseNode } from "@tiptap/pm/model";

declare module "@tiptap/extension-image" {
  interface SetImageOptions {
    dataCid?: string;
  }
}

const MIN_WIDTH = 48;
const MAX_WIDTH = 800;

export function clampImageWidth(start: number, delta: number): number {
  return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, start + delta)));
}

export function createComposeImage(resizeLabel: string) {
  return Image.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        width: {
          default: null,
          parseHTML: (element) => {
            const el = element as HTMLElement;
            const raw = el.getAttribute("width") || el.style.width || "";
            const trimmed = raw.trim();
            if (!trimmed || trimmed.includes("%") || trimmed.includes("rem") || trimmed.includes("em") || trimmed.includes("vw") || trimmed.includes("vh")) {
              return null;
            }
            const width = Number.parseInt(trimmed, 10);
            return Number.isFinite(width) && width > 0 ? width : null;
          },
          renderHTML: (attributes) => {
            const width = attributes.width as number | null;
            if (!width) return {};
            return { width: String(width), style: `width: ${width}px; height: auto;` };
          }
        },
        dataCid: {
          default: null,
          parseHTML: (element) => (element as HTMLElement).getAttribute("data-cid"),
          renderHTML: (attributes) => {
            const cid = attributes.dataCid as string | null;
            return cid ? { "data-cid": cid } : {};
          }
        }
      };
    },

    addNodeView() {
      return ({ node, editor, getPos }) => {
        let current = node;
        const frame = document.createElement("span");
        frame.className = "composeImageFrame";
        frame.setAttribute("data-compose-image", "");

        const img = document.createElement("img");
        img.draggable = false;

        const handle = document.createElement("button");
        handle.type = "button";
        handle.className = "composeImageResize";
        handle.title = resizeLabel;
        handle.setAttribute("aria-label", resizeLabel);
        handle.tabIndex = -1;

        const paint = (next: ProseNode) => {
          img.src = String(next.attrs.src ?? "");
          img.alt = String(next.attrs.alt ?? "");
          const width = next.attrs.width as number | null;
          img.style.width = width ? `${width}px` : "";
          img.style.height = "auto";
          const cid = next.attrs.dataCid as string | null;
          if (cid) img.setAttribute("data-cid", cid);
          else img.removeAttribute("data-cid");
        };
        paint(current);

        const selectImage = () => {
          const pos = getPos();
          if (typeof pos !== "number") return;
          editor.commands.setNodeSelection(pos);
        };

        frame.addEventListener("pointerdown", (event) => {
          if (event.target === handle) return;
          selectImage();
        });

        handle.addEventListener("pointerdown", (event) => {
          event.preventDefault();
          event.stopPropagation();
          selectImage();
          const startX = event.clientX;
          const startWidth = img.getBoundingClientRect().width || Number(current.attrs.width) || 160;
          const onMove = (ev: PointerEvent) => {
            img.style.width = `${clampImageWidth(startWidth, ev.clientX - startX)}px`;
          };
          const cleanup = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", cleanup);
          };
          const onUp = (ev: PointerEvent) => {
            try {
              const next = clampImageWidth(startWidth, ev.clientX - startX);
              const pos = getPos();
              if (typeof pos === "number") {
                editor.chain().focus().setNodeSelection(pos).updateAttributes("image", { width: next }).run();
              }
            } finally {
              cleanup();
            }
          };
          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
          window.addEventListener("pointercancel", cleanup);
        });

        frame.append(img, handle);

        return {
          dom: frame,
          update(updated: ProseNode) {
            if (updated.type !== current.type) return false;
            current = updated;
            paint(updated);
            return true;
          },
          selectNode() {
            frame.classList.add("isSelected");
          },
          deselectNode() {
            frame.classList.remove("isSelected");
          },
          ignoreMutation() {
            return true;
          }
        };
      };
    }
  });
}
