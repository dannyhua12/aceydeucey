import { describe, expect, it } from "vitest";
import {
  createRoomSchema,
  DEFAULT_SETTINGS,
  emoteSchema,
  joinRoomSchema,
  playerNameSchema,
  settingsSchema,
  wagerSchema,
} from "../src/shared/schemas";

describe("settingsSchema", () => {
  it("accepts the defaults", () => {
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
  });

  it.each([
    [{ ante: 5000 }, /Ante cannot exceed/],
    [{ ante: -1 }, /./],
    [{ potAnte: 0 }, /./],
    [{ potAnte: 5000 }, /New-pot ante cannot exceed/],
    [{ matchPenalty: 0 }, /./],
    [{ matchPenalty: 6 }, /./],
    [{ startingBalance: 10.5 }, /./],
    [{ turnTimeSec: 5 }, /./],
  ])("rejects %o", (patch, message) => {
    const res = settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...patch });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0]?.message).toMatch(message);
  });

  it("allows no per-round ante", () => {
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ante: 0 }).success).toBe(true);
  });

  it("defaults the new-pot ante for clients that don't send it", () => {
    const old: Partial<typeof DEFAULT_SETTINGS> = { ...DEFAULT_SETTINGS };
    delete old.potAnte;
    expect(settingsSchema.parse(old).potAnte).toBe(DEFAULT_SETTINGS.potAnte);
  });

  it("allows no turn timer", () => {
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, turnTimeSec: 0 }).success).toBe(true);
  });
});

describe("playerNameSchema", () => {
  it("trims and collapses whitespace", () => {
    expect(playerNameSchema.parse("  Lucky   Lou ")).toBe("Lucky Lou");
  });
  it("rejects empty, long or HTML-ish names", () => {
    expect(playerNameSchema.safeParse("   ").success).toBe(false);
    expect(playerNameSchema.safeParse("x".repeat(21)).success).toBe(false);
    expect(playerNameSchema.safeParse("<script>").success).toBe(false);
  });
});

describe("payload schemas", () => {
  it("normalises room codes", () => {
    expect(joinRoomSchema.parse({ code: " abcde " }).code).toBe("ABCDE");
    expect(joinRoomSchema.safeParse({ code: "AB" }).success).toBe(false);
  });
  it("defaults room mode to multiplayer", () => {
    expect(createRoomSchema.parse({ name: "Al" }).mode).toBe("multiplayer");
  });
  it("only accepts whole-chip wagers", () => {
    expect(wagerSchema.safeParse({ amount: 10 }).success).toBe(true);
    expect(wagerSchema.safeParse({ amount: 10.5 }).success).toBe(false);
    expect(wagerSchema.safeParse({ amount: -1 }).success).toBe(false);
    expect(wagerSchema.safeParse({ amount: "10" }).success).toBe(false);
  });
});

describe("game mode setting", () => {
  it("accepts classic and skip-or-pot, rejects anything else", () => {
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, mode: "classic" }).success).toBe(true);
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, mode: "skip-or-pot" }).success).toBe(true);
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, mode: "skip" }).success).toBe(false);
    expect(DEFAULT_SETTINGS.mode).toBe("classic");
  });
});

describe("game mode default", () => {
  it("treats a missing mode as Classic (e.g. an old open browser tab)", () => {
    const { mode: _omit, ...withoutMode } = DEFAULT_SETTINGS;
    void _omit;
    const res = settingsSchema.safeParse(withoutMode);
    expect(res.success).toBe(true);
    expect(res.data?.mode).toBe("classic");
  });
});

describe("emoteSchema", () => {
  it("accepts a known emote", () => {
    expect(emoteSchema.parse({ to: "p1", emote: "clown" })).toEqual({ to: "p1", emote: "clown" });
  });
  it("rejects unknown emotes and missing targets", () => {
    expect(emoteSchema.safeParse({ to: "p1", emote: "<script>" }).success).toBe(false);
    expect(emoteSchema.safeParse({ to: "", emote: "clown" }).success).toBe(false);
  });
});
