"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { gsap } from "gsap";
import { RentFlowLogo } from "@/components/shared/RentFlowLogo";

export function PageTransitionOverlay() {
  const overlayRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const isFirstRender = useRef(true);

  useEffect(() => {
    const overlay = overlayRef.current;
    const logo = logoRef.current;

    // Không chạy hiệu ứng ở lần tải đầu tiên để tránh giật giao diện
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    // Không hiển thị màn che chuyển trang khi điều hướng trong khu vực quản trị (/admin/**)
    if (pathname === "/admin" || pathname.startsWith("/admin/")) {
      if (overlay) overlay.style.display = "none";
      return;
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    if (!overlay || !logo) return;

    // Timeline mở màn che màu mực (ink)
    const tl = gsap.timeline();
    tl.set(overlay, { display: "flex", clipPath: "polygon(0 0, 0 0, 0 100%, 0 100%)" })
      .to(overlay, {
        clipPath: "polygon(0 0, 100% 0, 100% 100%, 0 100%)",
        duration: 0.35,
        ease: "power3.inOut",
      })
      .fromTo(
        logo,
        { opacity: 0, scale: 0.85 },
        { opacity: 1, scale: 1, duration: 0.2, ease: "back.out(1.5)" },
        "-=0.15"
      )
      .to(logo, { opacity: 0, scale: 1.05, duration: 0.15, delay: 0.1 })
      .to(overlay, {
        clipPath: "polygon(100% 0, 100% 0, 100% 100%, 100% 100%)",
        duration: 0.35,
        ease: "power3.inOut",
      })
      .set(overlay, { display: "none" });

    return () => {
      tl.kill();
    };
  }, [pathname]);

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-[10000] hidden items-center justify-center bg-ink text-paper"
      aria-hidden="true"
    >
      <div ref={logoRef} className="flex flex-col items-center gap-3">
        <RentFlowLogo size="lg" inverted />
      </div>
    </div>
  );
}
