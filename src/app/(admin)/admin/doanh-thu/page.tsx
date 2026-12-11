import { Suspense } from "react";
import type { Metadata } from "next";
import { RevenueView } from "@/components/admin/finance/RevenueView";
import { TablePageSkeleton } from "@/components/admin/data/DetailSkeleton";

export const metadata: Metadata = {
  title: "Doanh thu phí RentFlow · RentFlow Quản trị",
  description: "Thống kê doanh thu phí nền tảng đã thu và phải thu, tách biệt tiền thuê và tiền cọc.",
};

export default function AdminRevenuePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <TablePageSkeleton />
        </div>
      }
    >
      <RevenueView />
    </Suspense>
  );
}
