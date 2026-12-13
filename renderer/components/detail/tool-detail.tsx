import {
  CollapsibleContent,
  CollapsibleRoot,
  CollapsibleTrigger,
  CollapsibleChevron,
  Text,
  cn,
} from "@renderer/ui";
import { Wrench } from "lucide-react";
import type { TranscriptEntry } from "@main/shared/types";

const LONG_SUMMARY = 80;

export function ToolGroup({ entries }: { entries: TranscriptEntry[] }) {
  const names = [...new Set(entries.map((entry) => entry.toolName ?? "Tool"))];
  const label =
    entries.length === 1
      ? `Used ${names[0]}`
      : `Used ${entries.length} tools · ${names.slice(0, 4).join(", ")}`;
  const failed = entries.filter((entry) => entry.isError).length;
  return (
    <CollapsibleRoot>
      <CollapsibleTrigger variant="section" className="min-w-0">
        <CollapsibleChevron />
        <Wrench className="size-3 shrink-0" />
        <span className="min-w-0 truncate">{label}</span>
        {failed > 0 ? <span className="shrink-0 text-destructive">· {failed} failed</span> : null}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-1.5 flex flex-col gap-1 rounded-lg bg-well px-3 py-2">
          {entries.map((entry) => (
            <ToolRow key={entry.id} entry={entry} />
          ))}
        </div>
      </CollapsibleContent>
    </CollapsibleRoot>
  );
}

/** A tool row component, it shows the one tool call each
 * with its collapsible details.
 */
function ToolRow({ entry }: { entry: TranscriptEntry }) {
  return (
    <CollapsibleRoot>
      <CollapsibleTrigger className="flex w-full min-w-0 items-baseline gap-2 text-left">
        <CollapsibleChevron className="self-center" />
        <Text variant="small-strong" color="secondary" className="shrink-0">
          {entry.toolName}
        </Text>
        <Text variant="small-mono" color="tertiary" className="min-w-0 truncate" title={entry.text}>
          {entry.text}
        </Text>
        {entry.isError ? (
          <Text variant="small" className="ml-auto shrink-0 text-destructive">
            Failed
          </Text>
        ) : null}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ToolDetail entry={entry} />
      </CollapsibleContent>
    </CollapsibleRoot>
  );
}

function ToolDetail({ entry }: { entry: TranscriptEntry }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 pt-1 pb-2 pl-5">
      {entry.text.length > LONG_SUMMARY ? (
        <Text
          variant="small-mono"
          color="secondary"
          className="whitespace-pre-wrap wrap-break-word"
        >
          {entry.text}
        </Text>
      ) : null}
      {entry.result ? (
        <Text
          as="pre"
          variant="small-mono"
          color="secondary"
          className={cn(
            "max-h-64 overflow-auto rounded-md border border-separator px-2 py-1.5 whitespace-pre-wrap wrap-break-word",
            entry.isError && "text-destructive",
          )}
        >
          {entry.result}
        </Text>
      ) : (
        <Text variant="small" color="tertiary">
          No result recorded.
        </Text>
      )}
    </div>
  );
}
