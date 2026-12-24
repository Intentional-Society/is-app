import type { ComponentProps, ReactNode } from "react";

import { PageHeader } from "@/components/page-header";
import { cn } from "@/lib/utils";

// The <main> of a page. `pt-3` levels the title with the site header's fixed
// icons, and web-graph's canvas sizing depends on the padding (use-canvas-box.ts).

// A signed-in page: the title band, then the content in a centred column. A
// page that renders its own PageHeader leaves `title` out.
export function Page({
  title,
  className,
  children,
  ...header
}: { children: ReactNode; className?: string } & Partial<Omit<ComponentProps<typeof PageHeader>, "className">>) {
  return (
    <main className={cn("flex min-h-screen flex-col items-center gap-6 px-8 pb-8 pt-3", className)}>
      {title !== undefined && <PageHeader title={title} {...header} />}
      {children}
    </main>
  );
}

// A page without the site header, centred in the window: signing in and the 404.
export function CenteredPage({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <main className={cn("flex min-h-screen flex-col items-center justify-center gap-6 p-8", className)}>
      {children}
    </main>
  );
}
