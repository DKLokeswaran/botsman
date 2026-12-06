import { applyLivePatch, expectedHashes, hashesMatch } from "@botsman/client-core";
import type { ChatEvent, ChatSnapshot, LivePatch, LiveState } from "@botsman/protocol";
import { type BotsmanClient, StreamClient } from "@botsman/server/test/test-client.ts";

// A stream connection that also follows each chat's live state, applying every patch with the apps' own function.
export class LiveStreamClient extends StreamClient {
  readonly live = new Map<string, LiveState>();

  async waitForLive(stream: string, match: (live: LiveState) => boolean, timeoutMs = 15_000): Promise<LiveState> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const live = this.live.get(stream);
      if (live && match(live)) return live;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`timed out waiting for live state on ${stream}`);
  }

  protected override followSnapshot(stream: string, snapshot: ChatSnapshot): void {
    this.live.set(stream, snapshot.live);
  }

  protected override followEvent(stream: string, event: ChatEvent): void {
    if (event.type === "live_patch") this.live.set(stream, patched(this.live.get(stream), event.patch));
  }
}

// Opens a stream connection that follows live state.
export function openLiveStream(client: BotsmanClient): Promise<LiveStreamClient> {
  return client.stream((url) => new LiveStreamClient(url));
}

// Applies a live patch with the apps' own function. A patch that fails its check fails the test.
function patched(live: LiveState | undefined, patch: LivePatch): LiveState {
  const next = live === undefined ? undefined : applyLivePatch(live, patch);
  if (next === undefined || !hashesMatch(next, expectedHashes(new Map(), patch))) throw new Error(`live patch failed its check: ${JSON.stringify(patch)}`);
  return next;
}
