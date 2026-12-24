import { useRouter } from "next/navigation";
import { useState } from "react";

import { apiClient } from "@/lib/api";
import type { IVEntityUpdate } from "@/lib/api-types";
import type { IVEntityDetail, IVMemberRole } from "@/lib/iv/types";
import type { IVWidgetInstance } from "@/lib/iv/widgets";
import { readJson } from "@/lib/read-json";

const LAST_OWNER = { last_owner: "There must be at least one owner." };

// The fund or venture a page shows, and the changes the page can make to it.
// Each change throws an Error with a readable message, and otherwise ends with
// the page showing the result.
export function useSpace(initial: IVEntityDetail) {
  const router = useRouter();
  const [entity, setEntity] = useState(initial);
  const space = apiClient.api.iv.entities[":slug"];
  const param = { slug: entity.slug };

  const show = (next: IVEntityDetail) => {
    setEntity(next);
    // The server-rendered parts, such as the page title.
    router.refresh();
  };
  const refresh = async () => {
    const res = await readJson(await space.$get({ param }), "Saved, but the page couldn't refresh. Please reload it.");
    show(res.entity);
  };
  const save = async (json: IVEntityUpdate) => {
    const res = await readJson(await space.$patch({ param, json }), "Couldn't save your changes.");
    show(res.entity);
  };

  return {
    entity,
    show,
    refresh,
    save,
    saveWidgetConfig: (widgetId: string, config: unknown) =>
      save({ widgets: withConfig(entity.widgets, widgetId, config) }),
    setMemberRole: async (profileId: string, role: IVMemberRole) => {
      const res = await space.members.$post({ param, json: { profileId, role } });
      await readJson(res, "Couldn't update the team.", LAST_OWNER);
      await refresh();
    },
    removeMember: async (profileId: string) => {
      const res = await space.members[":profileId"].$delete({ param: { ...param, profileId } });
      await readJson(res, "Couldn't update the team.", LAST_OWNER);
      await refresh();
    },
  };
}

export type Space = ReturnType<typeof useSpace>;

export const withConfig = (widgets: IVWidgetInstance[], id: string, config: unknown): IVWidgetInstance[] =>
  widgets.map((w) => (w.id === id ? ({ ...w, config } as IVWidgetInstance) : w));
