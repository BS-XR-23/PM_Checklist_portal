import { describe, expect, it } from "vitest";
import { MAX_GOAL_TASKS, parseGoalAnswer, sprintGoalMessages, tidyGoal } from "./sprint-goal-ai";

const titles = ["Login with OTP", "Forgot password", "3D model viewer", "OAuth2 sign-in", "Export 10 reports"];

describe("sprintGoalMessages", () => {
  it("sends the sprint and its task titles, capped", () => {
    const [system, user] = sprintGoalMessages("Sprint 4", [" Login  with OTP ", "", "Profile"]);
    expect(system.content).toMatch(/three different options/);
    expect(user.content).toBe("Sprint: Sprint 4\nTasks:\n- Login with OTP\n- Profile");
    const many = sprintGoalMessages("S", Array.from({ length: MAX_GOAL_TASKS + 5 }, (_, i) => `Task ${i}`))[1].content;
    expect(many).toContain("- …and 5 more");
  });
});

describe("tidyGoal", () => {
  it("removes labels, quotes, markdown and the full stop", () => {
    expect(tidyGoal('**Goal:** "enable users to sign in with OTP and reset passwords."', titles)).toBe("Enable users to sign in with OTP and reset passwords");
    expect(tidyGoal("1. Deliver the 3D model viewer and OAuth2 sign-in", titles)).toBe("Deliver the 3D model viewer and OAuth2 sign-in");
  });

  it("drops numbers not in the titles, money, claims, and goals too short or too long", () => {
    expect(tidyGoal("Export 10 reports and add OTP login", titles)).toBe("Export 10 reports and add OTP login");
    expect(tidyGoal("Deliver 5 features for sign-in", titles)).toBe("");
    expect(tidyGoal("Deliver sign-in within the $500 budget", titles)).toBe("");
    expect(tidyGoal("Complete all tasks for sign-in", titles)).toBe("");
    expect(tidyGoal("Deliver sign-in by Friday", titles)).toBe("");
    expect(tidyGoal("Sign-in", titles)).toBe("");
    expect(tidyGoal("Deliver the data model, assets, objective manager, event queue, and UI", titles)).toBe("");
    expect(tidyGoal(`Deliver ${"sign-in ".repeat(18)}`, titles)).toBe("");
  });
});

describe("parseGoalAnswer", () => {
  it("keeps up to three usable, different goals", () => {
    const answer = `Sure: ${JSON.stringify({
      goals: ["Enable OTP login and password recovery", "enable OTP login and password recovery.", "Deliver 7 things", "Release the 3D model viewer", "Complete OAuth2 sign-in", "One more goal here"],
    })}`;
    expect(parseGoalAnswer(answer, titles)).toEqual(["Enable OTP login and password recovery", "Release the 3D model viewer", "Complete OAuth2 sign-in"]);
  });

  it("throws on no JSON or nothing usable", () => {
    expect(() => parseGoalAnswer("Deliver login", titles)).toThrow(/JSON/);
    expect(() => parseGoalAnswer('{"goals":["Hi","Deliver 99 things"]}', titles)).toThrow(/No usable goal/);
  });
});
