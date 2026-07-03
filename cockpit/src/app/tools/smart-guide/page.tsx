import { SmartGuide } from "@/components/smart-guide/SmartGuide";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function SmartGuidePage() {
  return (
    <div className="mx-auto w-full max-w-3xl">
      <SmartGuide />
    </div>
  );
}
