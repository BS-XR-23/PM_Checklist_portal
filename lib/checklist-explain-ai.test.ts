import { describe, expect, it } from "vitest";
import {
  MAX_STEPS,
  cleanExplanation,
  explainCacheKey,
  explainFactsText,
  explainMessages,
  explainable,
  foldAcronyms,
  looksLikeExplanation,
  toExplainFacts,
  type ExplainItem,
} from "./checklist-explain-ai";

const pmPlan: ExplainItem = { type: "PM", stage: "Planning", itemText: "Prepare the Project Management Plan", qmsRefs: ["Q4"], isRecurring: false };
const closure: ExplainItem = { type: "PM", stage: "Closing", itemText: "Send the Project Closure Report", qmsRefs: ["Q41"], isRecurring: false };
const retro: ExplainItem = { type: "PM", stage: "Development", itemText: "Hold the retrospective and plan improvement tasks (minimum monthly)", qmsRefs: ["Q28", "Q29"], isRecurring: true };

describe("explainable", () => {
  it("needs a known QMS criterion", () => {
    expect(explainable(pmPlan)).toBe(true);
    expect(explainable({ qmsRefs: [] })).toBe(false);
    expect(explainable({ qmsRefs: ["Q999"] })).toBe(false);
  });
});

describe("toExplainFacts", () => {
  it("takes the criteria and the evidence they expect", () => {
    const f = toExplainFacts(pmPlan);
    expect(f.checklist).toBe("PM Checklist");
    expect(f.criteria).toEqual([{ id: "Q4", text: "Project plan document creation", evidence: "PM Plan document" }]);
  });

  it("picks the guidance steps about the item, not the ones on the same row", () => {
    // Q41's own row says "Deploy in Production after UAT sign-off…"; the step about the report is a later row.
    const steps = toExplainFacts(closure).guidance.flatMap((g) => g.steps);
    expect(steps).toEqual(["Send Project Closure Report."]);
  });

  it("prefers rare shared words and keeps at most a few steps", () => {
    const devops = toExplainFacts({ type: "DEVOPS", stage: "Source control", itemText: "Create Git repository for code AND set up asset version control (Git LFS / DAM) for large 3D files", qmsRefs: ["Q3"], isRecurring: false });
    expect(devops.guidance.flatMap((g) => g.steps)).toEqual(["Set up agile board and git repository"]);
    const sprint = toExplainFacts({ type: "PM", stage: "Development", itemText: "Hold sprint planning meeting; send SRS Sprint PDF to client", qmsRefs: ["Q19"], isRecurring: false });
    expect(sprint.guidance.flatMap((g) => g.steps).length).toBeLessThanOrEqual(MAX_STEPS);
  });

  it("says how the item counts, and the rule that can tick it", () => {
    const f = toExplainFacts(pmPlan);
    expect(f.counts).toMatch(/Completed with an owner, the actual date and a link/);
    expect(f.autoRule).toBe("PM Plan charter and methodology are complete");
    const r = toExplainFacts(retro);
    expect(r.counts).toMatch(/use Log each time/);
    expect(r.autoRule).toBeNull();
  });
});

describe("explainFactsText", () => {
  it("gives the model the item, criteria and guidance, but not the status rules", () => {
    const text = explainFactsText(toExplainFacts(pmPlan));
    expect(text).toContain("Item: Prepare the Project Management Plan");
    expect(text).toContain("Expected evidence for Q4: PM Plan document");
    expect(text).toContain("- Prepare project management plan document");
    expect(text).not.toMatch(/QMS Audit|ticks it/);
    expect(explainMessages(toExplainFacts(pmPlan))[1].content).toBe(`Facts:\n${text}`);
  });
});

describe("foldAcronyms", () => {
  it("folds a spelled-out short form back when the initials match", () => {
    expect(foldAcronyms("Build a Work Breakdown Structure (WBS) for it.")).toBe("Build a WBS for it.");
    expect(foldAcronyms("if there is no Non-Disclosure Agreement (NDA) in place")).toBe("if there is no NDA in place");
    expect(foldAcronyms("get user acceptance testing (UAT) sign-off")).toBe("get UAT sign-off");
  });

  it("leaves it when the initials don't match", () => {
    expect(foldAcronyms("the Weekly Report (CPI)")).toBe("the Weekly Report (CPI)");
  });
});

describe("cleanExplanation", () => {
  const f = toExplainFacts(pmPlan);

  it("keeps sentences grounded in the facts", () => {
    const text =
      "This item asks you to prepare the Project Management Plan, which sets out how the project will run. Keep the PM Plan document as evidence and link it on the item. Keep the planning phase short, 1-3 weeks at most.";
    expect(cleanExplanation(text, f)).toBe(text);
  });

  it("drops numbers, names and frequencies the facts don't have", () => {
    const out = cleanExplanation(
      "Prepare the plan within 10 days. Store it in Confluence for the team. Review the plan weekly. Keep the PM Plan document as evidence on the item. The plan should be short.",
      f
    );
    expect(out).toBe("Keep the PM Plan document as evidence on the item. The plan should be short.");
  });

  it("drops status talk, automatic ticks, wrong evidence, the example and greetings", () => {
    const out = cleanExplanation(
      [
        "Hi there, here is the explanation.",
        "Mark it as completed once the plan is done.",
        "If it doesn't apply, mark it Not Applicable.",
        "The portal will tick it automatically.",
        "Keep the signed contract as evidence.",
        "Agree the test devices before you start.",
        "Write the PM Plan so the team knows how the project runs.",
        "Keep the PM Plan document as evidence.",
      ].join(" "),
      f
    );
    expect(out).toBe("Write the PM Plan so the team knows how the project runs. Keep the PM Plan document as evidence.");
  });

  it("folds short forms, removes repeats and keeps at most four sentences", () => {
    const wbs = toExplainFacts({ type: "PM", stage: "Planning", itemText: "Build the WBS: Epics with IDs and estimates in tabular format, traceable to the SRS, loaded into the PM tool", qmsRefs: ["Q9", "Q10", "Q11"], isRecurring: false });
    const out = cleanExplanation(
      "Build a Work Breakdown Structure (WBS) of all Epics. Build a Work Breakdown Structure (WBS) of all Epics. Give each Epic an ID. Keep the WBS sheet as evidence. Load it into Jira. Keep it in Excel.",
      wbs
    );
    expect(out).toBe("Build a WBS of all Epics. Give each Epic an ID. Keep the WBS sheet as evidence. Load it into Jira.");
  });

  it("allows the frequency an item names", () => {
    const r = toExplainFacts(retro);
    expect(cleanExplanation("Hold the retrospective at least monthly with the team. Keep the retro notes as evidence.", r)).toBe(
      "Hold the retrospective at least monthly with the team. Keep the retro notes as evidence."
    );
  });
});

describe("looksLikeExplanation", () => {
  it("wants two sentences with something in them", () => {
    expect(looksLikeExplanation("Keep the plan.")).toBe(false);
    expect(looksLikeExplanation("This item asks you to write the PM Plan for the project. Keep the PM Plan document as evidence and link it on the item.")).toBe(true);
  });
});

describe("explainCacheKey", () => {
  it("changes with the model and the facts", () => {
    const a = explainCacheKey("m1", toExplainFacts(pmPlan));
    expect(a).toBe(explainCacheKey("m1", toExplainFacts(pmPlan)));
    expect(a).not.toBe(explainCacheKey("m2", toExplainFacts(pmPlan)));
    expect(a).not.toBe(explainCacheKey("m1", toExplainFacts(closure)));
    expect(a).toMatch(/^checklist-explain:v1:/);
  });
});
