"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/client";

const RESEND_COOLDOWN_SECONDS = 60;

function buildEmailRedirectTo(origin: string, nextPath: string): string {
  const url = new URL("/auth/callback", origin);
  url.searchParams.set("type", "email");
  if (nextPath !== "/") {
    url.searchParams.set("next", nextPath);
  }
  return url.toString();
}

type Mode = "email" | "password";

type FormState =
  | { status: "idle" }
  | { status: "submitting" }
  | { status: "sent"; email: string }
  | { status: "error"; message: string };

function SentView({ email, origin, nextPath }: { email: string; origin: string; nextPath: string }) {
  const [secondsLeft, setSecondsLeft] = useState(RESEND_COOLDOWN_SECONDS);
  const [sending, setSending] = useState(false);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [secondsLeft]);

  const handleResend = async () => {
    setSending(true);
    const supabase = createClient();
    await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: buildEmailRedirectTo(origin, nextPath),
        shouldCreateUser: false,
      },
    });
    setSending(false);
    setResent(true);
    setSecondsLeft(RESEND_COOLDOWN_SECONDS);
  };

  const canResend = secondsLeft <= 0 && !sending && !resent;

  return (
    <div className="flex max-w-sm flex-col items-center gap-4 text-center">
      <p className="text-base text-foreground">
        Check <span className="font-semibold">{email}</span> for a sign-in link.
      </p>
      {resent ? (
        <p className="text-base text-success">Link resent.</p>
      ) : (
        <button
          type="button"
          onClick={handleResend}
          disabled={!canResend}
          className="text-base text-muted-foreground underline cursor-pointer disabled:cursor-default disabled:no-underline disabled:opacity-50"
        >
          {sending ? "Resending…" : secondsLeft > 0 ? `Resend available in ${secondsLeft}s` : "Resend email"}
        </button>
      )}
    </div>
  );
}

export function SigninForm({ next = "/" }: { next?: string }) {
  const nextPath = safeRedirectPath(next);
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<Mode>("email");
  const [state, setState] = useState<FormState>({ status: "idle" });
  const passwordRef = useRef<HTMLInputElement>(null);

  const switchToPassword = () => {
    setMode("password");
    setTimeout(() => passwordRef.current?.focus(), 0);
  };

  const switchToEmail = () => {
    setMode("email");
    setPassword("");
    setState({ status: "idle" });
  };

  const handleSubmit = async (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setState({ status: "submitting" });

    const supabase = createClient();

    if (mode === "password") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        // No fallback to the email sign-in link — a failed password means the
        // member mistyped it; falling through silently would be confusing.
        setState({ status: "error", message: error.message });
        return;
      }
      router.push(nextPath as Route);
      router.refresh();
      return;
    }

    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        // Templates link to `.RedirectTo` (docs/design-emails.md), so a
        // preview deploy's email returns to the preview, not prod.
        emailRedirectTo: buildEmailRedirectTo(window.location.origin, nextPath),
        // No sign-up here: bots and typos don't pile up auth users, and a
        // pre-created row can't swallow the displayName /signup sets. The 422
        // for an unknown email is shown as is; hiding it wouldn't stop
        // enumeration, which the Network tab reveals anyway.
        shouldCreateUser: false,
      },
    });

    if (error) {
      // GoTrue's "Signups not allowed for otp" is literal-true but
      // reads as gibberish. Rewrite it to something a human can act on.
      const message =
        error.code === "otp_disabled"
          ? "No account found for that email. If you have an invite code, head to /signup."
          : error.message;
      setState({ status: "error", message });
      return;
    }

    setState({ status: "sent", email });
  };

  // Dev only (gated on NODE_ENV below): sign in as seed-dev.ts's demo account.
  const signInAsDemo = async () => {
    setState({ status: "submitting" });
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: "aria.chen@example.com",
      password: "password",
    });
    if (error) {
      setState({ status: "error", message: error.message });
      return;
    }
    router.push(nextPath as Route);
    router.refresh();
  };

  if (state.status === "sent") {
    return <SentView email={state.email} origin={window.location.origin} nextPath={nextPath} />;
  }

  return (
    <form onSubmit={handleSubmit} className="flex w-full max-w-sm flex-col gap-3">
      <Label htmlFor="email">Email</Label>
      <Input
        id="email"
        type="email"
        required
        autoComplete="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        disabled={state.status === "submitting"}
      />

      {mode === "password" && (
        <>
          <Label htmlFor="password">Password</Label>
          <Input
            ref={passwordRef}
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={state.status === "submitting"}
          />
          <p className="text-sm text-muted-foreground">
            <Link href="/forgot-password" className="underline hover:text-foreground">
              Forgot your password?
            </Link>
          </p>
        </>
      )}

      <Button type="submit" variant="secondary" disabled={state.status === "submitting"}>
        {state.status === "submitting"
          ? mode === "password"
            ? "Signing in…"
            : "Sending…"
          : mode === "password"
            ? "Sign in"
            : "Send sign-in link"}
      </Button>

      {mode === "email" ? (
        <Button type="button" variant="ghost" onClick={switchToPassword}>
          Sign in with password instead
        </Button>
      ) : (
        <Button type="button" variant="ghost" onClick={switchToEmail}>
          Use email link instead
        </Button>
      )}

      <ErrorText className="text-base">{state.status === "error" && state.message}</ErrorText>

      {process.env.NODE_ENV === "development" && (
        <div className="mt-2 flex flex-col gap-2 rounded border border-amber-500/40 bg-amber-500/10 p-3">
          <p className="text-sm text-amber-700 dark:text-amber-400">
            <strong>Local dev</strong> — one-click sign-in as seeded member <code>aria.chen@example.com</code> (password{" "}
            <code>password</code>).
          </p>
          <Button type="button" variant="secondary" onClick={signInAsDemo} disabled={state.status === "submitting"}>
            Sign in as Aria Chen
          </Button>
        </div>
      )}
    </form>
  );
}
