import { describe, expect, it } from "vitest";
import { LESSON_TAGS, MAX_LESSON_LENGTH, canViewLessons, matchesLesson, parseLesson, similarity, suggestLessons, type LessonProject } from "./lessons-core";
import { subjectFromOldRole as asRole } from "@/lib/access-core";

const project = (id: string, p: Partial<LessonProject> = {}): LessonProject => ({ id, clientId: null, projectType: null, practiceArea: null, technology: null, ...p });
const lesson = (id: string, p: LessonProject, day = 1) => ({ id, project: p, createdAt: new Date(2026, 0, day) });

describe("canViewLessons", () => {
  it("is for those who run or oversee projects", () => {
    expect((["ADMIN", "TPM", "PROGRAM_MANAGER", "PM"] as const).map((r) => asRole(r)).every(canViewLessons)).toBe(true);
    expect((["TEAM_MEMBER", "CLIENT", "LIMITED"] as const).map((r) => asRole(r)).some(canViewLessons)).toBe(false);
  });
});

describe("parseLesson", () => {
  it("trims, keeps known tags once and in order, and defaults to not internal", () => {
    expect(parseLesson({ text: "  a  ", tags: ["TEAM", "ESTIMATION", "TEAM", "x"], internal: "yes" as unknown as boolean })).toEqual({ text: "a", tags: ["ESTIMATION", "TEAM"], internal: false });
  });
  it("refuses an empty, untagged or overlong lesson", () => {
    expect(() => parseLesson({ text: " ", tags: ["TEAM"], internal: false })).toThrow("Write the lesson");
    expect(() => parseLesson({ text: "a", tags: ["x"], internal: false })).toThrow("at least one tag");
    expect(() => parseLesson({ text: "a".repeat(MAX_LESSON_LENGTH + 1), tags: ["TEAM"], internal: false })).toThrow("2,000");
  });
});

describe("matchesLesson", () => {
  const l = { text: "Store review took weeks", tags: ["PROCESS"], projectName: "Dive", clientName: "Acme", projectType: "VR", technology: "Unity" };
  const f = { q: "", tag: "", type: "" };
  it("finds every word in the lesson or its project", () => {
    expect(matchesLesson(l, { ...f, q: "unity STORE" })).toBe(true);
    expect(matchesLesson(l, { ...f, q: "store unreal" })).toBe(false);
    expect(matchesLesson(l, { ...f, q: "acme" })).toBe(true);
    expect(matchesLesson({ ...l, clientName: null }, { ...f, q: "acme" })).toBe(false);
  });
  it("filters by tag, no tag and project type", () => {
    expect(matchesLesson(l, { ...f, tag: "PROCESS", type: "VR" })).toBe(true);
    expect(matchesLesson(l, { ...f, tag: "TEAM" })).toBe(false);
    expect(matchesLesson(l, { ...f, tag: "NONE" })).toBe(false);
    expect(matchesLesson({ ...l, tags: [] }, { ...f, tag: "NONE" })).toBe(true);
    expect(matchesLesson(l, { ...f, type: "AR" })).toBe(false);
  });
  it("covers every tag the form offers", () => {
    expect(LESSON_TAGS.every((t) => matchesLesson({ ...l, tags: [t] }, { ...f, tag: t }))).toBe(true);
  });
});

describe("similarity", () => {
  it("says why, and nothing matches on what's missing", () => {
    expect(similarity(project("a"), project("b"))).toEqual({ score: 0, why: [] });
    const r = similarity(project("a", { clientId: "c", projectType: "VR", technology: "Unity, Meta Quest 3" }), project("b", { clientId: "c", projectType: "VR", technology: "unity 2022" }));
    expect(r.why).toEqual(["same client", "VR project", "uses unity"]);
  });
  it("isn't fooled by common words or a practice area alone", () => {
    expect(similarity(project("a", { technology: "Web app and API" }), project("b", { technology: "Mobile app and SDK" })).score).toBe(0);
    expect(similarity(project("a", { practiceArea: "XR" }), project("b", { practiceArea: "xr " })).score).toBe(1);
  });
});

describe("suggestLessons", () => {
  const me = project("me", { clientId: "c", projectType: "VR" });
  it("puts the most alike first, then the newest", () => {
    const vr = project("vr", { projectType: "VR" });
    const got = suggestLessons(me, [lesson("old", vr, 1), lesson("new", vr, 9), lesson("client", project("cl", { clientId: "c" }), 1), lesson("none", project("x", { projectType: "AR" }))], 5);
    expect(got.map((g) => g.lesson.id)).toEqual(["client", "new", "old"]);
  });
  it("takes at most two from one project, and none from its own", () => {
    const vr = project("vr", { projectType: "VR" });
    const got = suggestLessons(me, [1, 2, 3, 4].map((d) => lesson(`l${d}`, vr, d)).concat(lesson("own", me, 9)), 3);
    expect(got.map((g) => g.lesson.id)).toEqual(["l4", "l3"]);
  });
});
