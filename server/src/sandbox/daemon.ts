import { localDaemon } from "@earendil-works/pi-env";
import { programPath } from "../release/product.ts";

// The `pi-env` program that runs a bot's tools: the installed server's own copy, or the package's in a checkout.
export function daemonProgram(): string {
  return programPath("sandbox", "pi-env") ?? localDaemon();
}
