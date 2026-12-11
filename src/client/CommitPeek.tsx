// A commit named in the chat, pressed (AnswerParts AskChip; Arun, 2026-12-10: "everything needs to be dynamic in the coding
// sessions"): what it changed, read from the agent's folder (the runner's `show`, as the Git panel's history reads it).
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { DiffFile } from "../types.js";
import { DiffView } from "./DiffView.js";
import { readRepo } from "./git-flow.js";
import { patchLines } from "./patchLines.js";

export function CommitPeek({ sid, invite, lane, commit, onClose }: { sid: string; invite: string; lane: string; commit: string; onClose: () => void }) {
  const [files, setFiles] = useState<DiffFile[] | "reading" | "none">("reading");
  useEffect(() => {
    let stale = false;
    setFiles("reading");
    void readRepo<{ files: DiffFile[] }>({ sid, invite, lane, dir: "" }, "show", `&ref=${encodeURIComponent(commit)}`).then((got) => !stale && setFiles(got?.files?.length ? got.files : "none"));
    return () => void (stale = true);
  }, [sid, invite, lane, commit]);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="commit-peek">
        <DialogHeader>
          <DialogTitle>Commit {commit.slice(0, 9)}</DialogTitle>
          <DialogDescription>{files === "reading" ? "Reading what it changed…" : files === "none" ? "This commit isn't in the folder this agent works in, or it changed no files." : `${files.length} file${files.length === 1 ? "" : "s"} changed`}</DialogDescription>
        </DialogHeader>
        {Array.isArray(files) && (
          <div className="commit-peek-files">
            {files.map((f) => (
              <DiffView key={f.path} path={f.path} status={f.status} lines={patchLines(f.patch)} defaultOpen={files.length <= 3} maxHeight={320} />
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
