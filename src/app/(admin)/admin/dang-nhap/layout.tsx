import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AntigravityBackdrop } from "@/components/auth/AntigravityBackdrop";

export const metadata: Metadata = { title: "Đăng nhập quản trị · RentFlow" };

export default function AdminLoginLayout({ children }: { children: ReactNode }) {
  return (
    <main className="relative grid min-h-dvh flex-1 place-items-center overflow-x-clip px-4 py-10 sm:px-8 sm:py-16">
      <AntigravityBackdrop />
      <div className="relative z-10 flex w-full justify-center">{children}</div>
    </main>
  );
}
