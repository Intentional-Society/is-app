import Link from "next/link";

import { CenteredPage } from "@/components/page";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <CenteredPage className="text-center">
      <h1 className="text-6xl font-bold">
        404
        <span className="sr-only"> Page not found</span>
      </h1>
      <p className="font-serif italic text-lg text-muted-foreground">
        This page doesn&apos;t exist — or maybe it wandered off.
      </p>
      <Link href="/" className={buttonVariants()}>
        Go home
      </Link>
    </CenteredPage>
  );
}
