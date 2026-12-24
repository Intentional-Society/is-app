"use client";

import { Field } from "@/components/field";
import { MarkdownEditor } from "@/components/markdown-editor";
import { Input } from "@/components/ui/input";

type Props = {
  fields: {
    displayName: string;
    bio: string;
    keywordsText: string;
    location: string;
    currentIntention: string;
    supplementaryInfo: string;
  };
  setters: {
    setDisplayName: (v: string) => void;
    setBio: (v: string) => void;
    setKeywordsText: (v: string) => void;
    setLocation: (v: string) => void;
    setCurrentIntention: (v: string) => void;
    setSupplementaryInfo: (v: string) => void;
  };
  disabled: boolean;
};

export function ProfileFields({ fields, setters, disabled }: Props) {
  return (
    <>
      <Field label="Display name" htmlFor="displayName">
        <Input
          id="displayName"
          type="text"
          required
          value={fields.displayName}
          onChange={(e) => setters.setDisplayName(e.target.value)}
          disabled={disabled}
        />
      </Field>
      {/* Required; useProfileForm checks what it renders to, so blank Markdown counts
          as empty. */}
      <Field label="Bio">
        <MarkdownEditor ariaLabel="Bio" value={fields.bio} onChange={setters.setBio} disabled={disabled} />
      </Field>

      <Field
        label={
          <>
            Keywords <span className="text-muted-foreground">(comma-separated)</span>
          </>
        }
        htmlFor="keywords"
      >
        <Input
          id="keywords"
          type="text"
          value={fields.keywordsText}
          onChange={(e) => setters.setKeywordsText(e.target.value)}
          disabled={disabled}
        />
      </Field>

      <Field label="Location" htmlFor="location">
        <Input
          id="location"
          type="text"
          value={fields.location}
          onChange={(e) => setters.setLocation(e.target.value)}
          disabled={disabled}
        />
      </Field>

      <Field
        label={
          <>
            Current intention <span className="text-muted-foreground">(what are you focused on right now?)</span>
          </>
        }
      >
        <MarkdownEditor
          ariaLabel="Current intention"
          value={fields.currentIntention}
          onChange={setters.setCurrentIntention}
          disabled={disabled}
          placeholder="e.g. Building deeper listening skills in my conversations this quarter."
        />
      </Field>

      <Field label="Supplementary info">
        <MarkdownEditor
          ariaLabel="Supplementary info"
          value={fields.supplementaryInfo}
          onChange={setters.setSupplementaryInfo}
          disabled={disabled}
        />
      </Field>
    </>
  );
}
