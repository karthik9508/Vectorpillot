import { ImageResponse } from "next/og";

export const alt =
  "VectorPilot — online graphic design and AI vector design app";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          backgroundColor: "#0b0d11",
          backgroundImage:
            "linear-gradient(135deg, #0b0d11 0%, #12151d 55%, #1c1213 100%)",
          color: "#f4f4f5",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 15,
              backgroundImage:
                "linear-gradient(135deg, #ff927f 0%, #ff6b57 55%, #e8432d 100%)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 40,
              fontWeight: 800,
              color: "#ffffff",
            }}
          >
            V
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 30, fontWeight: 700 }}>VectorPilot</span>
            <span
              style={{
                fontSize: 18,
                color: "#a1a1aa",
                letterSpacing: "0.12em",
                textTransform: "uppercase",
              }}
            >
              Online graphic design · AI vector studio
            </span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              fontSize: 68,
              fontWeight: 800,
              lineHeight: 1.05,
              letterSpacing: "-0.03em",
            }}
          >
            <span>Online graphic design</span>
            <span style={{ color: "#ff8f7f" }}>&amp; AI vector design app</span>
          </div>
          <div
            style={{
              fontSize: 27,
              color: "#c4c4cc",
              lineHeight: 1.4,
              maxWidth: 920,
            }}
          >
            Posters, logos, social graphics, QR codes and barcodes — draw,
            prompt or edit vector designs in your browser.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            fontSize: 22,
            color: "#e4e4e7",
          }}
        >
          {["Free to start", "SVG · PNG · PDF", "vectorpilot.tech"].map(
            (label) => (
              <div
                key={label}
                style={{
                  display: "flex",
                  padding: "10px 20px",
                  borderRadius: 999,
                  border: "1px solid rgba(255,255,255,0.14)",
                  backgroundColor: "rgba(255,255,255,0.05)",
                }}
              >
                {label}
              </div>
            ),
          )}
        </div>
      </div>
    ),
    { ...size },
  );
}
