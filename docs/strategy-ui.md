# UI Strategy

## Theme tokens

The app's color palette lives in `src/app/globals.css` as CSS custom properties, organized using shadcn/ui's standard token names (`--background`, `--foreground`, `--primary`, `--secondary`, `--muted`, `--accent`, `--destructive`, `--success`, `--border`, `--input`, `--ring`, plus paired `-foreground` tokens). Following the shadcn convention is deliberate: it means `npx shadcn add some-component` works without remapping.

Values use the [`oklch()`](https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/oklch) color function — perceptually uniform (equal numeric L steps look like equal brightness steps to the human eye), unlike `hsl()` where 50%-lightness yellow looks much brighter than 50%-lightness blue. That perceptual uniformity is what lets the grayscale steps in our palette sit on a clean lightness scale.

The palette draws from `www.intentionalsociety.org`:

- **Background**: a faint mint off-white, halfway between near-white and the site's `#E7EFEB` bg.
- **Primary**: a muted version of the IS brand teal (`#24818e` family).
- **Destructive**: terracotta rather than pure red, to sit in the same earthy palette.
- **Success**: sage rather than pure green, same reason.
- **Border / input / ring**: low-chroma teal in the primary family, so chrome reads as "interactive UI" rather than flat gray.

Dark mode (`.dark { … }` block in the same file) mirrors the palette with values inverted in lightness — same hues, same roles. It activates via a `dark` class on `<html>`, driven by the member's light/dark/system preference: the selector on `/me#settings` writes it to localStorage (`isweb-theme`) and applies it live (`src/lib/theme.ts`), and an inline `<head>` script (`src/components/theme-script.tsx`) re-applies it before first paint on every load so there's no light flash. "System" follows `prefers-color-scheme`, including live OS changes. For a one-off dark subtree (e.g. a component demo), adding `class="dark"` to any wrapper still works.

`--chart-*` and `--sidebar-*` are part of the shadcn token surface; components installed later rely on them, though little or nothing uses them today.

The `--wt-*` tokens are the wishing tree's own colours: the greens of the `/wishes` panel and the papers wishes are written on. Give a new area its own colours the same way, as named light and dark tokens, rather than writing hex values in class names.

A small naming-inversion note: `--primary` (the CSS token, dusty teal brand color) is the _fill_ of the `secondary` Button variant — not the `primary` variant. The Button variant naming was deliberately flipped from shadcn's convention so the everyday workhorse button is called "primary"; the CSS token names follow shadcn unchanged. Keep the two name systems separate in your head.

## The `/colors` page

`src/app/colors/page.tsx` is a dev-only palette visualization. It calls `notFound()` when `process.env.NODE_ENV === "production"`, so it's not exposed in preview or production builds. Locally it lists every token role as a labeled swatch, side-by-side for light and dark.

Use it when:

- Tweaking palette values to see contrast and hierarchy at a glance.
- Verifying that a new role behaves as intended in both light and dark.
- Onboarding — it's the fastest way to see what the design system actually looks like.

## Typography

Root font size on `<html>` is `112.5%` — 1.125× the user's browser default, so `1rem` resolves to 18px when the browser default is 16. Using `%` rather than `px` lets a user's accessibility-driven browser font-size choice flow through.

All Tailwind size utilities (`text-xs` → `text-4xl`, plus the rem-based spacing/heights like `px-4` and `h-8`) scale with this root, so adjusting it scales the whole UI proportionally.

Conventions for prose, descending:

- **`text-base`** — body copy, default UI text. Tailwind's "base" size.
- **`text-sm`** — secondary/helper text, microcopy, labels.
- **`text-xs`** — dense secondary annotations (timestamps, fine print).

The `@layer base` rule in `globals.css` makes a plain `<p>` resolve to `text-base`, so most paragraphs don't need a size class at all.

Button size variants align with the same names: `size="xs"` → `text-xs`, `size="sm"` → `text-sm`, default → `text-base`, `size="lg"` → `text-lg`. Heights step up with the text size.

## Building a page

These components carry the app's recurring looks, so a restyle is one edit. Reach for them before writing the classes by hand.

| Component        | Use it for                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| `Page`           | A signed-in page: the title band, breadcrumb and centred column                                           |
| `CenteredPage`   | A page without the site header: signing in, the 404                                                       |
| `SectionHeading` | A section's heading: `variant="title"`, the quieter uppercase `"label"`, a card's `"card"`, or `"small"`  |
| `IVPage`         | A page inside the IV frame: its title, a line under it, and its actions (`src/components/iv/iv-page.tsx`) |
| `Panel`          | A bordered box of controls, with an optional title                                                        |
| `Field`          | One form control with its label and hint                                                                  |
| `FormStatusLine` | What a form's save came to, with `useFormStatus`                                                          |
| `QueryView`      | A query's loading, error, empty and loaded states                                                         |
| `HelperText`     | Secondary text: hints, notes, "Nothing here yet.", timestamps                                             |
| `ErrorText`      | An error, announced to screen readers; renders nothing without a message                                  |
| `TextLink`       | A link in running text, internal or external                                                              |
| `Avatar`         | A member's photo or initials, by `size`; link it with `memberHref`                                        |
| `Card`           | A bordered surface, an `inset` one within it, or a `row` in a list; `cardVariants` for a link that is one |
| `Badge`          | A short tag beside a name, or a `pill` for a stage or a role                                              |
| `Select`         | A choice from a list: the browser's own select, styled as our inputs                                      |
| `ViewToggle`     | Switches a list between two looks, such as a grid and rows                                                |
| `MembersPicker`  | Picks several members, each shown as a removable chip; `MemberTypeahead` picks one                        |
| `Tour`           | A guided tour                                                                                             |

All live in `src/components` (`Badge`, `Card` and `Select` in `src/components/ui`, with the shadcn primitives). An admin page starts with `await requireAdminUser()`, any other members-only page with `await requireUser()`.

`globals.css` sets `<p>` in the serif face, so swapping a `<p>` for a `<div>` or `<span>` changes the typeface.

## Button variants — mental model

| Variant               | Looks like                                  | When to use                                    |
| --------------------- | ------------------------------------------- | ---------------------------------------------- |
| `primary` _(default)_ | Light bordered surface, mint bg, teal hover | Everyday button — most things in the app       |
| `secondary`           | Dark teal fill, light text                  | Emphasized CTA — main action of a form/page    |
| `destructive`         | Translucent red bg, red text                | Destructive actions (Revoke, etc.)             |
| `ghost`               | No bg, hover shows muted bg                 | Toolbar/icon button blending into surroundings |
| `link`                | Inline text-link styling                    | Inline text links that need button behavior    |

Most buttons in the app are `primary`. Use `secondary` sparingly — it's louder, and stops being emphasis when everything's emphasized.

## Confirming a destructive action

Use `ConfirmButton` (`src/components/confirm-button.tsx`) for a one-click action that is hard to undo (leave a program, delete a record). The trigger swaps for a red "Yes, …" button and a Cancel, in the caller's flex row.

- `onConfirm` returns the request's promise. The step stays locked until it settles, then closes, on success or failure. Resolve it only once the UI reflects the result (after the refetch lands), or the trigger comes back enabled over stale data. The caller shows errors.
- Focus moves to Cancel when the step opens and back to the trigger when it closes, unless the user has moved focus to another control meanwhile. Escape closes the step unless a request is running. All three buttons stay focusable while locked (`aria-disabled`), so locking never throws focus to `<body>`. When a successful action unmounts the component (a Leave button replaced by Join), no trigger is left to refocus; the caller owns focus then, and today the leave buttons don't move it.
- `disabled` makes the trigger inert and closes an open step, so the action can't be confirmed after it became unavailable. `pending` is an extra lock for state the component can't see (a delete that is navigating away); the confirm label shows `pendingLabel` only for `onConfirm`'s own request.
- Actions that need a typed phrase (delete account, delete member) don't fit this shape and keep their own markup.

## Buttons vs anchors

Anything that changes the URL is a real `<a>` (rendered via `next/link`), not a `<button onClick={() => router.push(…)}>`. Three reasons:

1. **Browser UX** — right-click "open in new tab," cmd-click, middle-click, copy link address — all only work on `<a>`.
2. **Accessibility** — screen readers announce links and buttons distinctly. Buttons-that-navigate trip up users who Tab through expecting link semantics.
3. **No-JS fallback** — anchors navigate without JavaScript; click handlers don't.

Action-y interactions (form submits, onClick handlers, things that don't change the URL) stay as real `<button>` elements.

A link that looks like a button takes its classes from `buttonVariants`:

```tsx
<Link href="/profile" className={buttonVariants()}>
  My profile
</Link>
```

`<Button render={<Link … />}>` looks the same, but Base UI adds `role="button"` to it, so screen readers announce the link as a button. The same goes for `render` on `SheetClose` and `DialogClose`: a link in the menu closes it from its own `onClick`.
