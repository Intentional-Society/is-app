import Link from "next/link";

// The logged-out title and tagline. Logged-out pages have no header, so
// `asLink` makes the title a link home.
export function AppWordmark({ asLink = false }: { asLink?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1">
      {asLink ? (
        <Link href="/" className="rounded transition-opacity hover:opacity-80">
          <h1 className="text-4xl font-bold">The IS Web App</h1>
        </Link>
      ) : (
        <h1 className="text-4xl font-bold">The IS Web App</h1>
      )}
      <p className="text-center font-serif italic text-2xl text-muted-foreground">
        for the living web of <span className="whitespace-nowrap">Intentional Society</span>
      </p>
    </div>
  );
}
