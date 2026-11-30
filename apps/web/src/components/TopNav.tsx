"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Flower2,
  Smartphone,
  Stethoscope,
  Wifi,
  WifiOff,
} from "lucide-react";
import { AuthControl } from "./AuthControl";

export function TopNav() {
  const pathname = usePathname();
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const links = [
    { href: "/clinician", label: "Clinician", icon: Stethoscope },
    { href: "/companion", label: "Patient", icon: Smartphone },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--peony-border)] bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--peony-accent)] text-rose-200">
            <Flower2 className="h-4.5 w-4.5" strokeWidth={2.2} />
          </span>
          <span className="text-lg font-bold tracking-tight text-[var(--peony-ink)]">
            Peonies
          </span>
        </Link>

        <nav className="flex items-center rounded-lg bg-[var(--peony-tint)] p-1" aria-label="Workspace">
          {links.map(({ href, label, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-[background-color,color] duration-150 ${
                  active
                    ? "bg-white text-[var(--peony-ink)] shadow-xs"
                    : "text-[var(--peony-muted)] hover:text-[var(--peony-ink)]"
                }`}
              >
                <Icon className="h-4 w-4" strokeWidth={1.9} />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-1 text-sm font-medium ${
              isOnline ? "text-[var(--peony-accent)]" : "text-amber-700"
            }`}
            title={isOnline ? "Online" : "Offline"}
          >
            {isOnline ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
          </span>
          <AuthControl />
        </div>
      </div>
    </header>
  );
}
