import type { ComponentProps } from "react";

import type { MarkdownEditor as RealEditor } from "@/components/markdown-editor";

// Stands in for components/markdown-editor, which jsdom can't type into:
//   vi.mock("@/components/markdown-editor", () => import("./fakes/markdown-editor"));
export const MarkdownEditor = ({ ariaLabel, value, onChange, disabled }: ComponentProps<typeof RealEditor>) => (
  <textarea aria-label={ariaLabel} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
);
