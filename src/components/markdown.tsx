import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

import { PROSE_CLASSNAME } from "@/lib/markdown";
import { cn } from "@/lib/utils";

// remark-gfm adds GFM extras (strikethrough, autolinks, tables); remark-breaks
// turns a bare single "\n" into a hard line break, which is how MDXEditor
// serializes a Shift+Enter and how legacy plain-text descriptions carry their
// line breaks. See docs/design-richtext.md (Line breaks).
const REMARK_PLUGINS = [remarkGfm, remarkBreaks];

type MarkdownProps = {
  children: string;
  className?: string;
};

// Full formatted prose. Without rehype-raw, embedded HTML prints as text, so no
// sanitizer is needed (docs/design-richtext.md, "Security model").
export function Markdown({ children, className }: MarkdownProps) {
  return (
    <div className={cn(PROSE_CLASSNAME, className)}>
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS}>{children}</ReactMarkdown>
    </div>
  );
}

// The inline variant unwraps headings, lists and quotes to text, so a
// description can't break a card layout. A layout allowlist, not a security
// control.
const INLINE_ALLOWED = ["p", "a", "em", "strong", "del", "br"];

// A block span, so a paragraph break starts a new line without the global <p>
// sizing and margins.
const INLINE_COMPONENTS = {
  p: ({ children }: { children?: ReactNode }) => <span className="block">{children}</span>,
};

// For cards and other truncated surfaces; the caller sets font, colour and
// line-clamp.
export function MarkdownInline({ children, className }: MarkdownProps) {
  return (
    <div className={cn("[&_a]:underline", className)}>
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        allowedElements={INLINE_ALLOWED}
        unwrapDisallowed
        components={INLINE_COMPONENTS}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
