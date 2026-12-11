import { Node, mergeAttributes } from "@tiptap/core";

export const SignatureBlock = Node.create({
  name: "signatureBlock",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      signatureId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-signature"),
        renderHTML: (attributes) => {
          if (!attributes.signatureId) return {};
          return { "data-signature": attributes.signatureId };
        }
      }
    };
  },

  parseHTML() {
    return [{ tag: "div[data-signature]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes), 0];
  }
});
