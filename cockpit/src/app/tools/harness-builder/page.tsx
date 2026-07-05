import { HarnessBuilder } from "@/components/harness/HarnessBuilder";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function HarnessBuilderPage() {
  return <HarnessBuilder />;
}
