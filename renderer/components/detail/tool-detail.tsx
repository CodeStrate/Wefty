import {
  CollapsibleContent,
  CollapsibleRoot,
  CollapsibleTrigger,
  CollapsibleChevron,
  Text,
} from "@renderer/ui";
import { Wrench, ChevronRight } from "lucide-react";
import type { TranscriptEntry } from "@main/shared/types";

export function ToolGroup({ entries }: { entries: TranscriptEntry[] }) {
  const names = [...new Set(entries.map((entry) => entry.toolName ?? "Tool"))];
  const label =
    entries.length === 1
      ? `Used ${names[0]}`
      : `Used ${entries.length} tools · ${names.slice(0, 4).join(", ")}`;
  return (
    <CollapsibleRoot className="group/tool">
      <CollapsibleTrigger variant="section" className="min-w-0">
        <CollapsibleChevron />
        <Wrench className="size-3 shrink-0" />
        <span className="min-w-0 truncate">{label}</span>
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

/** A tool row component for tools only view, it shows the one tool call each
 * with its collapsible details.
 */

function ToolRow({ entry }: { entry: TranscriptEntry }) {
  return (
    <CollapsibleRoot className="group/tool">
      <CollapsibleTrigger className="flex w-full min-w-0 items-baseline gap-2 text-left">
        <ChevronRight className="size-3 shrink-0 self-center transition-transform group-data-[state=open]/tool:rotate-90" />
        <Text variant="small-strong" color="secondary" className="shrink-0">
          {entry.toolName}
        </Text>
        <Text variant="small-mono" color="tertiary" className="min-w-0 truncate" title={entry.text}>
          {entry.text}
        </Text>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {/* Tool Details. For now a tester text*/}
        <Text variant="small-mono" color="tertiary">
          {entry.result ?? "No result recorded."}
        </Text>
      </CollapsibleContent>
    </CollapsibleRoot>
  );
}
