import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0c6b68",
          borderRadius: 36,
        }}
      >
        <svg width="136" height="136" viewBox="0 0 128 128">
          <circle cx="64" cy="36" r="22" fill="#fda4af" />
          <circle cx="92" cy="64" r="22" fill="#f43f5e" />
          <circle cx="64" cy="92" r="22" fill="#fda4af" />
          <circle cx="36" cy="64" r="22" fill="#f43f5e" />
          <circle cx="64" cy="64" r="20" fill="#ffffff" />
          <rect x="58" y="51" width="12" height="26" rx="3" fill="#0c6b68" />
          <rect x="51" y="58" width="26" height="12" rx="3" fill="#0c6b68" />
        </svg>
      </div>
    ),
    { ...size }
  );
}
