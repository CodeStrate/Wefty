import { useState } from "react";
import { AlertDialog, Dialog, Input, Text, toast } from "@renderer/ui";

import type { LibraryItem, LibrarySnapshot, ProjectSummary } from "@main/shared/types";

import { baseName, plural, shortenPath } from "../lib/format";
import { canTrash } from "../lib/harness";
import { useRenameProject, useTrashItem, useTrashProject } from "../lib/library-api";
import { getOSLabel } from "../lib/os-labels";
import { errorMessage } from "./detail/detail-parts";

/** "Trash" or "Recycle Bin", depending on the OS. */
const TRASH = getOSLabel("trash");

export type LibraryAction =
  | { kind: "rename-project"; project: ProjectSummary }
  | { kind: "trash-project"; project: ProjectSummary }
  | { kind: "trash-item"; item: LibraryItem };

interface LibraryDialogsProps {
  action: LibraryAction | null;
  library: LibrarySnapshot;
  onClose: () => void;
  /** Called after a project's files were trashed. */
  onProjectTrashed: (projectPath: string) => void;
  onItemTrashed: (id: string) => void;
}

function quoted(text: string, max = 60): string {
  return `“${text.length > max ? `${text.slice(0, max - 1)}…` : text}”`;
}

function defaultProjectName(projectPath: string, home: string): string {
  return projectPath === home ? "Home" : baseName(projectPath);
}

function RenameProjectDialog({
  project,
  home,
  onClose,
}: {
  project: ProjectSummary;
  home: string;
  onClose: () => void;
}) {
  const [name, setName] = useState(project.name);
  const rename = useRenameProject();
  const fallback = defaultProjectName(project.path, home);

  const handleConfirm = async () => {
    const trimmed = name.trim();
    try {
      await rename.mutateAsync({
        path: project.path,
        name: trimmed && trimmed !== fallback ? trimmed : null,
      });
    } catch (error) {
      toast.error(`Couldn't rename: ${errorMessage(error)}`);
      throw error;
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="small"
      title="Rename Project"
      description={shortenPath(project.path, home)}
      confirmLabel="Rename"
      onConfirm={handleConfirm}
    >
      <div className="flex flex-col gap-2">
        <Input
          aria-label="Project name"
          value={name}
          placeholder={fallback}
          autoFocus
          onFocus={(event) => event.target.select()}
          onChange={(event) => setName(event.target.value)}
        />
        <Text variant="small" color="tertiary">
          Only changes the name shown here. The folder on disk stays the same.
        </Text>
      </div>
    </Dialog>
  );
}

function TrashProjectDialog({
  project,
  library,
  onClose,
  onTrashed,
}: {
  project: ProjectSummary;
  library: LibrarySnapshot;
  onClose: () => void;
  onTrashed: (projectPath: string) => void;
}) {
  const trash = useTrashProject();
  const items = [...library.sessions, ...library.memories].filter(
    (item) => item.cwd === project.path,
  );
  const trashable = items.filter(canTrash);
  const sessions = trashable.filter((item) => item.kind === "session").length;
  const memories = trashable.length - sessions;
  const insideProject = trashable.some(
    (item) => item.kind === "memory" && item.path.startsWith(`${project.path}/`),
  );
  const skipped = items.length - trashable.length;
  const opencode = trashable.filter(
    (item) => item.kind === "session" && item.harness === "opencode",
  ).length;

  const parts = [
    `${plural(sessions, "session")} and ${plural(memories, "memory file")} will be moved to the ${TRASH}`,
  ];
  if (insideProject)
    parts[0] += ", including context files inside the project folder such as CLAUDE.md";
  parts[0] += ".";
  if (skipped > 0) parts.push(`${plural(skipped, "item")} kept in shared databases will stay.`);
  if (opencode > 0) {
    // Opencode sessions aren't files: they come back by import, not from the Trash itself.
    parts.push(
      `Opencode keeps its sessions in one database, so Wefty saves a copy of ${opencode === 1 ? "that session" : `each of the ${opencode}`} to the ${TRASH}, then deletes ${opencode === 1 ? "it" : "them"} with opencode. To bring one back, run opencode session import on its copy. Everything else you can restore from the ${TRASH}.`,
    );
  } else {
    parts.push(`You can restore everything from the ${TRASH}.`);
  }

  const handleConfirm = async () => {
    try {
      const result = await trash.mutateAsync({ path: project.path });
      // A restore hint for Opencode copies needs time to read.
      const notice = { description: result.note, duration: result.note ? 12_000 : undefined };
      if (result.failed.length > 0) {
        toast.error(
          `${plural(result.failed.length, "item")} couldn't be moved to the ${TRASH}`,
          notice,
        );
      } else {
        toast.success(`Moved ${project.name} data to the ${TRASH}`, notice);
      }
      onTrashed(project.path);
    } catch (error) {
      toast.error(`Couldn't move to the ${TRASH}: ${errorMessage(error)}`);
    }
  };

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Move ${quoted(project.name)} Data to the ${TRASH}?`}
      description={
        trashable.length > 0
          ? parts.join(" ")
          : `Nothing in this project can be moved to the ${TRASH}.`
      }
      confirmLabel={`Move to ${TRASH}`}
      confirmVariant="destructive"
      confirmDisabled={trashable.length === 0}
      onConfirm={handleConfirm}
    />
  );
}

function TrashItemDialog({
  item,
  library,
  onClose,
  onTrashed,
}: {
  item: LibraryItem;
  library: LibrarySnapshot;
  onClose: () => void;
  onTrashed: (id: string) => void;
}) {
  const trash = useTrashItem();
  const description =
    item.kind === "session" && item.harness === "opencode"
      ? `Opencode keeps all sessions in one database, so Wefty saves a copy of this one to the ${TRASH}, then deletes it with opencode. To bring it back, run opencode session import on that copy.`
      : item.kind === "session"
        ? `The session transcript will be moved to the ${TRASH} and can no longer be resumed until you restore it.`
        : `${shortenPath(item.path, library.home)} will be moved to the ${TRASH}, so agents stop reading it. You can restore it from the ${TRASH}.`;

  const handleConfirm = async () => {
    try {
      const result = await trash.mutateAsync({ id: item.id });
      toast.success(`Moved ${quoted(item.title, 40)} to the ${TRASH}`, {
        description: result.note,
        // A restore hint needs time to read.
        duration: result.note ? 12_000 : undefined,
      });
      onTrashed(item.id);
    } catch (error) {
      toast.error(`Couldn't move to the ${TRASH}: ${errorMessage(error)}`);
    }
  };

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Move ${quoted(item.title)} to the ${TRASH}?`}
      description={description}
      confirmLabel={`Move to ${TRASH}`}
      confirmVariant="destructive"
      onConfirm={handleConfirm}
    />
  );
}

export function LibraryDialogs({
  action,
  library,
  onClose,
  onProjectTrashed,
  onItemTrashed,
}: LibraryDialogsProps) {
  if (!action) return null;
  switch (action.kind) {
    case "rename-project":
      return (
        <RenameProjectDialog
          key={action.project.id}
          project={action.project}
          home={library.home}
          onClose={onClose}
        />
      );
    case "trash-project":
      return (
        <TrashProjectDialog
          key={action.project.id}
          project={action.project}
          library={library}
          onClose={onClose}
          onTrashed={onProjectTrashed}
        />
      );
    case "trash-item":
      return (
        <TrashItemDialog
          key={action.item.id}
          item={action.item}
          library={library}
          onClose={onClose}
          onTrashed={onItemTrashed}
        />
      );
  }
}
