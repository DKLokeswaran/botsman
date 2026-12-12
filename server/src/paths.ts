import path from "node:path";

// True when `inner` is `outer` or sits inside it. A name that only starts with two dots, such as `..cache`, is inside.
export function isInside(inner: string, outer: string): boolean {
  const relative = path.relative(outer, inner);
  const climbsOut = relative === ".." || relative.startsWith(`..${path.sep}`);
  return !climbsOut && !path.isAbsolute(relative);
}
