import { useSyncExternalStore } from "react";

const isDark = () => document.documentElement.classList.contains("dark");

const subscribe = (onChange: () => void) => {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
};

// Whether the page is dark now. lib/theme.ts and the theme script set the <html>
// class, so this follows every way of changing the theme. False on the server.
export const useIsDark = (): boolean => useSyncExternalStore(subscribe, isDark, () => false);
