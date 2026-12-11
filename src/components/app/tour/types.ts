export type TourRole = "tenant" | "landlord";

export type TourPlacement = "auto" | "top" | "bottom" | "left" | "right";

export type ResolvedPlacement = "top" | "bottom" | "left" | "right" | "sheet" | "center";

export type TourStep = {
  id: string;
  target: string;
  /** Bộ chọn dự phòng khi mã phòng ưu tiên không xuất hiện trong danh sách hiện tại. */
  fallbackTargets?: string[];
  title: string;
  body: string;
  mode: "info" | "click";
  safeAutoClick?: boolean;
  route?: RegExp;
  placement?: TourPlacement;
  /** Bước tùy chọn: tự động bỏ qua nếu phần tử đích không tồn tại dù màn hình đã tải xong. */
  optional?: boolean;
  /** Bộ chọn xác nhận màn hình chứa bước này đã tải xong để tự bỏ qua bước tùy chọn an toàn. */
  skipWhenContainerReady?: string;
  /** Chỉ hiển thị bước này theo trạng thái hợp đồng để bộ đếm bước luôn liền mạch (không nhảy số). */
  when?: "pending-sign" | "already-signed";
};

export type TourRect = {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
};

export type ViewportSize = {
  width: number;
  height: number;
};

export type PopupSize = {
  width: number;
  height: number;
};

export type PopupPosition = {
  top: number;
  left: number;
  placement: ResolvedPlacement;
  /** Vị trí mũi tên tính từ cạnh trái (top/bottom) hoặc cạnh trên (left/right) của popup. */
  arrowOffset: number;
};

export type BlockerQuad = {
  top: number;
  left: number;
  width: number;
  height: number;
};

export type BlockerQuads = {
  top: BlockerQuad;
  bottom: BlockerQuad;
  left: BlockerQuad;
  right: BlockerQuad;
};

export type TourProgress = {
  role: TourRole;
  stepIndex: number;
};

export type TourStatus = "idle" | "waiting" | "ready" | "missing" | "confirm-exit";

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};
