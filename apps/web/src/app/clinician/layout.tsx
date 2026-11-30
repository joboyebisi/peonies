import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Clinician Workstation",
  description: "HIPAA-aligned consultation capture, Wear OS device pairing, and FHIR R4 handoff.",
};

export default function ClinicianLayout({ children }: { children: React.ReactNode }) {
  return children;
}
