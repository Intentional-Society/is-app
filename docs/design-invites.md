# Design — Invites

Status: as built; multi-use invites added 2026-12-12. Authors: James and Claude.

## Vocabulary

- **Single-use invite**: a code any member creates for one person.
- **Multi-use invite**: an admin-created code shared with a group, such as everyone at a convening. Anyone with the link can sign up until it expires or is revoked.

## Common

**Schema.** One `invites` table for both kinds:

| Column                       | Meaning                                                                                                                                                        |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `code`                       | 10 characters from a 32-character alphabet without I, O, 0 and 1. Unique.                                                                                      |
| `multi_use`                  | `false` for single-use, `true` for multi-use.                                                                                                                  |
| `created_by`                 | The creating member; set null if their profile is deleted.                                                                                                     |
| `note`                       | Required, at least 5 characters. Shown on the signup page under "This invitation is for…".                                                                     |
| `expires_at`                 | Required for both kinds. Must be later than `created_at`.                                                                                                      |
| `revoked_at`                 | Set = revoked.                                                                                                                                                 |
| `redeemed_by`, `redeemed_at` | Single-use only. Both set or both null (`invites_redemption_pair`). Deleting the redeemer clears both, so the invite becomes unredeemed again (see Known gap). |
| `creator_value`              | Single-use only: the inviter's relation value (1–4) to the invitee.                                                                                            |

**Referral.** Every invited signup sets `profiles.referred_by_invite`, a foreign key to `invites.id` with `ON DELETE RESTRICT`. `profiles.referred_by`, the inviter's profile id, stays as a separate column for easy querying: single-use signups set it and multi-use signups leave it null. The migration backfills `referred_by_invite` for existing redemptions from `invites.redeemed_by`, taking the latest `redeemed_at` per profile.

**Signup flow.** It is the same for both kinds: `/signup?code=…` prefills the code, `GET /api/invites/:code/check` validates it and returns the note, and the magic link carries the code to `/auth/callback`, which redeems it.

**Revoke.** Revoking stops further redemptions. It is idempotent, and an invite's creator or an admin can revoke it.

**Delete.** Only an admin can delete, and only an unused invite: a single-use invite with no `redeemed_at`, or a multi-use invite no profile references. `deleteInvite` returns `in_use` (409) for any other invite, and the `RESTRICT` key backs that check in the database. To stop a used invite, revoke it.

**Admin list.** `/admin/invites` lists every invite, newest first, with its creator, status and code. Delete appears only on unused invites.

**Metrics.** The Invites panel on `/about` leads with "Joined by invite": visible members with `referred_by_invite` set, from either kind, with their names behind a "?". The rows below it count single-use codes: created, then the un-redeemed ones as pending, expired or revoked.

**Testing.** Admin routes refuse writes, and most reads, from e2e accounts, because e2e runs against the production database. Functional and client tests cover the admin invite flows instead.

## Single-use

- Any member creates one at `/invites`; each member may hold at most 50 active.
- `/invites` lists the member's own single-use invites; an active one offers Copy link and a two-step Revoke.
- It expires 30 days after creation.
- It may carry a `creator_value` and hints (`invite_hints`), which redemption materializes into `relations` rows (`docs/design-relations.md`).
- Redemption is one guarded `UPDATE … WHERE active AND NOT multi_use` that sets `redeemed_by` and `redeemed_at`. The row lock gives concurrent redeemers exactly one winner. In the same transaction, the callback inserts the profile, sets both referral columns and materializes the relations. A post-commit read of `redeemed_by` alarms if the pooler silently discarded the transaction (`docs/strategy-db-transactions.md`).
- Statuses: active, redeemed, revoked or expired.

## Multi-use

- Only admins can create one, with the form at the top of `/admin/invites`. `POST /api/admin/invites` takes `note` and `expiresAt` and sets `multi_use = true`.
- `expires_at` is required. The form prefills one week out in the admin's local time, and any later time is accepted, with no maximum.
- No `creator_value` and no hints. The API rejects both for a multi-use invite.
- Redemption leaves the invite row untouched. The callback looks up the code's kind, then inserts the new profile with `referred_by_invite` in a single `INSERT … SELECT` guarded on the invite being active (not revoked, not expired). One statement needs no `db.transaction` and no read-back alarm. An inactive code signs the user out with `invite_invalid`, as for single-use. An existing member who follows the link signs in with their referral columns unchanged and isn't re-subscribed to the default program.
- The redemption count is `COUNT(profiles WHERE referred_by_invite = invites.id)`. A deleted member drops out of the count.
- Statuses: active, revoked or expired. A multi-use invite never becomes "redeemed", and the `invites_multi_use_shape` check keeps `redeemed_at` and `creator_value` null.
- In the `/admin/invites` list, a multi-use row carries a "multi-use" badge, the count and names of the members who joined with it, and its expiry. While active it offers Copy link and a two-step Revoke.
- Multi-use invites don't appear on the creator's `/invites` page, don't count against the 50-invite cap, and aren't among the single-use code counts on `/about`; their members count in "Joined by invite".

## Known gap

Deleting a member clears the redemption on the single-use invite they redeemed (`deleteMemberAccount`), because `invites_redemption_pair` won't let `redeemed_by` go null while `redeemed_at` stays set. If that invite hasn't expired, it becomes redeemable again. Keeping it used means replacing the pair check with `redeemed_by IS NULL OR redeemed_at IS NOT NULL` and dropping the clear. The constraint drop is contract DDL, which the expand workflow refuses, so it ships as its own PR through the merge-to-main path.
