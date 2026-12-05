import type { Metadata } from "next";

import { ForwardtesterPage } from "@/components/forwardtester-page";

export const metadata: Metadata = { title: "Forwardtester | Structured Products Forwardtester" };

export default function Page() {
  return <ForwardtesterPage />;
}
