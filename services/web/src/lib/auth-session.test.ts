import { describe, expect, it } from "vitest";

import { isSessionForWallet, isSessionMessage, msUntilSessionEnds, oneSignInAtATime, sameProfile } from "./auth-session";

const A = "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955";
const B = "0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f";

describe("isSessionForWallet", () => {
  it("accepts the connected wallet's session, ignoring address case", () => {
    expect(isSessionForWallet({ wallet_address: A.toLowerCase() }, A)).toBe(true);
  });

  it("rejects a session left over from the previous wallet", () => {
    expect(isSessionForWallet({ wallet_address: A.toLowerCase() }, B)).toBe(false);
  });

  it("rejects when there is no session or no wallet", () => {
    expect(isSessionForWallet(null, A)).toBe(false);
    expect(isSessionForWallet({ wallet_address: A.toLowerCase() }, undefined)).toBe(false);
  });
});

describe("isSessionMessage (#478)", () => {
  it("accepts the two messages the tabs send each other", () => {
    expect(isSessionMessage({ type: "signed-in", wallet: A.toLowerCase() })).toBe(true);
    expect(isSessionMessage({ type: "signed-out" })).toBe(true);
  });

  it("ignores anything else", () => {
    expect(isSessionMessage(null)).toBe(false);
    expect(isSessionMessage("signed-out")).toBe(false);
    expect(isSessionMessage({ type: "signed-in" })).toBe(false);
    expect(isSessionMessage({ type: "hello", wallet: A })).toBe(false);
  });
});

describe("msUntilSessionEnds (#478)", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");

  it("counts down to the API's session_expires_at", () => {
    expect(msUntilSessionEnds({ session_expires_at: "2026-12-01T12:30:00Z" }, now)).toBe(30 * 60 * 1000);
  });

  it("is 0 once it has passed", () => {
    expect(msUntilSessionEnds({ session_expires_at: "2026-12-01T11:00:00Z" }, now)).toBe(0);
  });

  it("is null when the API doesn't say", () => {
    expect(msUntilSessionEnds({ session_expires_at: null }, now)).toBeNull();
    expect(msUntilSessionEnds({}, now)).toBeNull();
    expect(msUntilSessionEnds({ session_expires_at: "not a date" }, now)).toBeNull();
    expect(msUntilSessionEnds(null, now)).toBeNull();
  });
});

describe("sameProfile (#478)", () => {
  const profile = { wallet_address: A.toLowerCase(), role: "USER", email: "a@test.local" };

  it("is true for the same values in a new object", () => {
    expect(sameProfile(profile, { ...profile })).toBe(true);
  });

  it("is false when a value changed, a key is missing, or one side is null", () => {
    expect(sameProfile(profile, { ...profile, role: "ORGANIZER" })).toBe(false);
    expect(sameProfile(profile, { wallet_address: A.toLowerCase(), role: "USER" } as typeof profile)).toBe(false);
    expect(sameProfile(profile, null)).toBe(false);
    expect(sameProfile(null, null)).toBe(true);
  });
});

describe("oneSignInAtATime (#478)", () => {
  it("runs inside the browser's lock when there is one", async () => {
    const names: string[] = [];
    const locks = { request: <T,>(name: string, run: () => Promise<T>) => { names.push(name); return run(); } };
    await expect(oneSignInAtATime(async () => "signed", locks)).resolves.toBe("signed");
    expect(names).toEqual(["nftokenpass:sign-in"]);
  });

  it("just runs without one", async () => {
    await expect(oneSignInAtATime(async () => "signed", undefined)).resolves.toBe("signed");
  });
});
