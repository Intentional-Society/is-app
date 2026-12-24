// A member's profile page. The slug makes the readable URL; a member without one
// is reached by id.
export const memberHref = (member: { id: string; slug: string | null }): `/members/${string}` =>
  `/members/${member.slug ?? member.id}`;
