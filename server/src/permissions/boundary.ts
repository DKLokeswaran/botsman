import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveReal } from "../bots/folder-policy.ts";
import { isInside } from "../paths.ts";

export type BoundaryCheck =
  | { readonly leaves: false }
  | { readonly leaves: true; readonly reason: string; readonly description: string; readonly command: string };

// Tools that always stay inside the boundary: shell commands run in the sandbox, the memory and notes tools reach
// only the bot's memory files and notes, and the routines tool reaches only the bot's own routines. Memory edits ask
// before this check.
const CONTAINED_TOOLS = new Set(["bash", "memory", "notes", "routines"]);
const FILE_TOOLS = new Set(["read", "write", "edit"]);

// Decides whether a tool call leaves the bot's folder. Commands are never judged: the sandbox limits what they reach.
// File tools leave when their path resolves outside the folder. Unknown tools count as leaving, so they ask.
export function checkBoundary(toolName: string, args: Record<string, unknown>, folder: string): BoundaryCheck {
  if (CONTAINED_TOOLS.has(toolName)) return { leaves: false };
  const command = visibleText(JSON.stringify(args));
  if (!FILE_TOOLS.has(toolName)) {
    return { leaves: true, reason: `The ${toolName} tool acts outside the bot's folder`, description: `Run ${toolName}`, command };
  }
  const realFolder = resolveReal(folder);
  const targets = toolTargets(args.path, folder);
  const target = targets.find((candidate) => !isInside(candidate, realFolder));
  if (target === undefined) return { leaves: false };
  return {
    leaves: true,
    reason: `The path is outside the bot's folder (${folder})`,
    description: `${capitalize(toolName)} ${target}`,
    command,
  };
}

// Characters that show as nothing or as a gap, other than a plain space. The last three are blank symbols.
const BLANK = String.raw`\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u{2800}\u{1D159}\u{13441}`;
// The blocks of right-to-left scripts, such as Hebrew and Arabic, whose letters reorder the text around them.
const RIGHT_TO_LEFT = String.raw`\u{590}-\u{8FF}\u{FB1D}-\u{FDFF}\u{FE70}-\u{FEFF}\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}`;
const MISLEADING_CHARACTERS = new RegExp(`(?! )[${BLANK}${RIGHT_TO_LEFT}]`, "gu");

// Writes blank and right-to-left characters as their codes, so a command can't look different to the owner from what
// will run.
function visibleText(text: string): string {
  return text.replace(MISLEADING_CHARACTERS, (character) => `\\u{${character.codePointAt(0)!.toString(16)}}`);
}

// Spaces Pi turns into plain spaces before using a path.
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

// Every real path a file tool might act on. Pi drops a leading `@`, expands `~` to the bot's folder (its home in the
// sandbox), turns `file://` URLs into paths, and `read` also tries other spellings of a missing file. Symlinks are
// followed to where they point.
function toolTargets(requested: unknown, folder: string): string[] {
  if (typeof requested !== "string") return [resolveReal(folder)];
  return [...new Set(spellings(resolveLikePi(requested, folder)))].map(resolveReal);
}

function resolveLikePi(requested: string, folder: string): string {
  const normalized = requested.replace(UNICODE_SPACES, " ");
  const withoutAt = normalized.startsWith("@") ? normalized.slice(1) : normalized;
  if (withoutAt === "~") return folder;
  if (withoutAt.startsWith("~/")) return path.join(folder, withoutAt.slice(2));
  return path.resolve(folder, fromFileUrl(withoutAt));
}

function fromFileUrl(candidate: string): string {
  if (!candidate.startsWith("file://")) return candidate;
  try {
    return fileURLToPath(candidate);
  } catch {
    return candidate;
  }
}

// The spellings `read` tries when a path doesn't exist.
function spellings(resolved: string): string[] {
  const nfd = resolved.normalize("NFD");
  return [resolved, resolved.replace(/ (AM|PM)\./gi, "\u202F$1."), nfd, resolved.replace(/'/g, "\u2019"), nfd.replace(/'/g, "\u2019")];
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
