import { Suspense } from "react";

import { MESSAGE_BOX_FEATURE, type ProgramFeatureKey } from "@/lib/program-features";

import { MessageBoxFallback, MessageBoxSection } from "./message-box-section";

// One section per attached feature (docs/design-programs.md, "Rendering"), each
// in its own <Suspense> so a slow one delays only itself.
export function FeatureSections({ programId, features }: { programId: string; features: ProgramFeatureKey[] }) {
  return (
    <>
      {features.includes(MESSAGE_BOX_FEATURE) && (
        <Suspense fallback={<MessageBoxFallback />}>
          <MessageBoxSection programId={programId} />
        </Suspense>
      )}
    </>
  );
}
