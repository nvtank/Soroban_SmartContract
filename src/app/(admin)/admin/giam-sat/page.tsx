import { Suspense } from "react";
import type { Metadata } from "next";
import { RiskMonitoringView } from "@/components/admin/finance/RiskMonitoringView";
import { TablePageSkeleton } from "@/components/admin/data/DetailSkeleton";

export const metadata: Metadata = {
  title: "Giám sát giao dịch · RentFlow Quản trị",
  description: "Phát hiện giao dịch bất thường theo quy tắc có ngưỡng rõ ràng và quản lý trạng thái xử lý.",
};

export default function AdminRiskMonitoringPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <TablePageSkeleton />
        </div>
      }
    >
      <RiskMonitoringView />
    </Suspense>
  );
}
