import { Suspense } from "react";
import type { Metadata } from "next";
import { EscrowTrackingView } from "@/components/admin/finance/EscrowTrackingView";
import { TablePageSkeleton } from "@/components/admin/data/DetailSkeleton";

export const metadata: Metadata = {
  title: "Theo dõi tiền lưu ký · RentFlow Quản trị",
  description: "Theo dõi số dư lưu ký mô phỏng, nghĩa vụ hoàn trả và đối chiếu với sao kê ngân hàng.",
};

export default function AdminEscrowPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <TablePageSkeleton />
        </div>
      }
    >
      <EscrowTrackingView />
    </Suspense>
  );
}
