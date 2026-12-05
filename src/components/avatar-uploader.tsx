"use client";

import { useRef, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import "react-easy-crop/react-easy-crop.css";

import { Avatar } from "@/components/avatar";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trackedFetch } from "@/lib/pending-writes";
import { readJson } from "@/lib/read-json";

const AVATAR_CLASS =
  "flex h-32 w-32 items-center justify-center overflow-hidden rounded-full bg-muted text-3xl font-semibold text-muted-foreground";

// Bounding the source once keeps the full-resolution image out of the crop UI
// and canvas, guarding mobile memory (docs/design-profile-pictures.md).
const MAX_SOURCE_DIMENSION = 1600;
// Master size stored; the server re-encodes to the same dimension.
const OUTPUT_DIMENSION = 1024;

const getContext = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d context unavailable");
  return ctx;
};

// Decodes with EXIF orientation and redraws at MAX_SOURCE_DIMENSION. The
// caller revokes the returned object URL.
const boundSource = async (file: File): Promise<string> => {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SOURCE_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  getContext(canvas).drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  // The final crop is cut from this image, so its quality only needs to sit
  // above the final encode's 0.88.
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.92));
  if (!blob) throw new Error("could not process image");
  return URL.createObjectURL(blob);
};

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image load failed"));
    img.src = src;
  });

// Null unless the browser produced the requested type: canvas.toBlob silently
// substitutes PNG for a type it can't encode.
const encodeCanvas = (canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob((blob) => resolve(blob?.type === type ? blob : null), type, quality));

// Draws the crop (`area`, in the bounded source's pixels) into a square
// OUTPUT_DIMENSION canvas. WebP, or JPEG where the browser can't encode WebP: a
// 1024² PNG is several MB and would fail the upload cap. The server re-encodes
// to WebP either way.
const cropToUpload = async (src: string, area: Area): Promise<Blob> => {
  const img = await loadImage(src);
  const canvas = document.createElement("canvas");
  canvas.width = OUTPUT_DIMENSION;
  canvas.height = OUTPUT_DIMENSION;
  getContext(canvas).drawImage(img, area.x, area.y, area.width, area.height, 0, 0, OUTPUT_DIMENSION, OUTPUT_DIMENSION);

  const blob = (await encodeCanvas(canvas, "image/webp", 0.88)) ?? (await encodeCanvas(canvas, "image/jpeg", 0.85));
  if (!blob) throw new Error("We couldn't process that photo. Please try another image.");
  return blob;
};

type Status = { kind: "idle" } | { kind: "busy" } | { kind: "error"; message: string };

const tryAgain = (doing: string) =>
  `Something went wrong ${doing} your photo. Try once more — if it keeps failing, please let us know with the Give Feedback link in the menu.`;

// Confirming a crop uploads immediately, independent of the profile form's Save.
export function AvatarUploader({ name, initialUrl }: { name: string | null; initialUrl: string | null }) {
  const [url, setUrl] = useState(initialUrl);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const busy = status.kind === "busy";

  const closeCropper = () => {
    setCropSrc((src) => {
      if (src) URL.revokeObjectURL(src);
      return null;
    });
  };

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset so picking the same file again still fires onChange.
    event.target.value = "";
    if (!file) return;

    setStatus({ kind: "idle" });
    try {
      const bounded = await boundSource(file);
      setCrop({ x: 0, y: 0 });
      setZoom(1);
      setArea(null);
      setCropSrc(bounded);
    } catch {
      setStatus({ kind: "error", message: "We couldn't read that image. Please try a JPEG or PNG." });
    }
  };

  const handleSave = async () => {
    if (!cropSrc || !area) return;
    setStatus({ kind: "busy" });
    try {
      const blob = await cropToUpload(cropSrc, area);
      const form = new FormData();
      const ext = blob.type === "image/webp" ? "webp" : "jpg";
      form.append("file", blob, `avatar.${ext}`);

      const res = await trackedFetch("/api/me/avatar", { method: "POST", body: form, credentials: "include" });
      const { avatarUrl } = (await readJson(res, tryAgain("saving"))) as { avatarUrl: string };

      setUrl(avatarUrl);
      setStatus({ kind: "idle" });
      closeCropper();
    } catch (err) {
      setStatus({ kind: "error", message: err instanceof Error ? err.message : tryAgain("saving") });
    }
  };

  const handleRemove = async () => {
    setStatus({ kind: "busy" });
    try {
      const res = await trackedFetch("/api/me/avatar", { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error(tryAgain("removing"));
      setUrl(null);
      setStatus({ kind: "idle" });
    } catch (err) {
      setStatus({ kind: "error", message: err instanceof Error ? err.message : tryAgain("removing") });
    }
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <Avatar name={name} url={url} sizes="128px" priority className={AVATAR_CLASS} />

      <div className="flex gap-2">
        <Button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy}>
          {url ? "Change photo" : "Upload photo"}
        </Button>
        {url && (
          <Button type="button" variant="ghost" onClick={handleRemove} disabled={busy}>
            Remove
          </Button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleFile}
      />

      <ErrorText>{status.kind === "error" && !cropSrc && status.message}</ErrorText>

      <Dialog
        open={cropSrc !== null}
        onOpenChange={(open) => {
          if (!open) closeCropper();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Position your photo</DialogTitle>
          </DialogHeader>

          {cropSrc && (
            <>
              <div className="relative h-72 w-full overflow-hidden rounded bg-muted">
                <Cropper
                  image={cropSrc}
                  crop={crop}
                  zoom={zoom}
                  aspect={1}
                  cropShape="round"
                  showGrid={false}
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onCropComplete={(_area, areaPixels) => setArea(areaPixels)}
                />
              </div>
              <label className="flex items-center gap-3 text-sm">
                Zoom
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.01}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="flex-1"
                  aria-label="Zoom"
                />
              </label>
              <ErrorText>{status.kind === "error" && status.message}</ErrorText>
            </>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={closeCropper} disabled={busy}>
              Cancel
            </Button>
            <Button type="button" onClick={handleSave} disabled={busy || !area}>
              {busy ? "Saving…" : "Save photo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
