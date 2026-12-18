import { describe, expect, it } from "vitest";
import { leadFromChangeRequest, leadFromProject, type SourceChangeRequest, type SourceProject } from "./presales-lead-source";

const project: SourceProject = { name: "Glenrich VR Campus", client: "Glenrich School", practiceArea: "XR", technology: "Unity", industry: "Education", pmPersonId: "per1" };
const cr: SourceChangeRequest = {
  crCode: "CR-003",
  title: "Arabic language pack",
  description: "Translate every scene and add RTL layouts.",
  manDaysPlanned: 12,
  billableManDays: 10,
  rate: 400,
  timelineImpact: "+2 weeks",
};

describe("leadFromChangeRequest", () => {
  it("carries over the client, practice, owner, CR context and the billable amount", () => {
    expect(leadFromChangeRequest(project, cr)).toEqual({
      name: "Glenrich VR Campus: Arabic language pack",
      client: "Glenrich School",
      description: 'Translate every scene and add RTL layouts.\n\nFrom CR-003 "Arabic language pack" on Glenrich VR Campus. Estimate: 12 man-days planned, 10 billable, at $400 a man-day. Timeline: +2 weeks',
      estimatedValue: 4_000,
      source: "EXISTING_CLIENT",
      practiceArea: "XR",
      technology: "Unity",
      industry: "Education",
      dealOwnerPersonId: "per1",
    });
  });
  it("values a CR with nothing billable yet at its planned man-days", () => {
    expect(leadFromChangeRequest(project, { ...cr, billableManDays: null }).estimatedValue).toBe(4_800);
  });
  it("leaves the value empty without a rate, and copes with a bare CR", () => {
    const lead = leadFromChangeRequest(
      { ...project, client: null, practiceArea: null, technology: null, industry: null, pmPersonId: null },
      { ...cr, description: null, manDaysPlanned: null, billableManDays: null, rate: null, timelineImpact: null }
    );
    expect(lead).toMatchObject({ estimatedValue: null, client: "", practiceArea: "", dealOwnerPersonId: "" });
    expect(lead.description).toBe('From CR-003 "Arabic language pack" on Glenrich VR Campus.');
  });
  it("shortens a very long name to 200 characters", () => {
    const name = leadFromChangeRequest(project, { ...cr, title: "x".repeat(300) }).name;
    expect(name).toHaveLength(200);
    expect(name.endsWith("…")).toBe(true);
  });
});

describe("leadFromProject", () => {
  it("is a follow-on with the closing summary as context and no value", () => {
    expect(leadFromProject(project, "  Delivered on time; client wants phase 2.  ")).toMatchObject({
      name: "Glenrich VR Campus: follow-on",
      client: "Glenrich School",
      description: "Follow-on from Glenrich VR Campus.\n\nHow it went: Delivered on time; client wants phase 2.",
      estimatedValue: null,
      source: "EXISTING_CLIENT",
      dealOwnerPersonId: "per1",
    });
    expect(leadFromProject(project, null).description).toBe("Follow-on from Glenrich VR Campus.");
  });
});
