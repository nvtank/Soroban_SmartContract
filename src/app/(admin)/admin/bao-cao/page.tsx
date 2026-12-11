import { Suspense } from "react";
import type { Metadata } from "next";
import { ReportsView } from "@/components/admin/ops/ReportsView";
import { TablePageSkeleton } from "@/components/admin/data/DetailSkeleton";

export const metadata: Metadata = {
  title: "Báo cáo & Xuất CSV · RentFlow Quản trị",
  description: "Tổng hợp số liệu theo thời gian và xuất CSV theo quyền quản trị.",
};

export default function AdminReportsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <TablePageSkeleton />
        </div>
      }
    >
      <ReportsView />
    </Suspense>
  );
}
