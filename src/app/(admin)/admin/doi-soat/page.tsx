import { Suspense } from "react";
import type { Metadata } from "next";
import { ReconciliationView } from "@/components/admin/finance/ReconciliationView";
import { TablePageSkeleton } from "@/components/admin/data/DetailSkeleton";

export const metadata: Metadata = {
  title: "Đối soát ngân hàng · RentFlow Quản trị",
  description: "Nhập sao kê CSV mô phỏng, phát hiện sai lệch và xử lý thủ công có nhật ký kiểm toán.",
};

export default function AdminReconciliationPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <TablePageSkeleton />
        </div>
      }
    >
      <ReconciliationView />
    </Suspense>
  );
}
