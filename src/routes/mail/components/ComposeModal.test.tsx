import type { Dispatch, SetStateAction } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { ComposeDraft } from "../types";
import { ComposeModal } from "./ComposeModal";

// jsdom has no PointerEvent, so fireEvent.pointer* would drop clientX.
function installPointerEvent() {
  if (typeof window.PointerEvent === "function") return;
  class PointerEvent extends MouseEvent {
    pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
    }
  }
  Object.defineProperty(window, "PointerEvent", { configurable: true, writable: true, value: PointerEvent });
}

const VIEWPORT = { width: 800, height: 600 };
const NATURAL = { left: 100, top: 80, width: 500, height: 400 };

const draft: ComposeDraft = {
  from: "ada@mail.test",
  to: "bea@mail.test",
  cc: "",
  bcc: "",
  subject: "Hello",
  body: "<p>Hi</p>"
};

function renderCompose(isDesktop: boolean) {
  const setComposeDraft: Dispatch<SetStateAction<ComposeDraft>> = () => {};
  const setAttachments: Dispatch<SetStateAction<File[]>> = () => {};
  const setInlineImagesByCid: Dispatch<SetStateAction<Record<string, File>>> = () => {};

  return render(
    <ComposeModal
      isDesktop={isDesktop}
      activeProfileName="Ada"
      fromDisplayName="Ada"
      composeDraft={draft}
      setComposeDraft={setComposeDraft}
      composeError={null}
      composeBusy={false}
      composeShowCc={false}
      setComposeShowCc={() => {}}
      composeShowBcc={false}
      setComposeShowBcc={() => {}}
      scheduleEnabled={false}
      setScheduleEnabled={() => {}}
      scheduledFor=""
      setScheduledFor={() => {}}
      sendMenuOpen={false}
      setSendMenuOpen={() => {}}
      attachments={[]}
      setAttachments={setAttachments}
      setInlineImagesByCid={setInlineImagesByCid}
      sendMenuRef={{ current: null }}
      attachmentsInputRef={{ current: null }}
      scheduledForInputRef={{ current: null }}
      isComposeDirty={false}
      onMinimize={() => {}}
      onDiscard={() => {}}
      onSaveDraft={async () => {}}
      onSend={async () => {}}
      onOpenSchedulePicker={() => {}}
      setComposeCancelConfirmOpen={() => {}}
      contacts={[]}
    />
  );
}

function dialogRect(transform: string): DOMRect {
  const match = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(transform);
  const x = match ? Number(match[1]) : 0;
  const y = match ? Number(match[2]) : 0;
  return new DOMRect(NATURAL.left + x, NATURAL.top + y, NATURAL.width, NATURAL.height);
}

function pointerDrag(target: Element, fromX: number, fromY: number, toX: number, toY: number) {
  fireEvent.pointerDown(target, { pointerId: 1, button: 0, clientX: fromX, clientY: fromY });
  fireEvent.pointerMove(target, { pointerId: 1, clientX: toX, clientY: toY });
}

describe("ComposeModal drag", () => {
  const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
  let originalWidth = 0;
  let originalHeight = 0;

  beforeEach(() => {
    installPointerEvent();
    originalWidth = window.innerWidth;
    originalHeight = window.innerHeight;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: VIEWPORT.width });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: VIEWPORT.height });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute("role") === "dialog") return dialogRect(this.style.transform);
      return originalGetBoundingClientRect.call(this);
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: originalHeight });
    vi.restoreAllMocks();
  });

  test("pointer events move the dialog when isDesktop is true", () => {
    renderCompose(true);
    const dialog = screen.getByRole("dialog", { name: "Compose email" });
    const title = screen.getByText("New email");

    pointerDrag(title, 10, 20, 40, 35);

    expect(dialog.style.transform).toBe("translate(30px, 15px)");
  });

  test("pointer events do not move the dialog when isDesktop is false", () => {
    renderCompose(false);
    const dialog = screen.getByRole("dialog", { name: "Compose email" });
    const title = screen.getByText("New email");

    pointerDrag(title, 10, 20, 40, 35);

    expect(dialog.style.transform).toBe("");
  });

  test("an input does not start a drag", () => {
    renderCompose(true);
    const dialog = screen.getByRole("dialog", { name: "Compose email" });

    pointerDrag(screen.getByRole("textbox", { name: "To" }), 10, 20, 80, 60);

    expect(dialog.style.transform).toBe("");
  });

  test("a button does not start a drag", () => {
    renderCompose(true);
    const dialog = screen.getByRole("dialog", { name: "Compose email" });

    pointerDrag(screen.getByRole("button", { name: "Cancel" }), 10, 20, 80, 60);

    expect(dialog.style.transform).toBe("");
  });

  test("the message body does not start a drag", () => {
    renderCompose(true);
    const dialog = screen.getByRole("dialog", { name: "Compose email" });

    pointerDrag(screen.getByText("Message"), 10, 20, 80, 60);

    expect(dialog.style.transform).toBe("");
  });

  test("the toolbar does not start a drag", () => {
    renderCompose(true);
    const dialog = screen.getByRole("dialog", { name: "Compose email" });

    pointerDrag(screen.getByRole("toolbar", { name: "Formatting" }), 10, 20, 80, 60);

    expect(dialog.style.transform).toBe("");
  });

  test("the dialog stays inside the viewport", () => {
    renderCompose(true);
    const dialog = screen.getByRole("dialog", { name: "Compose email" });
    const title = screen.getByText("New email");

    pointerDrag(title, 0, 0, 1000, 1000);
    expect(dialog.style.transform).toBe("translate(200px, 120px)");

    fireEvent.pointerUp(title, { pointerId: 1, clientX: 1000, clientY: 1000 });
    pointerDrag(title, 0, 0, -1000, -1000);
    expect(dialog.style.transform).toBe("translate(-100px, -80px)");
  });

  test("a pointer move after release does not drag", () => {
    renderCompose(true);
    const dialog = screen.getByRole("dialog", { name: "Compose email" });
    const title = screen.getByText("New email");

    pointerDrag(title, 10, 20, 40, 35);
    fireEvent.pointerUp(title, { pointerId: 1, clientX: 40, clientY: 35 });
    fireEvent.pointerMove(title, { pointerId: 1, clientX: 90, clientY: 80 });

    expect(dialog.style.transform).toBe("translate(30px, 15px)");
  });
});
