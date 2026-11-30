import { ImageResponse } from "next/og";

export const alt = "Peonies — Connected Visit & Care Companion";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: "#f7f9f9",
          color: "#0e1b1e",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 16,
              background: "#0c6b68",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="46" height="46" viewBox="0 0 128 128">
              <circle cx="64" cy="36" r="22" fill="#fda4af" />
              <circle cx="92" cy="64" r="22" fill="#f43f5e" />
              <circle cx="64" cy="92" r="22" fill="#fda4af" />
              <circle cx="36" cy="64" r="22" fill="#f43f5e" />
              <circle cx="64" cy="64" r="20" fill="#ffffff" />
              <rect x="58" y="51" width="12" height="26" rx="3" fill="#0c6b68" />
              <rect x="51" y="58" width="26" height="12" rx="3" fill="#0c6b68" />
            </svg>
          </div>
          <span style={{ fontSize: 38, fontWeight: 700, letterSpacing: "-0.02em" }}>
            Peonies
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 920 }}>
          <div
            style={{
              fontSize: 68,
              fontWeight: 700,
              lineHeight: 1.06,
              letterSpacing: "-0.03em",
              color: "#0e1b1e",
            }}
          >
            Care that stays with you.
          </div>
          <div style={{ fontSize: 28, color: "#516468", lineHeight: 1.35 }}>
            Private visit capture, Wear OS medication reminders, and offline pharmacy safety.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 22,
            color: "#0c6b68",
            fontWeight: 600,
          }}
        >
          <span>Desktop PWA · Web · Android · Wear OS</span>
          <span>HIPAA Safe Harbor · Hybrid AI</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
