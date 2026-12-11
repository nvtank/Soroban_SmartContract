import React from "react";

export type RentFlowLogoProps = {
  size?: "sm" | "md" | "lg";
  /** Chỉ hiển thị biểu tượng hình học (dùng cho thanh bên thu gọn). */
  markOnly?: boolean;
  /** Chế độ nền tối (ví dụ lớp chuyển trang nền navy). */
  inverted?: boolean;
  /** Nhãn phụ nhỏ (ví dụ "Quản trị"), tách bằng gạch dọc tinh tế. */
  section?: string;
  className?: string;
};

const MARK_SIZES = {
  sm: 22,
  md: 26,
  lg: 32,
} as const;

const TEXT_SIZES = {
  sm: "text-[15px]",
  md: "text-[17px]",
  lg: "text-[21px]",
} as const;

export function RentFlowMark({
  size = 26,
  inverted = false,
  className = "",
}: {
  size?: number;
  inverted?: boolean;
  className?: string;
}) {
  const roofColor = inverted ? "#FBF8F3" : "#14213D";
  const flowColor = inverted ? "#34D399" : "#0F8B6D";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* Mái kiến trúc Rent — góc chuẩn tối giản */}
      <path
        d="M4.6 15.8L15.15 5.9C15.65 5.45 16.35 5.45 16.85 5.9L27.4 15.8C27.95 16.32 27.58 17.25 26.82 17.25H23.25C22.84 17.25 22.45 17.09 22.15 16.81L16 11.05L9.85 16.81C9.55 17.09 9.16 17.25 8.75 17.25H5.18C4.42 17.25 4.05 16.32 4.6 15.8Z"
        fill={roofColor}
      />
      {/* Điểm bảo chứng trung tâm */}
      <circle cx="16" cy="15.3" r="1.85" fill={flowColor} />
      {/* Dòng chảy Flow liên tục bên dưới */}
      <path
        d="M5.9 23.65C9.15 19.05 13.3 17.75 16.85 20.15C19.45 21.9 22.15 21.65 25.05 18.85C25.68 18.25 26.68 18.36 27.14 19.1C27.56 19.78 27.42 20.66 26.82 21.22C23.02 24.85 19.15 25.22 15.4 22.68C13.05 21.08 10.45 21.82 8.42 25.15C7.98 25.88 7.02 26.08 6.32 25.58C5.64 25.1 5.46 24.28 5.9 23.65Z"
        fill={flowColor}
      />
    </svg>
  );
}

export function RentFlowLogo({
  size = "md",
  markOnly = false,
  inverted = false,
  section,
  className = "",
}: RentFlowLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2 select-none ${className}`}>
      <RentFlowMark size={MARK_SIZES[size]} inverted={inverted} />
      {!markOnly && (
        <span
          className={`inline-flex items-baseline font-sans leading-none font-extrabold tracking-[-0.035em] ${TEXT_SIZES[size]} ${
            inverted ? "text-paper" : "text-ink"
          }`}
        >
          <span>Rent</span>
          <span className={inverted ? "text-[#34D399]" : "text-primary"}>Flow</span>
          {section && (
            <>
              <span
                aria-hidden="true"
                className={`mx-2 inline-block h-3.5 w-px self-center ${
                  inverted ? "bg-white/25" : "bg-ink/18"
                }`}
              />
              <span
                className={`text-[12px] font-semibold tracking-normal ${
                  inverted ? "text-paper/75" : "text-ink/55"
                }`}
              >
                {section}
              </span>
            </>
          )}
        </span>
      )}
    </span>
  );
}
