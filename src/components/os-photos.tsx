"use client";

import { addOsPhoto, deleteOsPhoto } from "@/lib/actions/orders";
import { PHOTO_KINDS } from "@/lib/constants";
import { Button, Field, Select } from "./ui";
import { useState } from "react";

function compress(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 1280;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(url);
          resolve(blob || file);
        },
        "image/jpeg",
        0.72
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Não foi possível ler a imagem."));
    };
    img.src = url;
  });
}

export function OsPhotos({
  workOrderId,
  photos,
}: {
  workOrderId: string;
  photos: { id: string; kind: string }[];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return (
    <div className="space-y-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
        Fotos da OS
      </p>
      {photos.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((p) => (
            <figure key={p.id} className="overflow-hidden rounded-xl border border-line bg-sidebar">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/os-foto/${p.id}`} alt="" className="h-32 w-full object-cover" />
              <figcaption className="flex items-center justify-between px-2 py-1.5 text-[11px]">
                <span>{PHOTO_KINDS[p.kind as keyof typeof PHOTO_KINDS] || p.kind}</span>
                <form action={deleteOsPhoto.bind(null, p.id)}>
                  <button className="text-danger hover:underline">excluir</button>
                </form>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      <form
        className="grid gap-3 sm:grid-cols-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const input = form.elements.namedItem("file") as HTMLInputElement;
          const file = input.files?.[0];
          if (!file) return;
          setBusy(true);
          try {
            const blob = await compress(file);
            const fd = new FormData();
            fd.set("workOrderId", workOrderId);
            fd.set("kind", (form.elements.namedItem("kind") as HTMLSelectElement).value);
            fd.set("file", new File([blob], "foto.jpg", { type: "image/jpeg" }));
            const result = await addOsPhoto(fd);
            if (!result.ok) { setError(result.error); return; }
            setError("");
            form.reset();
          } catch {
            setError("Não foi possível ler essa imagem. Envie uma foto JPG ou PNG.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Tipo">
          <Select name="kind" defaultValue="ENTRADA">
            {Object.entries(PHOTO_KINDS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Foto">
          <input
            name="file"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            capture="environment"
            required
            className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-brass file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white"
          />
        </Field>
        <div className="flex items-end">
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Enviando…" : "Adicionar foto"}
          </Button>
        </div>
      </form>
      {error && <p className="text-sm text-danger">{error}</p>}
      <p className="text-xs text-muted">Use a câmera do celular. As fotos ficam só na oficina, o cliente não vê.</p>
    </div>
  );
}
