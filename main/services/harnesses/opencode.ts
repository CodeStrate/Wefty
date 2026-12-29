import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { promisify } from "util";

import type {
  MemorySummary,
  SessionSummary,
  TranscriptDecision,
  TranscriptEntry,
} from "../../shared/types.js";
import { readMarkdownMemory } from "../memory-files.js";
import { findExecutable, HOME, OPENCODE_CONFIG_DIR, OPENCODE_DATA_DIR } from "../platform.js";
import {
  describeTool,
  isRecord,
  parseJson,
  parseTimestamp,
  pathExists,
  querySqlite,
  readDirSafe,
  shellQuote,
  str,
  toolResultText,
  truncate,
  truncateMiddle,
} from "../util.js";
import { answerDecision, readDecisions } from "./decisions.js";
import { TranscriptLimits } from "../../shared/limits.js";

export { OPENCODE_CONFIG_DIR };

const execFileAsync = promisify(execFile);
const SAFE_SESSION_ID = /^[A-Za-z0-9_-]+$/;

/** The opencode CLI, wherever its installers put it; null if it isn't installed. */
function opencodeCli(): string | null {
  return findExecutable("opencode", [
    path.join(HOME, ".opencode", "bin"), // install script
    "/opt/homebrew/bin", // Homebrew on Apple Silicon
    "/usr/local/bin", // Homebrew on Intel, most Linux packages
    path.join(HOME, ".local", "bin"),
    path.join(HOME, ".bun", "bin"),
    path.join(process.env.APPDATA ?? path.join(HOME, "AppData", "Roaming"), "npm"), // npm on Windows
  ]);
}

/** Why an Opencode session can't be moved to the Trash from Wefty, or undefined if it can. */
export function opencodeTrashBlocked(session: SessionSummary): string | undefined {
  // Older opencode spreads one session over many shared folders: leave those to opencode.
  if (session.sourcePath !== OPENCODE_V2_DB) return "Update opencode to delete its sessions here";
  return opencodeCli() ? undefined : "Install the opencode CLI to delete sessions here";
}

/** Runs the opencode CLI and returns what it printed. */
async function runOpencode(args: string[]): Promise<string> {
  const cli = opencodeCli();
  if (!cli) throw new Error("The opencode CLI isn't installed");
  const { stdout } = await execFileAsync(cli, args, {
    maxBuffer: 256 * 1024 * 1024,
    timeout: 60_000,
    // npm installs opencode on Windows as a .cmd script, which only runs through a shell.
    // Safe here: every argument is a fixed word or a validated session id.
    shell: cli.endsWith(".cmd"),
    windowsHide: true,
  });
  return stdout;
}

/** The whole session as JSON, in the form `opencode session import` reads back. */
export async function exportOpencodeSession(id: string): Promise<string> {
  if (!SAFE_SESSION_ID.test(id)) throw new Error(`Invalid session id: ${id}`);
  const json = (await runOpencode(["session", "export", id])).trim();
  JSON.parse(json); // Throws on broken JSON: never delete a session without a backup that actually parses.
  return json;
}

/** Deletes the session (and its subagent sessions) through opencode, which owns the database. */
export async function deleteOpencodeSession(id: string): Promise<void> {
  if (!SAFE_SESSION_ID.test(id)) throw new Error(`Invalid session id: ${id}`);
  await runOpencode(["session", "delete", id]);
}

export const OPENCODE_V2_DB = path.join(OPENCODE_DATA_DIR, "opencode.db");

// Top-level, unarchived sessions; subagents have a parent_id.
const DB_LIST_SQL = `select s.id, s.title, s.directory, s.model,
  s.time_created as created, s.time_updated as updated,
  (select count(*) from session_message m
    where m.session_id = s.id and m.type in ('user', 'assistant')) as messages,
  (select json_extract(m.data, '$.text') from session_message m
    where m.session_id = s.id and m.type = 'user' order by m.seq limit 1) as firstPrompt
from session_v2 s
where s.parent_id is null and s.time_archived is null`;

async function scanOpencodeV2Db(): Promise<SessionSummary[]> {
  if (!(await pathExists(OPENCODE_V2_DB))) return [];
  const rows = await querySqlite(OPENCODE_V2_DB, DB_LIST_SQL);
  return rows.flatMap((row): SessionSummary[] => {
    const id = str(row.id);
    const messageCount = Number(row.messages) || 0;
    if (!id || messageCount === 0) return [];
    let model: string | null = null;
    const parsed = parseJson(row.model);
    if (isRecord(parsed) && str(parsed.id)) {
      model = str(parsed.providerID) ? `${parsed.providerID}/${parsed.id}` : str(parsed.id);
    }
    const updatedAt = parseTimestamp(row.updated) || parseTimestamp(row.created);
    return [
      {
        id: `opencode:${id}`,
        kind: "session",
        harness: "opencode",
        nativeId: id,
        title: str(row.title) ?? "Untitled session",
        firstPrompt: truncate(str(row.firstPrompt) ?? "", 400),
        cwd: str(row.directory),
        startedAt: parseTimestamp(row.created) || updatedAt,
        updatedAt,
        messageCount,
        gitBranch: null,
        model,
        filesTouched: [],
        // The reader uses this to tell database sessions from storage/ ones.
        sourcePath: OPENCODE_V2_DB,
        resumeCommand: `opencode --session ${id}`,
      },
    ];
  });
}

/** For opencode v1 */
export function opencodeStorageDir(): string {
  return path.join(OPENCODE_DATA_DIR, "storage");
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = parseJson(await fs.promises.readFile(file, "utf8"));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function scanOpencode(): Promise<{
  sessions: SessionSummary[];
  memories: MemorySummary[];
}> {
  const storage = opencodeStorageDir();
  const sessionRoot = path.join(storage, "session");
  const sessions: SessionSummary[] = [];

  for (const project of await readDirSafe(sessionRoot)) {
    if (!project.isDirectory()) continue;
    for (const entry of await readDirSafe(path.join(sessionRoot, project.name))) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const info = await readJson(path.join(sessionRoot, project.name, entry.name));
      const id = info ? str(info.id) : null;
      if (!info || !id || str(info.parentID)) continue;
      const messageCount = (await readDirSafe(path.join(storage, "message", id))).length;
      if (messageCount === 0) continue;
      const time = isRecord(info.time) ? info.time : {};
      const cwd = str(info.directory);
      const updatedAt = parseTimestamp(time.updated) || parseTimestamp(time.created);
      sessions.push({
        id: `opencode:${id}`,
        kind: "session",
        harness: "opencode",
        nativeId: id,
        title: str(info.title) ?? "Untitled session",
        firstPrompt: "",
        cwd,
        startedAt: parseTimestamp(time.created) || updatedAt,
        updatedAt,
        messageCount,
        gitBranch: null,
        model: null,
        filesTouched: [],
        sourcePath: path.join(sessionRoot, project.name, entry.name),
        resumeCommand: cwd
          ? `cd ${shellQuote(cwd)} && opencode --session ${id}`
          : `opencode --session ${id}`,
      });
    }
  }

  const memories: MemorySummary[] = [];
  const globalAgents = await readMarkdownMemory(path.join(OPENCODE_CONFIG_DIR, "AGENTS.md"), {
    harnesses: ["opencode"],
    memoryType: "instructions",
    scope: "global",
    cwd: null,
    title: "AGENTS.md (opencode global)",
  });
  if (globalAgents) memories.push(globalAgents);

  const fromV2Db = await scanOpencodeV2Db().catch(() => []);
  const seenSessions = new Set(fromV2Db.map((session) => session.nativeId));
  const mergedSessions: SessionSummary[] = [
    ...fromV2Db,
    ...sessions.filter((session) => !seenSessions.has(session.nativeId)),
  ];

  return { sessions: mergedSessions, memories };
}

/**
 * The question tool: input [{ question, header, options: [{ label, description }], multiple }], and
 * metadata.answers holding, per question, the labels you picked (or what you typed).
 */
function readOpencodeDecisions(state: Record<string, unknown>): TranscriptDecision[] | undefined {
  const input = isRecord(state.input) ? state.input : {};
  const decisions = readDecisions(input.questions, (item) => ({
    ...item,
    multiSelect: item.multiple,
  }));
  const metadata = isRecord(state.metadata) ? state.metadata : {};
  const answers = Array.isArray(metadata.answers) ? metadata.answers : [];
  decisions?.forEach((decision, index) => {
    const raw: unknown = answers[index];
    const picked = (Array.isArray(raw) ? raw : []).flatMap((value) => str(value) ?? []);
    if (picked.length > 0) answerDecision(decision, picked.join(", "), picked);
  });
  return decisions;
}

async function readOpencodeV2Db(
  session: SessionSummary,
  limits: TranscriptLimits,
): Promise<TranscriptEntry[]> {
  const sqlQuery = `select m.id as message, m.type as role, m.data as messageData, p.type as type, p.data as data
     from session_message m left join session_part p on p.message_id = m.id
     where m.session_id = ? and m.type in ('user', 'assistant')
     order by m.seq, p.ordinal`;
  const rows = await querySqlite(OPENCODE_V2_DB, sqlQuery, session.nativeId);
  const entries: TranscriptEntry[] = [];
  // When the current message was created; every entry from it gets this time.
  let messageAt: number | undefined;
  const push = (role: TranscriptEntry["role"], text: string) =>
    entries.push({
      id: String(entries.length),
      role,
      text: truncate(text.trim(), limits.entryChars),
      messageAt,
    });

  /** One assistant part: text becomes a reply, a tool call an entry with its output. */
  const addPart = (part: Record<string, unknown>) => {
    if (part.type === "text" && str(part.text)?.trim()) push("assistant", str(part.text)!);
    else if (part.type === "tool") {
      const state = isRecord(part.state) ? part.state : {};
      const metadata = isRecord(state.metadata) ? state.metadata : {};
      const exit = typeof metadata.exit === "number" ? metadata.exit : 0;
      // A failed tool's error is { type, message }.
      const error = isRecord(state.error) ? str(state.error.message) : str(state.error);
      const output = toolResultText(state.content) || error || "";
      const toolName = str(part.name) ?? "Tool";
      entries.push({
        id: String(entries.length),
        role: "tool",
        toolName,
        text: describeTool(state.input, session.cwd),
        result: output ? truncateMiddle(output, limits.resultChars) : undefined,
        // A failed command still reports status "completed"; only the exit code shows it.
        isError: state.status === "error" || exit !== 0,
        messageAt,
        decisions: toolName === "question" ? readOpencodeDecisions(state) : undefined,
      });
    }
    // "reasoning" parts are the model's private thinking, like Claude's: not shown.
  };

  // The join gives one row per part, so a message spans several rows; act once per message.
  let current = "";
  let inline = false;
  for (const row of rows) {
    const id = str(row.message) ?? "";
    if (id !== current) {
      // A new message, its own data repeats on each of its rows so reading it once here.
      current = id;
      const data = parseJson(row.messageData);
      const message = isRecord(data) ? data : {};
      const time = isRecord(message.time) ? message.time : {};
      messageAt = parseTimestamp(time.created) || undefined;
      if (row.role === "user") {
        // A prompt's text is on the message itself.
        const text = str(message.text)?.trim();
        if (text) push("user", text);
      } else {
        // Live sessions keep parts in session_part; imported ones carry them inside the message.
        const content = message.content;
        inline = Array.isArray(content) && content.length > 0;
        if (inline) for (const part of content as unknown[]) if (isRecord(part)) addPart(part);
      }
    }
    if (row.role === "user" || inline) continue;
    const part = parseJson(row.data);
    if (isRecord(part)) addPart(part);
  }
  return entries;
}

export async function readOpencodeSession(
  session: SessionSummary,
  limits: TranscriptLimits,
): Promise<TranscriptEntry[]> {
  if (session.sourcePath === OPENCODE_V2_DB) return await readOpencodeV2Db(session, limits);
  const storage = opencodeStorageDir();
  const messageDir = path.join(storage, "message", session.nativeId);
  const messages: { id: string; role: string; created: number }[] = [];
  for (const entry of await readDirSafe(messageDir)) {
    const message = await readJson(path.join(messageDir, entry.name));
    const id = message ? str(message.id) : null;
    if (!message || !id) continue;
    const time = isRecord(message.time) ? message.time : {};
    messages.push({
      id,
      role: str(message.role) ?? "assistant",
      created: parseTimestamp(time.created),
    });
  }
  messages.sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));

  const entries: TranscriptEntry[] = [];
  for (const message of messages) {
    const partDir = path.join(storage, "part", message.id);
    const partFiles = (await readDirSafe(partDir)).map((entry) => entry.name).sort();
    let text = "";
    for (const name of partFiles) {
      const part = await readJson(path.join(partDir, name));
      if (!part) continue;
      if (part.type === "text" && part.synthetic !== true && typeof part.text === "string") {
        text += (text ? "\n\n" : "") + part.text;
      } else if (part.type === "tool") {
        const state = isRecord(part.state) ? part.state : {};
        const failed = state.status === "error";
        // Output on success, the error message on failure; absent while the tool is still running.
        const output = str(failed ? state.error : state.output);
        entries.push({
          id: String(entries.length),
          role: "tool",
          toolName: str(part.tool) ?? "Tool",
          text: str(state.title) ?? describeTool(state.input, session.cwd),
          result: output ? truncateMiddle(output.trim(), limits.resultChars) : undefined,
          isError: failed,
          messageAt: message.created || undefined,
          decisions: part.tool === "question" ? readOpencodeDecisions(state) : undefined,
        });
      }
    }
    if (text.trim()) {
      entries.push({
        id: String(entries.length),
        role: message.role === "user" ? "user" : "assistant",
        text: truncate(text.trim(), limits.entryChars),
        messageAt: message.created || undefined,
      });
    }
  }
  return entries;
}
