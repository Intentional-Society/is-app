"use client";

import dynamic from "next/dynamic";

import type { MarkdownEditorProps } from "./markdown-editor-impl";

export type { MarkdownEditorProps, MarkdownEditorVariant } from "./markdown-editor-impl";

// Lazy, so MDXEditor's large chunk loads only with a form; ssr:false because
// Lexical reads `window` at module load (docs/design-richtext.md).
const MarkdownEditorImpl = dynamic(() => import("./markdown-editor-impl").then((m) => m.MarkdownEditorImpl), {
  ssr: false,
  loading: () => <div className="min-h-32 animate-pulse rounded-lg border border-input bg-input/30" aria-hidden />,
});

export function MarkdownEditor(props: MarkdownEditorProps) {
  return <MarkdownEditorImpl {...props} />;
}
