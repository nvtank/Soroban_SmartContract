import { Suspense } from "react";
import type { Metadata } from "next";
import { SecurityGovernanceView } from "@/components/admin/ops/SecurityGovernanceView";
import { TablePageSkeleton } from "@/components/admin/data/DetailSkeleton";

export const metadata: Metadata = {
  title: "Bảo mật & Phiên · RentFlow Quản trị",
  description: "Phân quyền RBAC, RLS, xác thực Passkey/MFA bước hai và quản lý phiên quản trị.",
};

export default function AdminSecurityPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <TablePageSkeleton />
        </div>
      }
    >
      <SecurityGovernanceView />
    </Suspense>
  );
}
