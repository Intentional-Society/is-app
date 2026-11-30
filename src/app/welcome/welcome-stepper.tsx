"use client";

import { usePathname } from "next/navigation";

const STEPS = [
  { path: "/welcome/agreements", label: "Welcome" },
  { path: "/welcome/profile", label: "Profile" },
  { path: "/welcome/programs", label: "Programs" },
  { path: "/myweb", label: "My Web" },
];

// Reads the pathname, since a shared layout renders it.
export function WelcomeStepper() {
  const pathname = usePathname();
  const current = STEPS.findIndex((step) => pathname.startsWith(step.path));
  if (current < 0) return null;

  return (
    <ol className="flex items-center gap-3 text-sm" aria-label="Onboarding progress">
      {STEPS.map((step, i) => (
        <li
          key={step.path}
          aria-current={i === current ? "step" : undefined}
          className={i === current ? "font-semibold text-foreground" : "text-muted-foreground"}
        >
          {i + 1}. {step.label}
        </li>
      ))}
    </ol>
  );
}
