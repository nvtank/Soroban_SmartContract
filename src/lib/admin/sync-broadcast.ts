/**
 * Kênh tín hiệu nhẹ (BroadcastChannel) cùng trình duyệt để các tab Admin nhận biết tức thì
 * khi phía Chủ nhà hoặc Người thuê vừa hoàn tất thao tác nghiệp vụ.
 * Kết hợp với watermark polling phía server (/api/admin/sync) cho trường hợp khác trình duyệt/thiết bị.
 */
export const ADMIN_SYNC_CHANNEL = "rentflow-admin-sync";

export function notifyAdminSync(reason = "mutation"): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(ADMIN_SYNC_CHANNEL);
    channel.postMessage({ type: "SYNC_NOW", reason, at: Date.now() });
    channel.close();
  } catch {
    // Bỏ qua nếu trình duyệt hạn chế BroadcastChannel
  }
}
