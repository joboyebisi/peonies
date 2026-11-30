"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { Lock, LogOut, Mail, ShieldAlert, Smartphone } from "lucide-react";
import {
  CLINICIAN_DOMAIN,
  getFirebaseServices,
  isClinicianEmail,
} from "@/lib/firebase";

export function AuthGate({
  requiredRole,
  children,
}: {
  requiredRole: "clinician" | "patient";
  children: (user: User) => React.ReactNode;
}) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!services) {
      setLoading(false);
      return;
    }
    return onAuthStateChanged(services.auth, (next) => {
      setUser(next && !next.isAnonymous ? next : null);
      setLoading(false);
    });
  }, []);

  const signInGoogle = async () => {
    const services = getFirebaseServices();
    if (!services) return;
    setBusy(true);
    setError(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({
        prompt: "select_account",
        ...(requiredRole === "clinician" ? { hd: "chatpye.com" } : {}),
      });
      await signInWithPopup(services.auth, provider);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  const submitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const services = getFirebaseServices();
    if (!services) return;
    const cleanEmail = email.trim().toLowerCase();
    if (requiredRole === "clinician" && !isClinicianEmail(cleanEmail)) {
      setError(`Clinician portal requires a ${CLINICIAN_DOMAIN} account.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (mode === "signin") {
        await signInWithEmailAndPassword(services.auth, cleanEmail, password);
      } else {
        await createUserWithEmailAndPassword(services.auth, cleanEmail, password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[55vh] items-center justify-center text-sm text-[var(--peony-muted)]">
        Verifying session...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto my-10 max-w-sm space-y-5 rounded-2xl border border-[var(--peony-border)] bg-white p-7 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[var(--peony-accent)]">
            <Lock className="h-4 w-4" />
            <h1 className="text-lg font-bold text-[var(--peony-ink)]">
              {requiredRole === "clinician" ? "Clinician sign in" : "Patient sign in"}
            </h1>
          </div>
          <p className="text-sm text-[var(--peony-muted)]">
            {requiredRole === "clinician"
              ? `Restricted to ${CLINICIAN_DOMAIN} accounts.`
              : "Sign in with Google or email to connect your care."}
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={signInGoogle}
          className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-[var(--peony-ink)] hover:border-[var(--peony-accent)] hover:bg-[var(--peony-canvas)] disabled:opacity-50"
        >
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/>
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
          </svg>
          <span>Continue with Google</span>
        </button>

        <div className="flex items-center gap-3 text-xs text-[var(--peony-muted)]">
          <div className="h-px flex-1 bg-[var(--peony-border)]" />
          <span>or email</span>
          <div className="h-px flex-1 bg-[var(--peony-border)]" />
        </div>

        <form onSubmit={submitEmail} className="space-y-3">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={requiredRole === "clinician" ? "name@chatpye.com" : "Email"}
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
          {mode === "signin" ? "Need an account? Sign up" : "Already have an account? Sign in"}
        </button>
      </div>
    );
  }

  // Strict RBAC enforcement: non-@chatpye.com accounts cannot access Clinician Workstation
  if (requiredRole === "clinician" && !isClinicianEmail(user.email)) {
    return (
      <div className="mx-auto my-12 max-w-md space-y-5 rounded-2xl border border-rose-200 bg-white p-7 text-center shadow-sm">
        <ShieldAlert className="mx-auto h-8 w-8 text-[var(--peony-rose)]" />
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-[var(--peony-ink)]">Clinician access required</h1>
          <p className="text-sm text-[var(--peony-muted)]">
            Signed in as <strong>{user.email}</strong>. Only <strong>{CLINICIAN_DOMAIN}</strong>{" "}
            accounts can open the Clinician Workstation.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <Link
            href="/companion"
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--peony-accent)] px-4 py-2.5 text-sm font-semibold text-white"
          >
            <Smartphone className="h-4 w-4" />
            <span>Open Patient Companion</span>
          </Link>
          <button
            type="button"
            onClick={() => {
              const s = getFirebaseServices();
              if (s) signOut(s.auth);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--peony-border)] px-4 py-2.5 text-sm font-semibold text-[var(--peony-ink)]"
          >
            <LogOut className="h-4 w-4" />
            <span>Switch account</span>
          </button>
        </div>
      </div>
    );
  }

  return <>{children(user)}</>;
}
