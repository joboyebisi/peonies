"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { LogIn, LogOut, Mail, User as UserIcon, X } from "lucide-react";
import { getFirebaseServices } from "@/lib/firebase";

export function AuthControl() {
  const [user, setUser] = useState<User | null>(null);
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMounted(true);
    const services = getFirebaseServices();
    if (!services) return;
    return onAuthStateChanged(services.auth, (nextUser) => {
      setUser(nextUser && !nextUser.isAnonymous ? nextUser : null);
    });
  }, []);

  const handleGoogle = async () => {
    const services = getFirebaseServices();
    if (!services) {
      setError("Firebase config not loaded.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await signInWithPopup(services.auth, provider);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  const handleEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const services = getFirebaseServices();
    if (!services) {
      setError("Firebase config not loaded.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (mode === "signin") {
        await signInWithEmailAndPassword(services.auth, email.trim(), password);
      } else {
        await createUserWithEmailAndPassword(services.auth, email.trim(), password);
      }
      setOpen(false);
      setEmail("");
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    const services = getFirebaseServices();
    if (!services) return;
    await signOut(services.auth);
  };

  const modal =
    open && mounted
      ? createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <div className="w-full max-w-sm space-y-5 rounded-2xl border border-[var(--peony-border)] bg-white p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-[var(--peony-ink)]">
                  {mode === "signin" ? "Sign in" : "Create account"}
                </h2>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close"
                  className="rounded-lg p-1.5 text-[var(--peony-muted)] hover:bg-[var(--peony-tint)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogle}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-[var(--peony-ink)] shadow-xs transition-[background-color,border-color] duration-150 hover:border-[var(--peony-accent)] hover:bg-[var(--peony-canvas)] disabled:opacity-50"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>

              <div className="flex items-center gap-3 text-xs text-[var(--peony-muted)]">
                <div className="h-px flex-1 bg-[var(--peony-border)]" />
                <span>or email</span>
                <div className="h-px flex-1 bg-[var(--peony-border)]" />
              </div>

              <form onSubmit={handleEmail} className="space-y-3">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  className="w-full rounded-xl border border-[var(--peony-border)] px-3.5 py-2.5 text-sm focus:border-[var(--peony-accent)] focus:outline-none"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full rounded-xl border border-[var(--peony-border)] px-3.5 py-2.5 text-sm focus:border-[var(--peony-accent)] focus:outline-none"
                />

                {error && <p className="text-xs text-red-600">{error}</p>}

                <button
                  type="submit"
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--peony-accent)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#095754] disabled:opacity-50"
                >
                  <Mail className="h-4 w-4" />
                  <span>{mode === "signin" ? "Sign in" : "Create account"}</span>
                </button>
              </form>

              <button
                type="button"
                onClick={() => {
                  setMode(mode === "signin" ? "signup" : "signin");
                  setError(null);
                }}
                className="w-full text-center text-xs font-medium text-[var(--peony-accent)] hover:underline"
              >
                {mode === "signin"
                  ? "Need an account? Sign up"
                  : "Already have an account? Sign in"}
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  if (user) {
    return (
      <div className="flex items-center gap-2">
        <span className="hidden items-center gap-1.5 text-sm font-medium text-[var(--peony-ink)] md:inline-flex">
          <UserIcon className="h-4 w-4 text-[var(--peony-accent)]" />
          <span className="max-w-[140px] truncate">{user.displayName || user.email}</span>
        </span>
        <button
          type="button"
          onClick={handleSignOut}
          title="Sign out"
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--peony-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--peony-muted)] hover:text-[var(--peony-ink)]"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Sign out</span>
        </button>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--peony-border)] bg-white px-3 py-1.5 text-sm font-medium text-[var(--peony-ink)] hover:border-[var(--peony-accent)]"
      >
        <LogIn className="h-4 w-4 text-[var(--peony-accent)]" />
        <span>Sign in</span>
      </button>
      {modal}
    </>
  );
}
