import type { Metadata } from "next";
import { DataSection } from "@/components/DataSection";

export const metadata: Metadata = { title: "Upload CSV – A/B Test Results" };

export default function DataPage() {
  return <DataSection />;
}
