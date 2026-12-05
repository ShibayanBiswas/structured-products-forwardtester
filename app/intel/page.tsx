import type { Metadata } from "next";

import { IntelPage } from "@/components/intel-page";

export const metadata: Metadata = { title: "Intel | Structured Products Forwardtester" };

export default function Page() {
  return <IntelPage />;
}
