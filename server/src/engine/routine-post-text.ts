import { shorten } from "../shorten.ts";
import type { RoutineResultPost } from "./types.ts";

// The most of a failed run's error that goes into the bot's context.
const ERROR_LIMIT = 500;

// A run's post as the bot reads it: the whole result, or the start of the error with the run's ids. When the error is
// cut, it says how to read the rest. The apps show the owner the whole error.
export function postText(post: RoutineResultPost): string {
  if (!post.failed) return `Result of your routine "${post.name}":\n\n${post.text}`;
  const failure = `Your routine "${post.name}" failed (routine_id ${post.routineId}, run_id ${post.runId}):\n\n${shorten(post.text, ERROR_LIMIT)}`;
  if (post.text.length <= ERROR_LIMIT) return failure;
  return `${failure}\n\nThis error is cut short. To read all of it, use the routines tool's runs action with that routine_id and run_id.`;
}
