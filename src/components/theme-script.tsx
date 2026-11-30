import { THEME_STORAGE_KEY } from "@/lib/theme";

// Applies the stored theme before first paint, so dark mode never flashes
// light. Plain JS, since it runs before any bundle; mirrors lib/theme.ts. It
// runs under script-src 'unsafe-inline' (next.config.ts); a nonce-based CSP
// must nonce it.
const script = `(() => {
  try {
    var media = window.matchMedia("(prefers-color-scheme: dark)");
    var apply = function () {
      var stored = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
      var pref = stored === "light" || stored === "dark" ? stored : "system";
      var dark = pref === "dark" || (pref === "system" && media.matches);
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
    };
    apply();
    media.addEventListener("change", apply);
  } catch (e) {}
})()`;

export function ThemeScript() {
  // biome-ignore lint/security/noDangerouslySetInnerHtml: static, build-time string — no user input.
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
