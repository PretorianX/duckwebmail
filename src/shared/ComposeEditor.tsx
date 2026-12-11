import { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { EditorContent, useEditor } from "@tiptap/react";
import { Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import Underline from "@tiptap/extension-underline";
import { TextStyle } from "@tiptap/extension-text-style";
import FontFamily from "@tiptap/extension-font-family";
import Placeholder from "@tiptap/extension-placeholder";
import {
  Bold,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  MoreHorizontal,
  Quote,
  Redo2,
  Strikethrough,
  Underline as UnderlineIcon,
  Undo2,
  XCircle
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { AnchoredMenu } from "./AnchoredMenu";
import { LinkBubble } from "./LinkBubble";
import { createComposeImage } from "./resizableImage";
import { SignatureBlock } from "./signatureNode";
import { readSignatureSettings, signatureIdFromHtml, swapSignatureBlock } from "./signatures";
import styles from "./composeEditor.module.css";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    fontSize: {
      setFontSize: (fontSize: string) => ReturnType;
      unsetFontSize: () => ReturnType;
    };
  }
}

const FontSize = Extension.create({
  name: "fontSize",

  addOptions() {
    return {
      types: ["textStyle"]
    };
  },

  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (element) => {
              const size = (element as HTMLElement).style.fontSize;
              return size || null;
            },
            renderHTML: (attributes) => {
              if (!attributes.fontSize) return {};
              return { style: `font-size: ${attributes.fontSize}` };
            }
          }
        }
      }
    ];
  },

  addCommands() {
    return {
      setFontSize:
        (fontSize) =>
        ({ chain }) =>
          chain().setMark("textStyle", { fontSize }).run(),
      unsetFontSize:
        () =>
        ({ chain }) =>
          chain().setMark("textStyle", { fontSize: null }).removeEmptyTextStyle().run()
    };
  }
});

type Props = {
  valueHtml: string;
  onChangeHtml: (next: string) => void;
  onInlineImage?: (img: { cid: string; file: File }) => void;
  placeholder?: string;
};

// Only faces the page loads (index.html), plus Georgia and a generic monospace.
// Times New Roman and Roboto are not loaded, so the menu must not offer them.
const FONT_FAMILIES: Array<{ label: string; value: string }> = [
  { label: "Noto Sans", value: "Noto Sans" },
  { label: "Inter", value: "Inter" },
  { label: "Nunito", value: "Nunito" },
  { label: "Georgia", value: "Georgia" },
  { label: "Monospace", value: "ui-monospace" }
];

const FONT_SIZES: Array<{ label: string; value: string }> = [
  { label: "12", value: "12px" },
  { label: "14", value: "14px" },
  { label: "16", value: "16px" },
  { label: "18", value: "18px" },
  { label: "24", value: "24px" },
  { label: "32", value: "32px" }
];

type LinkUi = { href: string; top: number; left: number; editOnOpen: boolean };

function htmlOrEmpty(editorHtml: string, editorText: string) {
  return editorText.trim() === "" ? "" : editorHtml;
}

function linkBox(editor: Editor, href: string, editOnOpen: boolean): LinkUi {
  try {
    const { node } = editor.view.domAtPos(editor.state.selection.from);
    const el = node instanceof Element ? node : node.parentElement;
    const anchor = el?.closest("a");
    let top: number, left: number;
    if (anchor && editor.view.dom.contains(anchor)) {
      const rect = anchor.getBoundingClientRect();
      top = rect.bottom + 4;
      left = rect.left;
    } else {
      const coords = editor.view.coordsAtPos(editor.state.selection.from);
      top = coords.bottom + 4;
      left = coords.left;
    }
    const maxWidth = 360;
    if (left + maxWidth > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - maxWidth - 8);
    }
    return { href, top, left, editOnOpen };
  } catch {
    return { href, top: 72, left: 16, editOnOpen };
  }
}

export default function ComposeEditor({ valueHtml, onChangeHtml, onInlineImage, placeholder = "Write your message…" }: Props) {
  const { t } = useTranslation();
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const createdObjectUrlsRef = useRef<string[]>([]);
  const linkBubbleRef = useRef<HTMLDivElement | null>(null);
  const [linkUi, setLinkUi] = useState<LinkUi | null>(null);

  const resizeLabel = t("compose.editor.resizeImage");
  const InlineImage = useMemo(() => createComposeImage(resizeLabel), [resizeLabel]);
  const placeholderText = placeholder ?? t("compose.editor.writeYourMessage");

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: false,
        link: false,
        underline: false
      }),
      Underline,
      TextStyle,
      FontFamily.configure({ types: ["textStyle"] }),
      FontSize,
      SignatureBlock,
      Link.configure({
        openOnClick: false,
        autolink: true,
        linkOnPaste: true
      }),
      InlineImage.configure({
        inline: true,
        allowBase64: false
      }),
      Placeholder.configure({
        placeholder: placeholderText
      })
    ],
    [InlineImage, placeholderText]
  );

  const editor = useEditor({
    extensions,
    content: valueHtml || "",
    onUpdate: ({ editor: next }) => {
      onChangeHtml(htmlOrEmpty(next.getHTML(), next.getText()));
    }
  });

  useEffect(() => {
    if (!editor) return;
    if (!editor.schema) return;
    try {
      const current = htmlOrEmpty(editor.getHTML(), editor.getText());
      if (current === valueHtml) return;
      editor.commands.setContent(valueHtml || "", { emitUpdate: false });
    } catch {
      // Ignore transient editor readiness races during mount/unmount.
    }
  }, [editor, valueHtml]);

  useEffect(() => {
    if (!editor) return;

    const insertFileAsImage = (file: File) => {
      if (!file.type.startsWith("image/")) return;
      const cid = `duck-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const src = URL.createObjectURL(file);
      createdObjectUrlsRef.current.push(src);
      editor.chain().focus().setImage({ src, alt: file.name, title: file.name, dataCid: cid }).run();
      onInlineImage?.({ cid, file });
    };

    const onPaste = (event: ClipboardEvent) => {
      const items = Array.from(event.clipboardData?.items ?? []);
      const imageItem = items.find((item) => item.kind === "file" && item.type.startsWith("image/"));
      const file = imageItem?.getAsFile();
      if (!file) return;
      event.preventDefault();
      insertFileAsImage(file);
    };

    const onDrop = (event: DragEvent) => {
      const file = event.dataTransfer?.files?.[0];
      if (!file || !file.type.startsWith("image/")) return;
      event.preventDefault();
      insertFileAsImage(file);
    };

    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest("a");
      if (!anchor || !editor.view.dom.contains(anchor)) return;
      event.preventDefault();
      event.stopPropagation();
      editor.chain().focus().extendMarkRange("link").run();
    };

    let dom: HTMLElement | null = null;
    try {
      dom = editor.view.dom;
    } catch {
      return;
    }
    if (!dom) return;

    dom.addEventListener("paste", onPaste);
    dom.addEventListener("drop", onDrop);
    dom.addEventListener("click", onClick);
    return () => {
      dom?.removeEventListener("paste", onPaste);
      dom?.removeEventListener("drop", onDrop);
      dom?.removeEventListener("click", onClick);
    };
  }, [editor, onInlineImage]);

  useEffect(() => {
    return () => {
      for (const url of createdObjectUrlsRef.current) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      createdObjectUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!editor) return;
    const sync = () => {
      if (linkBubbleRef.current?.contains(document.activeElement)) return;
      if (!editor.isActive("link")) {
        setLinkUi(null);
        return;
      }
      const href = String(editor.getAttributes("link").href ?? "");
      setLinkUi(linkBox(editor, href, false));
    };
    const updatePosition = () => {
      if (!editor.isActive("link")) return;
      const href = String(editor.getAttributes("link").href ?? "");
      setLinkUi(linkBox(editor, href, false));
    };
    editor.on("selectionUpdate", sync);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      editor.off("selectionUpdate", sync);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [editor]);

  const signatureSettings = readSignatureSettings();
  const selectedSignatureId = signatureIdFromHtml(valueHtml) ?? "";
  const fontFamilyValue = editor?.getAttributes("textStyle").fontFamily ?? "";
  const fontSizeValue = editor?.getAttributes("textStyle").fontSize ?? "";
  const canUndo = editor?.can().undo() ?? false;
  const canRedo = editor?.can().redo() ?? false;

  const fontOptions = [
    { id: "", label: t("common.default") },
    ...FONT_FAMILIES.map((font) => ({ id: font.value, label: font.label, style: { fontFamily: font.value } }))
  ];
  const sizeOptions = [
    { id: "", label: t("common.default") },
    ...FONT_SIZES.map((size) => ({ id: size.value, label: size.label }))
  ];
  const moreOptions = [
    { id: "strike", label: t("compose.editor.strikethrough"), icon: <Strikethrough className={styles.icon} aria-hidden="true" /> },
    { id: "bullet", label: t("compose.editor.bulletList"), icon: <List className={styles.icon} aria-hidden="true" /> },
    { id: "ordered", label: t("compose.editor.numberedList"), icon: <ListOrdered className={styles.icon} aria-hidden="true" /> },
    { id: "quote", label: t("compose.editor.quote"), icon: <Quote className={styles.icon} aria-hidden="true" /> },
    { id: "link", label: t("compose.editor.insertLink"), icon: <Link2 className={styles.icon} aria-hidden="true" /> },
    { id: "image", label: t("compose.editor.insertImage"), icon: <ImagePlus className={styles.icon} aria-hidden="true" /> },
    { id: "clear", label: t("compose.editor.clearFormatting"), icon: <XCircle className={styles.icon} aria-hidden="true" /> }
  ];

  const fontLabel = FONT_FAMILIES.find((font) => font.value === fontFamilyValue)?.label ?? t("compose.editor.font");
  const sizeLabel = FONT_SIZES.find((size) => size.value === fontSizeValue)?.label ?? t("compose.editor.size");
  const signatureLabel =
    signatureSettings.items.find((item) => item.id === selectedSignatureId)?.name ?? t("compose.editor.signature");
  const signatureOptions = signatureSettings.items.map((item) => ({ id: item.id, label: item.name }));

  const selectSignature = (id: string) => {
    const item = signatureSettings.items.find((row) => row.id === id);
    if (!item) return;
    const source = editor ? editor.getHTML() : valueHtml;
    onChangeHtml(swapSignatureBlock(source, item));
  };

  const runMore = (id: string) => {
    if (!editor) return;
    const chain = editor.chain().focus();
    if (id === "strike") chain.toggleStrike().run();
    else if (id === "bullet") chain.toggleBulletList().run();
    else if (id === "ordered") chain.toggleOrderedList().run();
    else if (id === "quote") chain.toggleBlockquote().run();
    else if (id === "clear") chain.clearNodes().unsetAllMarks().run();
    else if (id === "image") window.requestAnimationFrame(() => imageInputRef.current?.click());
    else if (id === "link") setLinkUi(linkBox(editor, String(editor.getAttributes("link").href ?? "https://"), true));
  };

  return (
    <div className={styles.editorShell} aria-label={t("compose.editor.richTextEditor")}>
      <div className={styles.toolbar} role="toolbar" aria-label={t("compose.editor.formatting")}>
        <div className={styles.toolbarGroup} aria-label={t("compose.editor.fonts")}>
          <AnchoredMenu
            label={fontLabel}
            menuLabel={t("compose.editor.chooseFont")}
            title={t("compose.editor.fontFamily")}
            options={fontOptions}
            selectedId={fontFamilyValue}
            onSelect={(id) => {
              if (!editor) return;
              if (id === "") editor.chain().focus().unsetFontFamily().run();
              else editor.chain().focus().setFontFamily(id).run();
            }}
          />
          <AnchoredMenu
            label={sizeLabel}
            menuLabel={t("compose.editor.chooseSize")}
            title={t("compose.editor.fontSize")}
            options={sizeOptions}
            selectedId={fontSizeValue}
            onSelect={(id) => {
              if (!editor) return;
              if (id === "") editor.chain().focus().unsetFontSize().run();
              else editor.chain().focus().setFontSize(id).run();
            }}
          />
          <AnchoredMenu
            label={signatureLabel}
            menuLabel={t("compose.editor.chooseSignature")}
            title={t("compose.editor.chooseSignature")}
            options={signatureOptions}
            selectedId={selectedSignatureId}
            onSelect={selectSignature}
          />
          <button
            type="button"
            className={`${styles.toolButton} ${editor?.isActive("bold") ? styles.toolButtonActive : ""}`}
            title={t("compose.editor.bold")}
            aria-label={t("compose.editor.bold")}
            aria-pressed={editor?.isActive("bold") ?? false}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().toggleBold().run()}
          >
            <Bold className={styles.icon} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`${styles.toolButton} ${editor?.isActive("italic") ? styles.toolButtonActive : ""}`}
            title={t("compose.editor.italic")}
            aria-label={t("compose.editor.italic")}
            aria-pressed={editor?.isActive("italic") ?? false}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().toggleItalic().run()}
          >
            <Italic className={styles.icon} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`${styles.toolButton} ${editor?.isActive("underline") ? styles.toolButtonActive : ""}`}
            title={t("compose.editor.underline")}
            aria-label={t("compose.editor.underline")}
            aria-pressed={editor?.isActive("underline") ?? false}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().toggleUnderline().run()}
          >
            <UnderlineIcon className={styles.icon} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.toolbarSpacer} aria-hidden="true" />

        <div className={styles.toolbarGroup} aria-label={t("compose.editor.history")}>
          <button
            type="button"
            className={styles.toolButton}
            title={t("compose.editor.undo")}
            aria-label={t("compose.editor.undo")}
            disabled={!canUndo}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().undo().run()}
          >
            <Undo2 className={styles.icon} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.toolButton}
            title={t("compose.editor.redo")}
            aria-label={t("compose.editor.redo")}
            disabled={!canRedo}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus().redo().run()}
          >
            <Redo2 className={styles.icon} aria-hidden="true" />
          </button>
          <AnchoredMenu
            label={t("compose.editor.more")}
            menuLabel={t("compose.editor.more")}
            title={t("compose.editor.moreFormattingOptions")}
            options={moreOptions}
            onSelect={runMore}
            iconOnly={<MoreHorizontal className={styles.icon} aria-hidden="true" />}
          />
        </div>
      </div>

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (!file || !editor) return;
          const cid = `duck-${Date.now()}-${Math.random().toString(16).slice(2)}`;
          const src = URL.createObjectURL(file);
          createdObjectUrlsRef.current.push(src);
          editor.chain().focus().setImage({ src, alt: file.name, title: file.name, dataCid: cid }).run();
          onInlineImage?.({ cid, file });
          event.currentTarget.value = "";
        }}
      />

      <div
        className={styles.editor}
        aria-label="Message body"
        onPointerDown={(event) => {
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          editor?.chain().focus("end").run();
        }}
      >
        <EditorContent editor={editor} />
      </div>

      {linkUi ? (
        <div ref={linkBubbleRef}>
          <LinkBubble
            href={linkUi.href}
            top={linkUi.top}
            left={linkUi.left}
            editOnOpen={linkUi.editOnOpen}
            onOpen={() => {
              if (!linkUi.href) return;
              let url = linkUi.href.trim();
              if (!url) return;
              if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) {
                url = `https://${url}`;
              }
              const lower = url.toLowerCase();
              if (!lower.startsWith("http://") && !lower.startsWith("https://") && !lower.startsWith("mailto:")) {
                return;
              }
              window.open(url, "_blank", "noopener,noreferrer");
            }}
            onApply={(href) => {
              if (!editor) return;
              if (href === "") editor.chain().focus().unsetLink().run();
              else editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
              setLinkUi(null);
            }}
            onRemove={() => {
              editor?.chain().focus().unsetLink().run();
              setLinkUi(null);
            }}
            onClose={() => setLinkUi(null)}
          />
        </div>
      ) : null}
    </div>
  );
}
