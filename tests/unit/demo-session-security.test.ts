import { afterEach, describe, expect, it } from "vitest";
import { DEMO_USERS } from "@/lib/supabase/demo-accounts";
import { createDemoSessionToken, verifySessionToken } from "@/lib/supabase/demo-session";

describe("Demo quick-switch session hardening", () => {
  const originalDemoMode = process.env.DEMO_MODE;
  const originalSecret = process.env.SESSION_SECRET;

  afterEach(() => {
    process.env.DEMO_MODE = originalDemoMode;
    process.env.SESSION_SECRET = originalSecret;
  });

  const testSigningKey = "unit-test-only-key-".repeat(2);

  it("blocks issuing quick-switch session tokens for ADMIN_DEMO accounts even in DEMO_MODE", () => {
    process.env.DEMO_MODE = "true";
    process.env.SESSION_SECRET = testSigningKey;

    expect(createDemoSessionToken(DEMO_USERS.ADMIN.id)).toBeNull();
    expect(createDemoSessionToken(DEMO_USERS.ADMIN_VIEWER.id)).toBeNull();
  });

  it("still issues valid signed tokens for demo Landlord and Tenant accounts when DEMO_MODE=true", () => {
    process.env.DEMO_MODE = "true";
    process.env.SESSION_SECRET = testSigningKey;

    const landlordToken = createDemoSessionToken(DEMO_USERS.LANDLORD.id);
    expect(landlordToken).toBeTruthy();
    const claims = verifySessionToken(landlordToken);
    expect(claims?.uid).toBe(DEMO_USERS.LANDLORD.id);
    expect(claims?.role).toBe("LANDLORD");
  });
});
