import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

const activeProgramRef: { current: { id: string; slug: string; name: string } | null } = {
  current: null,
};

vi.mock(import("@/server/iv/access"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    resolveIVProgram: vi.fn(async () => activeProgramRef.current ?? actual.resolveIVProgram()),
  };
});

import { INTENTIONAL_VENTURES_FEATURE } from "@/lib/program-features";
import { supabaseAdmin } from "@/lib/supabase/admin";
import app from "@/server/api";
import { db } from "@/server/db";
import { ensureCommonsBucket, IV_COMMONS_BUCKET, MAX_COMMONS_UPLOAD_BYTES } from "@/server/iv/commons-storage";
import { ivEntities, ivEntityMembers, ivProfileExtensions, profilePrograms, programFeatures } from "@/server/schema";

import { authAs, cleanup, createProgram, createUser, jsonInit } from "./helpers";

describe("Track E: IV Learning Commons & Storage API", () => {
  let ivAdminUser: string;
  let ivUploaderUser: string;
  let ivFundMemberUser: string;
  let ivOutsiderUser: string;
  let nonParticipantUser: string;
  let ivProgramId: string;
  let ivProgramSlug: string;
  let fundEntityId: string;
  let ventureEntityId: string;

  const uniqueSlug = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

  beforeEach(async () => {
    ivAdminUser = await createUser({ displayName: "Track E Admin" });
    ivUploaderUser = await createUser({ displayName: "Track E Uploader" });
    ivFundMemberUser = await createUser({ displayName: "Track E Fund Member" });
    ivOutsiderUser = await createUser({ displayName: "Track E Outsider" });
    nonParticipantUser = await createUser({ displayName: "IS Non-Participant" });

    ivProgramSlug = uniqueSlug("iv-commons-e");
    ivProgramId = await createProgram({
      slug: ivProgramSlug,
      name: "Intentional Ventures Track E",
    });
    activeProgramRef.current = {
      id: ivProgramId,
      slug: ivProgramSlug,
      name: "Intentional Ventures Track E",
    };

    await db.insert(programFeatures).values({
      programId: ivProgramId,
      featureKey: INTENTIONAL_VENTURES_FEATURE,
    });

    await db.insert(profilePrograms).values([
      { profileId: ivAdminUser, programId: ivProgramId },
      { profileId: ivUploaderUser, programId: ivProgramId },
      { profileId: ivFundMemberUser, programId: ivProgramId },
      { profileId: ivOutsiderUser, programId: ivProgramId },
    ]);

    await db.insert(ivProfileExtensions).values({
      profileId: ivAdminUser,
      programId: ivProgramId,
      ivRole: "admin",
    });

    const [fund] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "fund",
        slug: uniqueSlug("fund-e"),
        title: "Track E Fund",
        stage: "active",
        visibility: "iv_internal",
      })
      .returning({ id: ivEntities.id });
    fundEntityId = fund.id;

    const [venture] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "venture",
        slug: uniqueSlug("venture-e"),
        title: "Track E Venture",
        stage: "active",
        visibility: "iv_internal",
      })
      .returning({ id: ivEntities.id });
    ventureEntityId = venture.id;

    await db.insert(ivEntityMembers).values({
      entityId: fundEntityId,
      profileId: ivFundMemberUser,
      role: "member",
    });
  });

  afterEach(async () => {
    activeProgramRef.current = null;
    vi.restoreAllMocks();
    await cleanup();
  });

  it("allows IV participants to create documents via POST /api/iv/commons with unique slugs and blocks non-participants", async () => {
    authAs(nonParticipantUser);
    const forbiddenRes = await app.request(
      "/api/iv/commons",
      jsonInit("POST", { title: "Unauthorized Note", markdownContent: "No access" }),
    );
    expect(forbiddenRes.status).toBe(403);

    authAs(ivUploaderUser);
    const baseTitle = `Governance Playbook ${randomUUID().slice(0, 6)}`;
    const firstRes = await app.request(
      "/api/iv/commons",
      jsonInit("POST", {
        title: baseTitle,
        docType: "note",
        markdownContent: "# Intro\n\nShared criteria.",
        externalUrl: "https://example.org/playbook",
        visibility: "iv_internal",
        taggedEntityIds: [fundEntityId],
      }),
    );
    expect(firstRes.status).toBe(201);
    const firstBody = (await firstRes.json()) as {
      document: {
        slug: string;
        title: string;
        docType: string;
        externalUrl: string | null;
        taggedEntityIds: string[];
        canEdit: boolean;
      };
    };
    expect(firstBody.document.title).toBe(baseTitle);
    expect(firstBody.document.docType).toBe("note");
    expect(firstBody.document.externalUrl).toBe("https://example.org/playbook");
    expect(firstBody.document.taggedEntityIds).toEqual([fundEntityId]);
    expect(firstBody.document.canEdit).toBe(true);

    const secondRes = await app.request(
      "/api/iv/commons",
      jsonInit("POST", { title: baseTitle, markdownContent: "Duplicate title" }),
    );
    expect(secondRes.status).toBe(201);
    const secondBody = (await secondRes.json()) as { document: { slug: string } };
    expect(secondBody.document.slug).toBe(`${firstBody.document.slug}-2`);

    const badUrlRes = await app.request(
      "/api/iv/commons",
      jsonInit("POST", { title: "Bad URL", externalUrl: "javascript:alert(1)" }),
    );
    expect(badUrlRes.status).toBe(400);
  });

  it("enforces entity_restricted ACLs on GET /api/iv/commons/:slug and GET /api/iv/commons filters", async () => {
    authAs(ivUploaderUser);
    const createRes = await app.request(
      "/api/iv/commons",
      jsonInit("POST", {
        title: "Fund Restricted Diligence",
        docType: "pitch_deck",
        markdownContent: "Private diligence notes",
        visibility: "entity_restricted",
        allowedEntityIds: [fundEntityId],
        taggedEntityIds: [fundEntityId, ventureEntityId],
      }),
    );
    expect(createRes.status).toBe(201);
    const { document } = (await createRes.json()) as { document: { slug: string } };

    // Non-member of allowedEntityIds gets 404.
    authAs(ivOutsiderUser);
    const outsiderRes = await app.request(`/api/iv/commons/${document.slug}`);
    expect(outsiderRes.status).toBe(404);

    // Member of allowedEntityIds gets 200 (with canEdit: false).
    authAs(ivFundMemberUser);
    const memberRes = await app.request(`/api/iv/commons/${document.slug}`);
    expect(memberRes.status).toBe(200);
    const memberBody = (await memberRes.json()) as { document: { title: string; canEdit: boolean } };
    expect(memberBody.document.title).toBe("Fund Restricted Diligence");
    expect(memberBody.document.canEdit).toBe(false);

    // Filtered list honors docType, entityId, q, and ACLs.
    const filteredMember = await app.request(
      `/api/iv/commons?q=diligence&docType=pitch_deck&entityId=${ventureEntityId}`,
    );
    expect(filteredMember.status).toBe(200);
    const listBody = (await filteredMember.json()) as { documents: Array<{ slug: string }> };
    expect(listBody.documents.map((d) => d.slug)).toEqual([document.slug]);

    // IV Admin gets 200 with canEdit: true.
    authAs(ivAdminUser);
    const adminRes = await app.request(`/api/iv/commons/${document.slug}`);
    expect(adminRes.status).toBe(200);
    const adminBody = (await adminRes.json()) as { document: { canEdit: boolean } };
    expect(adminBody.document.canEdit).toBe(true);
  });

  it("allows uploader or IV admin to PATCH /api/iv/commons/:slug and blocks other viewers", async () => {
    authAs(ivUploaderUser);
    const createRes = await app.request(
      "/api/iv/commons",
      jsonInit("POST", {
        title: "Initial Draft Note",
        docType: "note",
        markdownContent: "v1",
        visibility: "iv_internal",
      }),
    );
    const { document } = (await createRes.json()) as { document: { slug: string } };

    // Non-uploader IV participant can view, so PATCH returns 403.
    authAs(ivOutsiderUser);
    const forbiddenPatch = await app.request(
      `/api/iv/commons/${document.slug}`,
      jsonInit("PATCH", { title: "Hijacked" }),
    );
    expect(forbiddenPatch.status).toBe(403);

    // Uploader updates fields.
    authAs(ivUploaderUser);
    const uploaderPatch = await app.request(
      `/api/iv/commons/${document.slug}`,
      jsonInit("PATCH", {
        title: "Updated Draft Note",
        docType: "meeting_summary",
        markdownContent: "v2 summary",
        visibility: "entity_restricted",
        allowedEntityIds: [fundEntityId],
        taggedEntityIds: [fundEntityId],
      }),
    );
    expect(uploaderPatch.status).toBe(200);
    const updatedBody = (await uploaderPatch.json()) as {
      document: { title: string; docType: string; markdownContent: string; visibility: string };
    };
    expect(updatedBody.document.title).toBe("Updated Draft Note");
    expect(updatedBody.document.docType).toBe("meeting_summary");
    expect(updatedBody.document.markdownContent).toBe("v2 summary");
    expect(updatedBody.document.visibility).toBe("entity_restricted");

    // IV Admin can also edit.
    authAs(ivAdminUser);
    const adminPatch = await app.request(
      `/api/iv/commons/${document.slug}`,
      jsonInit("PATCH", { externalUrl: "https://example.org/minutes" }),
    );
    expect(adminPatch.status).toBe(200);
    const adminUpdated = (await adminPatch.json()) as { document: { externalUrl: string | null } };
    expect(adminUpdated.document.externalUrl).toBe("https://example.org/minutes");
  });

  it("uploads files via POST /api/iv/commons/:slug/file, auto-populates empty markdown from .md/.txt, and signs URLs", async () => {
    const getBucketSpy = vi
      .spyOn(supabaseAdmin.storage, "getBucket")
      .mockResolvedValue({ data: null, error: { name: "StorageApiError", message: "Bucket not found" } } as never);
    const createBucketSpy = vi
      .spyOn(supabaseAdmin.storage, "createBucket")
      .mockResolvedValue({ data: { name: IV_COMMONS_BUCKET }, error: null } as never);
    const uploadMock = vi.fn().mockResolvedValue({ data: { path: "mock-path" }, error: null });
    const createSignedUrlMock = vi
      .fn()
      .mockResolvedValue({ data: { signedUrl: "https://storage.local/signed/notes.md?token=abc" }, error: null });

    vi.spyOn(supabaseAdmin.storage, "from").mockReturnValue({
      upload: uploadMock,
      createSignedUrl: createSignedUrlMock,
    } as never);

    await ensureCommonsBucket();
    expect(getBucketSpy).toHaveBeenCalledWith(IV_COMMONS_BUCKET);
    expect(createBucketSpy).toHaveBeenCalledWith(IV_COMMONS_BUCKET, { public: false });

    authAs(ivUploaderUser);
    const createRes = await app.request(
      "/api/iv/commons",
      jsonInit("POST", {
        title: "Uploaded Markdown Notes",
        docType: "uploaded_file",
        markdownContent: "",
        visibility: "iv_internal",
      }),
    );
    expect(createRes.status).toBe(201);
    const { document } = (await createRes.json()) as { document: { id: string; slug: string } };

    const mdForm = new FormData();
    const mdText = "# Uploaded Notes\n\nImported from Markdown attachment.";
    mdForm.append("file", new File([mdText], "../weird path/session notes.md", { type: "text/markdown" }));

    const uploadRes = await app.request(`/api/iv/commons/${document.slug}/file`, {
      method: "POST",
      body: mdForm,
    });
    expect(uploadRes.status).toBe(200);
    const uploadedBody = (await uploadRes.json()) as {
      document: {
        storagePath: string | null;
        fileName: string | null;
        downloadUrl: string | null;
        markdownContent: string;
      };
    };

    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(uploadedBody.document.storagePath).toBe(`${ivProgramId}/${document.id}/session-notes.md`);
    expect(uploadedBody.document.fileName).toBe("session-notes.md");
    expect(uploadedBody.document.downloadUrl).toBe("https://storage.local/signed/notes.md?token=abc");
    expect(uploadedBody.document.markdownContent).toBe(mdText);

    // Rejects oversize uploads cleanly without calling storage.
    const bigForm = new FormData();
    bigForm.append("file", new File([new Uint8Array(MAX_COMMONS_UPLOAD_BYTES + 1)], "huge.bin"));
    const bigRes = await app.request(`/api/iv/commons/${document.slug}/file`, {
      method: "POST",
      body: bigForm,
    });
    expect(bigRes.status).toBe(400);
  });

  it("exports accessible documents as text/markdown attachment via GET /api/iv/commons/:slug/export.md", async () => {
    authAs(ivUploaderUser);
    const createRes = await app.request(
      "/api/iv/commons",
      jsonInit("POST", {
        title: "Restricted Export Memo",
        docType: "meeting_summary",
        markdownContent: "## Key Outcomes\n\n- Approved cohort timeline.",
        visibility: "entity_restricted",
        allowedEntityIds: [fundEntityId],
      }),
    );
    const { document } = (await createRes.json()) as { document: { slug: string } };

    authAs(ivOutsiderUser);
    const deniedExport = await app.request(`/api/iv/commons/${document.slug}/export.md`);
    expect(deniedExport.status).toBe(404);

    authAs(ivFundMemberUser);
    const okExport = await app.request(`/api/iv/commons/${document.slug}/export.md`);
    expect(okExport.status).toBe(200);
    expect(okExport.headers.get("content-type")).toContain("text/markdown");
    expect(okExport.headers.get("content-disposition")).toBe(`attachment; filename="${document.slug}.md"`);
    const text = await okExport.text();
    expect(text).toContain("# Restricted Export Memo");
    expect(text).toContain("## Key Outcomes");
    expect(text).toContain("Approved cohort timeline.");
  });
});
