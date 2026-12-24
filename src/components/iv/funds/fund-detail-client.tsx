"use client";

import { Pencil } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { accessLabel } from "@/components/iv/access-select";
import { CommentsThread } from "@/components/iv/comments-thread";
import { SpaceVersionsDialog } from "@/components/iv/space-versions-dialog";
import { useSpace, withConfig } from "@/components/iv/use-space";
import { WidgetRenderer } from "@/components/iv/widget-renderer";
import { Markdown } from "@/components/markdown";
import { SectionHeading } from "@/components/section-heading";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { isHttpUrl } from "@/lib/guards";
import { IV_STAGE_LABELS } from "@/lib/iv/entities";
import type { IVEntityDetail, IVEntitySummary, IVFundMetadata, IVViewerContext } from "@/lib/iv/types";
import type { IVWidgetInstance } from "@/lib/iv/widgets";
import { useFormStatus } from "@/lib/use-form-status";

import { FundEditor } from "./fund-editor";
import { FundMembersPanel } from "./fund-members-panel";
import { FundProposalsPanel } from "./fund-proposals-panel";

export function FundDetailClient({
  initialEntity,
  ventures,
  viewer,
}: {
  initialEntity: IVEntityDetail;
  ventures: IVEntitySummary[];
  viewer: Pick<IVViewerContext, "tier" | "isParticipant" | "isIVAdmin">;
}) {
  const space = useSpace(initialEntity);
  const { entity } = space;
  // The layout as the open editor has it, unsaved. Null when it is closed.
  const [draftWidgets, setDraftWidgets] = useState<IVWidgetInstance[] | null>(null);
  const isEditing = draftWidgets !== null;
  // For changes made on the widgets themselves.
  const { status: widgetStatus, run: runWidgetSave } = useFormStatus();

  const saveWidgetConfig = async (id: string, config: unknown) => {
    if (await runWidgetSave(() => space.saveWidgetConfig(id, config))) {
      // Only this widget's contents, so other unsaved changes stay.
      setDraftWidgets((draft) => draft && withConfig(draft, id, config));
    }
  };

  return (
    <main className="flex flex-col gap-6">
      <Card className="flex flex-wrap items-start justify-between gap-4 p-6">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Link href="/iv/funds" className="underline hover:text-foreground">
              ← All Funds
            </Link>
            <span>·</span>
            <span className="capitalize">Stage: {IV_STAGE_LABELS[entity.stage]}</span>
            <span>·</span>
            <span>{accessLabel(entity.access, "This fund's members")}</span>
          </div>
          <h1 className="text-3xl font-bold">{entity.title}</h1>
          {entity.subtitleOrThesis && (
            <HelperText size="base" className="max-w-2xl">
              {entity.subtitleOrThesis}
            </HelperText>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SpaceVersionsDialog
            slug={entity.slug}
            canEdit={entity.canEdit}
            onRestored={(restored) => {
              space.show(restored);
              setDraftWidgets(null);
            }}
          />
          {entity.canEdit && (
            <Button
              type="button"
              variant={isEditing ? "secondary" : "primary"}
              size="sm"
              onClick={() => setDraftWidgets(isEditing ? null : entity.widgets)}
            >
              <Pencil className="h-4 w-4" />
              {isEditing ? "Close Editor" : "Edit Fund & Layout"}
            </Button>
          )}
        </div>
      </Card>

      <HowToApply fund={entity.metadata} />

      {entity.canEdit && draftWidgets && (
        <FundEditor
          space={space}
          widgets={draftWidgets}
          onWidgetsChange={setDraftWidgets}
          onClose={() => setDraftWidgets(null)}
        />
      )}

      {entity.bodyMarkdown && (
        <Card as="section" className="p-6">
          <Markdown>{entity.bodyMarkdown}</Markdown>
        </Card>
      )}

      <ErrorText boxed>{widgetStatus.kind === "error" && widgetStatus.message}</ErrorText>
      <WidgetRenderer
        widgets={entity.widgets}
        context={{ entity }}
        isEditing={isEditing}
        onUpdateWidgetConfig={entity.canEdit ? saveWidgetConfig : undefined}
      />

      <FundProposalsPanel fund={entity} ventures={ventures} viewer={viewer} onRefresh={space.refresh} />

      {entity.canEdit && <FundMembersPanel space={space} />}

      <CommentsThread targetType="entity" targetId={entity.id} />
    </main>
  );
}

function HowToApply({ fund: { applicationInstructions, applicationLink } }: { fund: IVFundMetadata }) {
  const link = isHttpUrl(applicationLink) ? applicationLink : null;
  if (!applicationInstructions && !link) return null;
  return (
    <Card as="section" className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-col gap-1">
        <SectionHeading variant="small">How to Apply</SectionHeading>
        {applicationInstructions && (
          <HelperText className="max-w-2xl whitespace-pre-wrap">{applicationInstructions}</HelperText>
        )}
      </div>
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: "secondary", size: "sm" })}
        >
          External Application →
        </a>
      )}
    </Card>
  );
}
