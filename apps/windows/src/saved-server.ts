import { browserStorage, savedServerIn } from "@botsman/pc-ui";

// The server address from last time. It is not a secret, so it stays in the window's own storage.
export const savedServer = savedServerIn(browserStorage);
