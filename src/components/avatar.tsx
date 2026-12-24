import { cva, type VariantProps } from "class-variance-authority";
import Image from "next/image";

import { cn } from "@/lib/utils";

// Up to two initials; "?" for a blank name.
export const initials = (name: string | null): string =>
  (name ?? "?")
    .split(" ")
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase() || "?";

const avatarVariants = cva(
  "relative flex items-center justify-center overflow-hidden bg-muted font-semibold text-muted-foreground",
  {
    variants: {
      // A circle by its diameter on Tailwind's spacing scale, with initials to
      // fit. `fill` is a square as wide as its container, for the photo cards.
      size: {
        "5": "size-5 shrink-0 rounded-full text-[9px]",
        "6": "size-6 shrink-0 rounded-full text-[10px]",
        "8": "size-8 shrink-0 rounded-full text-sm",
        "10": "size-10 shrink-0 rounded-full text-sm",
        "12": "size-12 shrink-0 rounded-full text-base",
        "32": "size-32 shrink-0 rounded-full text-3xl",
        fill: "aspect-square w-full text-2xl",
      },
    },
    defaultVariants: { size: "6" },
  },
);

// A member's photo, or their initials. `sizes` tells the browser how large the
// photo is drawn and defaults to the small avatars; `priority` skips lazy-loading
// above the fold. The alt text is empty because the name is always beside it.
export function Avatar({
  name,
  url,
  size,
  sizes = "96px",
  priority = false,
  className,
}: {
  name: string | null;
  url: string | null | undefined;
  sizes?: string;
  priority?: boolean;
  className?: string;
} & VariantProps<typeof avatarVariants>) {
  return (
    <div className={cn(avatarVariants({ size }), className)}>
      {url ? (
        <Image src={url} alt="" fill sizes={sizes} priority={priority} className="object-cover" />
      ) : (
        <span>{initials(name)}</span>
      )}
    </div>
  );
}
