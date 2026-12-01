import { ImageResponse } from "next/og";
import path from "node:path";
import sharp from "sharp";

export const alt = "EngineMarket: precision engines, searchable by engine code";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The share card: the headline on graphite beside the client's B58, cut out of its white backdrop. */
export default async function OpengraphImage() {
  const engine = await sharp(path.join(process.cwd(), "public/cutouts/em-0001/03.webp")).resize({ width: 720 }).png().toBuffer();
  const src = `data:image/png;base64,${engine.toString("base64")}`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#0E1012", color: "#F2F4F5", position: "relative" }}>
        <div style={{ width: 600, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "60px 0 60px 64px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <svg width="40" height="28" viewBox="0 0 34 24">
              <path d="M7.2 0h4.4L4.4 24H0z" fill="#E5313B" />
              <path d="M18.2 0h4.4l-7.2 24H11z" fill="#E5313B" />
              <path d="M29.2 0h4.4l-7.2 24H22z" fill="#E5313B" />
            </svg>
            <div style={{ display: "flex", fontSize: 34, fontWeight: 800, letterSpacing: -2 }}>EngineMarket</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 84, fontWeight: 800, lineHeight: 0.98, letterSpacing: -5 }}>
            <span>Precision</span>
            <span>engines.</span>
            <span style={{ color: "#E5313B" }}>Worldwide.</span>
          </div>
          <div style={{ display: "flex", fontSize: 24, color: "#9AA1A7" }}>Engines, components and sourcing</div>
        </div>
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} width={600} height={528} style={{ objectFit: "contain" }} alt="" />
        </div>
      </div>
    ),
    size,
  );
}
