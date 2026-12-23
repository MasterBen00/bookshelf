"use client";

import { Archive, ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { parseShelfBackup, type ShelfBackup } from "@/lib/shelf-backup";
import { addHighlights, getAllHighlights } from "@/lib/reading-log";
import { readShelfBackup, restoreShelfBackup } from "@/lib/shelf";

export function ShelfBackupDialog({ busy, onRestored }: { busy: boolean; onRestored: (backup: ShelfBackup) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [preview, setPreview] = useState<ShelfBackup>();
  const [error, setError] = useState("");

  function changeOpen(next: boolean) {
    if (working) return;
    setOpen(next);
    setPreview(undefined);
    setError("");
  }

  async function exportBackup() {
    setWorking(true);
    setError("");
    try {
      const backup: ShelfBackup = { ...await readShelfBackup(), highlights: await getAllHighlights() };
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "bookshelf-" + new Date().toISOString().slice(0, 10) + ".json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("Your shelf backup couldn’t be downloaded.");
    } finally {
      setWorking(false);
    }
  }

  async function chooseBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setWorking(true);
    setPreview(undefined);
    setError("");
    try {
      setPreview(parseShelfBackup(await file.text()));
    } catch {
      setError("Choose a valid Bookshelf JSON backup.");
    } finally {
      setWorking(false);
    }
  }

  async function restore() {
    if (!preview) return;
    setWorking(true);
    setError("");
    try {
      await addHighlights(preview.highlights ?? []);
      await restoreShelfBackup(preview);
      onRestored(preview);
      setPreview(undefined);
      setOpen(false);
      toast.success("Shelf backup restored");
    } catch {
      setError("The backup couldn’t be restored. Your shelf was kept.");
    } finally {
      setWorking(false);
    }
  }

  const finished = preview?.reading.filter(({ status }) => status === "finished").length ?? 0;
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button className="shelf-backup-trigger" variant="outline" disabled={busy}><Archive /> Backup &amp; restore</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Shelf backup</DialogTitle>
          <DialogDescription>Move saved books, reading progress, finished books, bookmarks, and highlights between devices. Download EPUBs separately on each device.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={working} onClick={exportBackup}><ArrowDownToLine /> Download backup</Button>
          <Button variant="outline" disabled={working} onClick={() => fileInput.current?.click()}><ArrowUpFromLine /> Choose backup</Button>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={chooseBackup} />
        </div>
        {error && <p className="text-sm" role="alert">{error}</p>}
        {preview && (
          <section className="grid gap-3 border-t pt-3" aria-label="Backup preview">
            <p className="text-sm" role="status">
              {preview.saved.length} saved · {preview.reading.length - finished} reading · {finished} finished · {preview.bookmarks.length} bookmarks{preview.highlights ? ` · ${preview.highlights.length} highlights` : ""}
            </p>
            <p className="text-sm text-muted-foreground">Adds missing entries and applies newer reading and finish history. Existing EPUBs, saved books, bookmarks, and highlights are kept.</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={working} onClick={restore}>Restore backup</Button>
              <Button variant="outline" disabled={working} onClick={() => setPreview(undefined)}>Clear preview</Button>
            </div>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
