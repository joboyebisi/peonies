import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Patient Companion",
  description: "Verified visit summaries, offline translation, voice Q&A, and pharmacy checks.",
};

export default function CompanionLayout({ children }: { children: React.ReactNode }) {
  return children;
}
