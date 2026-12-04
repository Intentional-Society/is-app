import Image from "next/image";

// Up to two initials; "?" for a blank name.
export const initials = (name: string | null): string =>
  (name ?? "?")
    .split(" ")
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase() || "?";

// One `className` styles the image and the initials alike. `sizes` defaults to
// the small avatars; `priority` skips lazy-loading above the fold. `alt=""`
// because every call site shows the name beside it.
export function Avatar({
  name,
  url,
  alt = "",
  sizes = "96px",
  priority = false,
  className,
}: {
  name: string | null;
  url: string | null | undefined;
  alt?: string;
  sizes?: string;
  priority?: boolean;
  className?: string;
}) {
  return (
    <div className={`relative ${className ?? ""}`}>
      {url ? (
        <Image src={url} alt={alt} fill sizes={sizes} priority={priority} className="object-cover" />
      ) : (
        <span>{initials(name)}</span>
      )}
    </div>
  );
}
