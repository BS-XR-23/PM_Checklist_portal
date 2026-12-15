import { describe, expect, it } from "vitest";
import type { UatCaseRow, UatDefectRow, UatReportData } from "./uat-report";
import { cleanUatNote, looksLikeUatNote, toUatNoteFacts, uatNoteFactsText, uatNoteMessages, uatNoteNeeded } from "./uat-note-ai";

const c = (status: string, code: string, title = `Case ${code}`): UatCaseRow => ({ code, title, priority: "Medium", status, executedDate: null, release: "2.0" });
const d = (severity: string, status: string, code: string, title: string, fix: string | null = null): UatDefectRow => ({
  code,
  title,
  severity,
  status,
  owner: "Rafi",
  targetFixDate: fix,
  caseCode: null,
  release: "2.0",
});

const data: UatReportData = {
  projectName: "Clinic",
  scope: "Release 2.0",
  preparedBy: "Pat",
  reportDate: "2026-12-14T00:00:00.000Z",
  cases: [c("PASSED", "U1"), c("PASSED", "U2"), c("FAILED", "U3", "Pay with a new card"), c("BLOCKED", "U4", "Pay with a saved card"), c("NOT_STARTED", "U5"), c("IN_PROGRESS", "U6")],
  defects: [
    d("Low", "Fixed", "D1", "Typo on the receipt"),
    d("Critical", "Open", "D2", "Card payment fails after a decline", "2026-12-18T00:00:00.000Z"),
    d("High", "Closed", "D3", "Old crash"),
  ],
  signoffs: [{ release: "2.0", status: "Pending", date: null, feedback: null }],
};

describe("toUatNoteFacts", () => {
  it("counts cases, lists open defects worst first with fix dates, and leaves out owners and closed defects", () => {
    const f = toUatNoteFacts(data);
    expect(f.cases).toEqual({ total: 6, passed: 2, failed: 1, blocked: 1, notRun: 2, passRate: 66.7 });
    expect(f.openDefects).toEqual([
      { code: "D2", title: "Card payment fails after a decline", severity: "Critical", status: "Open", fixDue: "18 Dec 2026" },
      { code: "D1", title: "Typo on the receipt", severity: "Low", status: "Fixed", fixDue: null },
    ]);
    expect(f.blockedCases).toEqual(["U4 Pay with a saved card"]);
    expect(f.failedCases).toEqual(["U3 Pay with a new card"]);
    expect(f.signoff).toBe("2.0: Pending");
    expect(f.openBySeverity).toBe("1 Critical, 1 Low");
    expect(uatNoteFactsText(f)).not.toContain("Rafi");
    expect(uatNoteFactsText(f)).not.toContain("Old crash");
  });

  it("caps long lists and says how many more", () => {
    const many = { ...data, defects: Array.from({ length: 20 }, (_, i) => d("Medium", "Open", `D${i}`, `Bug ${i}`)) };
    const f = toUatNoteFacts(many, 15);
    expect(f.openDefects).toHaveLength(15);
    expect(uatNoteFactsText(f)).toContain("- …and 5 more");
  });

  it("knows when there's nothing to write about", () => {
    expect(uatNoteNeeded(toUatNoteFacts(data))).toBe(true);
    const clean = { ...data, cases: [c("PASSED", "U1")], defects: [d("High", "Closed", "D3", "Old crash")] };
    expect(uatNoteNeeded(toUatNoteFacts(clean))).toBe(false);
  });

  it("sends the facts after the prompt", () => {
    const msgs = uatNoteMessages(toUatNoteFacts(data));
    const [system, example, answer] = msgs;
    const user = msgs[msgs.length - 1];
    expect(msgs.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(example.content).toContain("- U7 Pay with a saved card");
    expect(answer.content).toMatch(/^Sign-off is waiting on one High defect/);
    expect(system.content).toMatch(/blockers and risks/);
    expect(user.content).toBe(
      [
        "Facts:",
        "Scope: Release 2.0",
        "Sign-off: 2.0: Pending",
        "Test cases written: 6",
        "- Passed: 2",
        "- Failed: 1",
        "- Blocked: 1",
        "- Not run yet: 2",
        "Pass rate: 66.7% of cases run",
        "Open defects: 2 (1 Critical, 1 Low), most severe first:",
        "- D2 Card payment fails after a decline. Severity: Critical. Status: Open. Fix due 18 Dec 2026.",
        "- D1 Typo on the receipt. Severity: Low. Status: Fixed.",
        "Blocked cases: 1",
        "- U4 Pay with a saved card",
        "Failed cases: 1",
        "- U3 Pay with a new card",
      ].join("\n")
    );
    // Zero counts are left out.
    const allRun = toUatNoteFacts({ ...data, cases: [c("PASSED", "U1"), c("FAILED", "U2")] });
    expect(uatNoteFactsText(allRun)).not.toMatch(/Blocked|Not run/);
  });
});

describe("cleanUatNote", () => {
  const f = toUatNoteFacts(data);

  it("keeps sentences built from the facts, including a rounded pass rate and the fix date", () => {
    const text =
      "Sign-off is waiting on one critical defect, D2: card payment fails after a decline, with a fix due on 18 Dec 2026. The pass rate is 67% so far, and 2 cases have not been run yet.";
    expect(cleanUatNote(text, f)).toBe(text);
  });

  it("drops claims that every case passed, and a severity no open defect has", () => {
    const high = toUatNoteFacts({ ...data, defects: [d("High", "Open", "E1", "Room fails to load")] });
    expect(cleanUatNote("Sign-off waits on two critical defects. All test cases have been completed. E1 blocks the room.", high)).toBe("E1 blocks the room.");
    expect(cleanUatNote("Sign-off waits on a high-severity defect, E1.", high)).toBe("Sign-off waits on a high-severity defect, E1.");
    expect(cleanUatNote("Sign-off waits on a high-severity defect, D2.", f)).toBe("");
  });

  it("drops invented numbers and dates, money, sign-off predictions, labels, markdown and repeats", () => {
    const text = [
      "## Blockers and risks",
      "**Blockers:** Sign-off is waiting on the critical payment defect D2.",
      "- A fix is due on 21 Dec 2026.",
      "We found 5 more issues in testing.",
      "The fix will cost $2,000.",
      "Sign-off is expected next week.",
      "We are on track for release.",
      "Sign-off is waiting on the critical payment defect D2.",
      "The case Pay with a saved card is blocked until then.",
    ].join("\n");
    expect(cleanUatNote(text, f)).toBe("Sign-off is waiting on the critical payment defect D2. The case Pay with a saved card is blocked until then.");
  });

  it("checks counts against the facts, in words or digits, and ignores codes like U3", () => {
    expect(cleanUatNote("Two cases have not been run yet. Three cases have not been run yet. No fix dates are provided for these issues.", f)).toBe("Two cases have not been run yet.");
    expect(cleanUatNote("D2 is open and has no fix date provided. Two cases have not been run yet.", f)).toBe("Two cases have not been run yet.");
    expect(cleanUatNote("One case is blocked. 2 cases are blocked. One critical defect is open. Two open defects remain. Ten open defects remain.", f)).toBe(
      "One case is blocked. One critical defect is open. Two open defects remain."
    );
  });

  it("drops a made-up reason for sign-off being pending", () => {
    for (const reason of [
      "Sign-off is pending as none have been recorded.",
      "Sign-off is pending as there are no recorded sign-offs for any release.",
      "Sign-off is pending as no release has been marked as signed off.",
      "Sign-off is pending as no release in scope has reached the required standards.",
    ])
      expect(cleanUatNote(`${reason} D2 is still open.`, f)).toBe("D2 is still open.");
    expect(cleanUatNote("Sign-off is waiting on the critical defect D2.", f)).toBe("Sign-off is waiting on the critical defect D2.");
  });

  it("drops a sentence that gives a case the wrong state", () => {
    // U3 "Pay with a new card" failed; U4 "Pay with a saved card" is blocked.
    expect(cleanUatNote('Until it is fixed, the case "Pay with a new card" is blocked.', f)).toBe("");
    expect(cleanUatNote('One case is blocked, "Pay with a new card," so we will run it later.', f)).toBe("");
    expect(cleanUatNote("Pay with a saved card has to be retested.", f)).toBe("");
    const both = 'Until it is fixed, the case "Pay with a saved card" is blocked and "Pay with a new card" has to be retested.';
    expect(cleanUatNote(both, f)).toBe(both);
    expect(cleanUatNote("The case U4 Pay with a saved card is blocked.", f)).toBe("The case U4 Pay with a saved card is blocked.");
  });

  it("cuts a fix-date clause when no open defect has a fix date", () => {
    expect(cleanUatNote("D-1 is still open and has a fix due date of 18 Dec 2026. We will retest it.", toUatNoteFacts({ ...data, defects: [d("High", "Open", "D-1", "Layout")] }))).toBe(
      "D-1 is still open. We will retest it."
    );
    const noDate = toUatNoteFacts({ ...data, defects: [d("High", "Open", "E1", "Room fails to load")] });
    expect(cleanUatNote("Sign-off is waiting on one High defect, E1: room fails to load, and a fix is due as soon as possible.", noDate)).toBe(
      "Sign-off is waiting on one High defect, E1: room fails to load."
    );
  });

  it("drops talk of cases still to run when all have run, and a dangling connector", () => {
    const allRun = toUatNoteFacts({ ...data, cases: [c("PASSED", "U1"), c("FAILED", "U2")] });
    expect(cleanUatNote("We found 9 new issues. Additionally, the case U2 failed. The remaining cases have not been run yet.", allRun)).toBe("The case U2 failed.");
  });
});

describe("looksLikeUatNote", () => {
  it("wants the top blocker named, by code or most of its title", () => {
    const f = toUatNoteFacts(data);
    expect(looksLikeUatNote("Sign-off waits on D2, and a fix is due on 18 Dec 2026 for it.", f)).toBe(true);
    expect(looksLikeUatNote("Sign-off waits on the card payment that fails after a decline.", f)).toBe(true);
    expect(looksLikeUatNote("The case Pay with a saved card is blocked until then, we think.", f)).toBe(false);
  });

  it("accepts a paragraph and rejects a list or a fragment", () => {
    expect(looksLikeUatNote("Sign-off is waiting on one critical defect in card payments, and a fix is due on 18 Dec 2026.")).toBe(true);
    expect(looksLikeUatNote("D2, D1, U3, U4, Pay with a new card, Pay with a saved card, Typo.")).toBe(false);
    expect(looksLikeUatNote("Waiting on D2")).toBe(false);
  });
});
