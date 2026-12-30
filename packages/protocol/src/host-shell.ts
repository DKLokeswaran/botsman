import { bool, obj, type Static } from "@earendil-works/pi-schema";

// Whether the main bot has the `host_bash` tool, which runs commands on the server outside its sandbox.
export const HostShellSetting = obj({ on: bool() });
export type HostShellSetting = Static<typeof HostShellSetting>;
