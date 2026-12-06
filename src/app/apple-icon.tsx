import { ImageResponse } from "next/og";
import { AppIconArt } from "@/lib/app-icon";

// Generated rather than checked in as a file, so the mark lives in one place
// (src/lib/app-icon.tsx) and every size is drawn from it.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(<AppIconArt size={180} />, size);
}
