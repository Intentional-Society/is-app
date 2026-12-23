import type { InferRequestType, InferResponseType } from "hono/client";

import type { apiClient } from "@/lib/api";

// Named shapes for API responses, extracted from the Hono route
// inference. Import these instead of reaching into the RPC client at
// every call site. Types only — safe to import from server or client.
//
// Date fields arrive as strings here because they cross JSON; wrap in
// `new Date(...)` at the use site if you need Date semantics.

export type MemberProfile = InferResponseType<(typeof apiClient.api.members)[":id"]["$get"], 200>["profile"];

export type MemberSummary = InferResponseType<(typeof apiClient.api.members)["$get"], 200>["members"][number];

export type IntentionsResponse = InferResponseType<(typeof apiClient.api.intentions)["$get"], 200>;

export type Intention = IntentionsResponse["intentions"][number];

export type Me = InferResponseType<(typeof apiClient.api.me)["$get"], 200>;

export type MyInvite = InferResponseType<(typeof apiClient.api.invites.mine)["$get"], 200>["invites"][number];

export type ProgramsResponse = InferResponseType<(typeof apiClient.api.programs)["$get"], 200>;

export type Program = ProgramsResponse["programs"][number];

export type ProgramDetail = InferResponseType<
  (typeof apiClient.api.programs)["by-slug"][":slug"]["$get"],
  200
>["program"];

export type AdminProgram = InferResponseType<(typeof apiClient.api.admin.programs)["$get"], 200>["programs"][number];

export type AdminProgramDetail = InferResponseType<
  (typeof apiClient.api.admin.programs)[":id"]["$get"],
  200
>["program"];

export type AdminProgramUpdate = InferRequestType<(typeof apiClient.api.admin.programs)[":id"]["$patch"]>["json"];

export type ButtondownSyncResult = InferResponseType<
  (typeof apiClient.api.admin)["buttondown-sync"]["dry-run"]["$post"]
>;

export type RelationCandidatesFeed = InferResponseType<(typeof apiClient.api.relations.candidates)["$get"], 200>;

export type RelationCandidate = RelationCandidatesFeed["suggestions"][number];

export type RelationSubgraph = InferResponseType<(typeof apiClient.api.relations.subgraph)["$get"], 200>;

export type RelationMiniMap = InferResponseType<
  (typeof apiClient.api.relations)["mini-map"][":profileId"]["$get"],
  200
>;

export type AdminMembersResponse = InferResponseType<(typeof apiClient.api.admin.members)["$get"], 200>;

export type AdminMember = AdminMembersResponse["members"][number];

export type AdminInvitesResponse = InferResponseType<(typeof apiClient.api.admin.invites)["$get"], 200>;

export type AdminInvite = AdminInvitesResponse["invites"][number];

export type AdminSigninsResponse = InferResponseType<(typeof apiClient.api.admin.signins)["$get"], 200>;

export type AdminSignin = AdminSigninsResponse["signins"][number];

export type MessageBoxResponse = InferResponseType<(typeof apiClient.api.programs)[":id"]["message-box"]["$get"], 200>;

export type MessageBoxMessage = MessageBoxResponse["messages"][number];

export type AdminProgramFeature = InferResponseType<
  (typeof apiClient.api.admin.programs)[":id"]["features"]["$get"],
  200
>["features"][number];

export type WishesResponse = InferResponseType<(typeof apiClient.api.wishes)["$get"], 200>;
export type Wish = WishesResponse["wishes"][number];

export type DiscoverWishesResponse = InferResponseType<(typeof apiClient.api.wishes)["discover"]["$get"], 200>;
export type DiscoverWish = DiscoverWishesResponse["wishes"][number];

export type MemberWishesResponse = InferResponseType<(typeof apiClient.api.members)[":id"]["wishes"]["$get"], 200>;
export type MemberWish = MemberWishesResponse["wishes"][number];

export type WishCommentsResponse = InferResponseType<(typeof apiClient.api.wishes)[":id"]["comments"]["$get"], 200>;

export type ArchivedMessageBoxMessage = InferResponseType<
  (typeof apiClient.api.admin.programs)[":id"]["message-box"]["archived"]["$get"],
  200
>["messages"][number];

export type IVEntityUpdate = InferRequestType<(typeof apiClient.api.iv.entities)[":slug"]["$patch"]>["json"];

type MixerApi = typeof apiClient.api.admin.mixer;

export type MixerProgram = InferResponseType<MixerApi["programs"]["$get"], 200>["programs"][number];

export type MixerRoundDetail = InferResponseType<MixerApi["rounds"][":id"]["$get"], 200>;

export type MixerPerson = MixerRoundDetail["participants"][number];

export type MixerGroupCheck = InferResponseType<MixerApi["rounds"][":id"]["check"]["$post"], 200>["checks"][number];

export type MixerFairnessRow = InferResponseType<
  MixerApi["programs"][":id"]["fairness"]["$get"],
  200
>["roster"][number];

export type MixerPersonHistory = InferResponseType<MixerApi["people"][":id"]["history"]["$get"], 200>;
