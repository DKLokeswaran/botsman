import { ALERT_TEXT_LIMITS, type Approval } from "@botsman/protocol";
import { describe, expect, it } from "vitest";
import { alertText, approvalText, replyFailureText, routineFailureText } from "../../src/alerts/alert-text.ts";

const approval = { description: "Delete 3 files in ~/Downloads", memoryEdit: null } as Approval;

describe("alert text", () => {
  it("names the bot that asks, and the routine when a routine run asks", () => {
    expect(approvalText(approval, { bot: "Scout", routine: undefined })).toEqual({ title: "Scout needs your approval", body: "Delete 3 files in ~/Downloads" });
    expect(approvalText(approval, { bot: "Scout", routine: "Morning briefing" }).title).toBe("Morning briefing (Scout) needs your approval");
  });

  it("says a memory edit is one", () => {
    const edit = { description: "Edit MEMORY.md", memoryEdit: {} } as Approval;
    expect(approvalText(edit, { bot: "Scout", routine: undefined })).toEqual({ title: "Scout wants to change its memory", body: "Edit MEMORY.md" });
  });

  it("gives a failed reply's detail, or its reason when there is none", () => {
    expect(replyFailureText("Scout", { reason: "error", detail: "Rate limit reached" })).toEqual({ title: "Scout couldn't reply", body: "Rate limit reached" });
    expect(replyFailureText("Scout", { reason: "error", detail: null }).body).toBe("error");
  });

  it("titles a routine's failure with the routine, and puts a result on one line without its markdown marks", () => {
    expect(routineFailureText("Morning briefing", "The run ended without an answer.")).toEqual({ title: "Morning briefing failed", body: "The run ended without an answer." });
    expect(alertText("Morning briefing", "# Today\n\n- Two meetings\n- Rent due").body).toBe("Today Two meetings Rent due");
  });

  it("cuts long text to the protocol's limits", () => {
    const text = alertText("r".repeat(200), "word ".repeat(100));
    expect(text.title).toHaveLength(ALERT_TEXT_LIMITS.title);
    expect(text.body.length).toBeLessThanOrEqual(ALERT_TEXT_LIMITS.body);
    expect(text.body.endsWith("…")).toBe(true);
  });

  it("does not cut a character such as an emoji in half", () => {
    const body = alertText("Morning briefing", `${"a".repeat(ALERT_TEXT_LIMITS.body - 2)}😀 and more`).body;
    expect(body).toBe(`${"a".repeat(ALERT_TEXT_LIMITS.body - 2)}…`);
    expect(body.isWellFormed()).toBe(true);
  });
});
