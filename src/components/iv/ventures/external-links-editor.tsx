import { Plus, Trash2 } from "lucide-react";

import { HelperText } from "@/components/helper-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isHttpUrl } from "@/lib/guards";

export type LinkDraft = { id: string; label: string; url: string };

export const linkDraft = (link = { label: "", url: "" }): LinkDraft => ({ ...link, id: crypto.randomUUID() });

// The links to save, leaving out rows never filled in. Throws an Error to show
// when a row is only half filled in, or isn't a web address.
export function linksFrom(drafts: readonly LinkDraft[]): Array<{ label: string; url: string }> {
  const links = drafts
    .map(({ label, url }) => ({ label: label.trim(), url: url.trim() }))
    .filter(({ label, url }) => label || url);
  if (links.some(({ label, url }) => !label || !isHttpUrl(url))) {
    throw new Error("Each external link must have a label and an http(s):// URL.");
  }
  return links;
}

export function ExternalLinksEditor({
  links,
  onChange,
}: {
  links: LinkDraft[];
  onChange: (links: LinkDraft[]) => void;
}) {
  const set = (id: string, change: Partial<LinkDraft>) =>
    onChange(links.map((link) => (link.id === id ? { ...link, ...change } : link)));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <Label>External Links</Label>
        <Button type="button" variant="primary" size="xs" onClick={() => onChange([...links, linkDraft()])}>
          <Plus className="h-3.5 w-3.5" />
          Add Link
        </Button>
      </div>
      {links.length === 0 && (
        <HelperText size="xs">No external links added yet (website, pitch deck, repo).</HelperText>
      )}
      {links.map((link) => (
        <div key={link.id} className="flex items-center gap-2">
          <Input
            value={link.label}
            onChange={(e) => set(link.id, { label: e.target.value })}
            placeholder="Label (e.g. Deck)"
            aria-label="External link label"
            className="w-1/3 text-sm"
          />
          <Input
            value={link.url}
            onChange={(e) => set(link.id, { url: e.target.value })}
            placeholder="https://..."
            aria-label="External link URL"
            className="flex-1 text-sm"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Remove external link"
            onClick={() => onChange(links.filter((other) => other.id !== link.id))}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
    </div>
  );
}
