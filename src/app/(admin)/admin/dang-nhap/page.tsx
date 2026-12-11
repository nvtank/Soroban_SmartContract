import { Suspense } from "react";
import { connection } from "next/server";
import { demoAdminPasswordConfig } from "@/lib/admin/server/password";
import { AdminLoginForm } from "./AdminLoginForm";

function localDemoAutofillConfig(): { operatorPhone: string; viewerPhone: string; otp: string } | null {
  const env = process.env;
  if (env.DEMO_MODE !== "true") return null;
  if (env.DEMO_ADMIN_AUTOFILL !== "true") return null;
  // Đọc runtime env để không bị Next.js inline nhầm NEXT_PUBLIC_SUPABASE_URL lúc build.
  const supabaseUrl = env[`NEXT_PUBLIC_${"SUPABASE_URL"}`] ?? "";
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(supabaseUrl)) return null;
  const otp = env.DEMO_ADMIN_OTP?.trim() ?? "";
  if (otp.length < 8) return null;
  return {
    operatorPhone: "0900000004",
    viewerPhone: "0900000005",
    otp,
  };
}

async function ConfiguredAdminLogin() {
  await connection();
  return (
    <AdminLoginForm
      passwordEnabled={Boolean(demoAdminPasswordConfig())}
      demoQuickEnabled={process.env.DEMO_MODE === "true"}
      demoAutofill={localDemoAutofillConfig()}
    />
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense>
      <ConfiguredAdminLogin />
    </Suspense>
  );
}
