"use client";

import { useState } from "react";

import { declare, putToStorage } from "~/lib/upload";
import { api } from "~/trpc/react";

/** Uploads a map's picture or GeoJSON straight to storage; resolves to its public address. */
export function useMapUpload() {
  const sign = api.customMap.upload.useMutation();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  async function upload(file: File): Promise<{ url: string }> {
    setBusy(true);
    setProgress(0);
    try {
      const declared = await declare(file);
      const signed = await sign.mutateAsync(declared);
      await putToStorage(file, signed, declared.checksum);
      setProgress(100);
      return { url: signed.fileUrl };
    } finally {
      setBusy(false);
    }
  }
  return { upload, busy, progress };
}
