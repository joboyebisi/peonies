"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Cpu,
  Lock,
  ScanBarcode,
  Smartphone,
  Stethoscope,
  Volume2,
  Watch,
} from "lucide-react";
import { isFirebaseConfigured } from "@/lib/firebase";
import { probeOnDeviceNanoStatus } from "@/lib/hybridAI";

export default function HomePage() {
  const [nanoLabel, setNanoLabel] = useState("Hybrid ready");
  const [cloudReady, setCloudReady] = useState(false);

  useEffect(() => {
    setCloudReady(isFirebaseConfigured());
    probeOnDeviceNanoStatus().then((r) => setNanoLabel(r.label));
  }, []);

  return (
    <div className="space-y-16 py-6 sm:py-12">
      {/* Focused Editorial Opening */}
      <section className="mx-auto max-w-3xl text-center">
        <h1 className="text-4xl font-bold tracking-[-0.035em] text-[var(--peony-ink)] sm:text-6xl sm:leading-[1.05]">
          Care that stays with you.
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-[var(--peony-muted)] sm:text-lg">
          Private NHS visit capture, Wear OS medication reminders, and offline pharmacy checks.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/clinician"
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--peony-accent)] px-6 py-3 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-[#095754]"
          >
            <Stethoscope className="h-4 w-4" />
            <span>Clinician workstation</span>
            <ArrowUpRight className="h-4 w-4" />
          </Link>
          <Link
            href="/companion"
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--peony-border)] bg-white px-6 py-3 text-sm font-semibold text-[var(--peony-ink)] transition-[border-color,background-color] duration-150 hover:border-[var(--peony-accent)] hover:bg-[var(--peony-tint)]"
          >
            <Smartphone className="h-4 w-4 text-[var(--peony-rose)]" />
            <span>Patient companion</span>
          </Link>
        </div>
      </section>

      {/* Clean Icon-First Capabilities (Hairline Grid, Zero Card Cages) */}
      <section className="grid gap-8 border-t border-[var(--peony-border)] pt-10 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            icon: Watch,
            title: "Wear OS capture",
            detail: "Accept visits, drop bookmarks, and confirm doses by haptic tap.",
          },
          {
            icon: Lock,
            title: "Local privacy firewall",
            detail: "NHS numbers, dates, and names scrub on-device before cloud sync.",
          },
          {
            icon: ScanBarcode,
            title: "Pharmacy safety",
            detail: "Verify pack strength, expiry, allergies, and OTC interactions offline.",
          },
          {
            icon: Volume2,
            title: "Natural voice & translation",
            detail: "Grounded answers in 7 languages with Gemini speech and 999 guard.",
          },
        ].map(({ icon: Icon, title, detail }) => (
          <div key={title} className="space-y-2.5">
            <Icon className="h-5 w-5 text-[var(--peony-accent)]" strokeWidth={1.9} />
            <h2 className="text-base font-semibold text-[var(--peony-ink)]">{title}</h2>
            <p className="text-sm leading-relaxed text-[var(--peony-muted)]">{detail}</p>
          </div>
        ))}
      </section>

      {/* Quiet System Status Line */}
      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--peony-border)] pt-6 text-sm text-[var(--peony-muted)]">
        <div className="flex flex-wrap items-center gap-5">
          <span className="inline-flex items-center gap-1.5">
            <Cpu className="h-4 w-4 text-[var(--peony-accent)]" />
            <span>{nanoLabel}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-4 w-4 text-[var(--peony-accent)]" />
            <span>{cloudReady ? "Firebase connected" : "Local multi-tab sync"}</span>
          </span>
        </div>
        <span>Informational companion. Call 999 in a UK emergency.</span>
      </footer>
    </div>
  );
}
