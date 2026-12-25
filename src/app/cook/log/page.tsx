import type { Metadata } from "next";
import { VoiceLog } from "./voice-log";

export const metadata: Metadata = { title: "What voice mode heard" };

export default function VoiceLogPage() {
  return <VoiceLog />;
}
