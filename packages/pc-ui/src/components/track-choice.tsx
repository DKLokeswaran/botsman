import { TRACK_CHOICES, type UpdateChecker } from "@botsman/client-core";
import { useReleaseTrack } from "@botsman/client-core/react";
import { Segmented } from "./page.tsx";

// Which releases this app gets: stable only, or nightly builds too. An app with no tracks shows nothing.
export function TrackChoice({ updates }: { updates: UpdateChecker | undefined }) {
  const choice = useReleaseTrack(updates);
  if (choice === undefined) return null;
  return (
    <div className="flex flex-col gap-2">
      <Segmented label="Release track" options={TRACK_CHOICES} value={choice.track} onChange={choice.choose} disabled={choice.disabled} />
      <p className="text-xs text-muted-foreground">{choice.hint}</p>
    </div>
  );
}
