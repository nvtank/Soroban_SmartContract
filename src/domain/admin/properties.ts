import type { SupabaseClient } from "@supabase/supabase-js";
import type { ContractStatus } from "@/domain/states";
import type { AdminPropertiesDto, AdminPropertyRow } from "./dto";
import { displayText, readAll, shortName } from "./read";

type PropertyDbRow = {
  id: string;
  code: string;
  building_name: string;
  room_label: string;
  area_label: string;
  listed_rent_amount: string;
  listed_deposit_amount: string;
  occupancy_status: "VACANT" | "OCCUPIED" | "MAINTENANCE";
  current_contract_id: string | null;
  landlord: { full_name: string | null } | null;
};

type ContractDbRow = {
  id: string;
  room_label: string;
  status: ContractStatus;
  rent_amount: string;
  deposit_amount: string;
  end_date: string;
  landlord: { full_name: string | null } | null;
  overdue: { count: number }[];
};

const EXPIRING_THRESHOLD_DAYS = 30;
const DAY_MS = 86_400_000;

export function computeDaysUntil(dateStr: string | null, now = new Date()): number | null {
  if (!dateStr) return null;
  const target = Date.parse(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(target)) return null;
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.ceil((target - todayUtc) / DAY_MS);
}

export async function listProperties(
  db: SupabaseClient,
  filters?: { occupancy?: string; q?: string; expiring?: string },
  now = new Date(),
): Promise<AdminPropertiesDto> {
  const [propRows, contractRows] = await Promise.all([
    readAll<PropertyDbRow>((from, to) =>
      db
        .from("properties")
        .select(
          "id,code,building_name,room_label,area_label,listed_rent_amount::text,listed_deposit_amount::text,occupancy_status,current_contract_id,landlord:profiles!landlord_id(full_name)",
        )
        .order("code")
        .range(from, to),
    ),
    readAll<ContractDbRow>((from, to) =>
      db
        .from("rental_contracts")
        .select(
          "id,room_label,status,rent_amount::text,deposit_amount::text,end_date,landlord:profiles!landlord_id(full_name),overdue:rent_periods(count)",
        )
        .eq("overdue.status", "OVERDUE")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);

  const contractById = new Map(contractRows.map((c) => [c.id, c]));
  const activeContractByRoom = new Map<string, ContractDbRow>();
  for (const c of contractRows) {
    if ((c.status === "ACTIVE" || c.status === "PENDING_CONFIRMATION") && !activeContractByRoom.has(c.room_label)) {
      activeContractByRoom.set(c.room_label, c);
    }
  }

  const coveredContractIds = new Set<string>();
  const allItems: AdminPropertyRow[] = [];

  for (const prop of propRows) {
    const linked =
      (prop.current_contract_id ? contractById.get(prop.current_contract_id) : undefined) ??
      activeContractByRoom.get(prop.room_label) ??
      null;
    if (linked) coveredContractIds.add(linked.id);

    const occupancy: "VACANT" | "OCCUPIED" | "MAINTENANCE" =
      linked && linked.status === "ACTIVE"
        ? "OCCUPIED"
        : prop.occupancy_status === "MAINTENANCE"
          ? "MAINTENANCE"
          : linked && linked.status === "PENDING_CONFIRMATION"
            ? "VACANT"
            : prop.occupancy_status;

    const daysUntilEnd = linked && linked.status === "ACTIVE" ? computeDaysUntil(linked.end_date, now) : null;
    const isExpiringSoon = daysUntilEnd !== null && daysUntilEnd >= 0 && daysUntilEnd <= EXPIRING_THRESHOLD_DAYS;

    allItems.push({
      id: prop.id,
      code: prop.code,
      buildingName: displayText(prop.building_name) ?? "Khu nhà cho thuê",
      roomLabel: displayText(prop.room_label) ?? "Phòng thuê",
      areaLabel: displayText(prop.area_label) ?? "",
      landlordLabel: shortName(prop.landlord?.full_name ?? null) ?? "Chủ nhà",
      listedRentAmount: linked ? linked.rent_amount : prop.listed_rent_amount,
      listedDepositAmount: linked ? linked.deposit_amount : prop.listed_deposit_amount,
      occupancyStatus: occupancy,
      currentContractId: linked?.id ?? null,
      contractStatus: linked?.status ?? null,
      contractEndDate: linked?.end_date ?? null,
      daysUntilEnd,
      isExpiringSoon,
      overduePeriods: linked?.overdue[0]?.count ?? 0,
    });
  }

  // Bổ sung các hợp đồng hiện có chưa được khai báo trong bảng properties để danh mục luôn khớp dữ liệu nguồn
  let synthIdx = 1;
  for (const c of contractRows) {
    if (coveredContractIds.has(c.id)) continue;
    const daysUntilEnd = c.status === "ACTIVE" ? computeDaysUntil(c.end_date, now) : null;
    const isExpiringSoon = daysUntilEnd !== null && daysUntilEnd >= 0 && daysUntilEnd <= EXPIRING_THRESHOLD_DAYS;
    const parts = c.room_label.split(" - ");
    allItems.push({
      id: `contract-room-${c.id}`,
      code: `HD-${String(synthIdx++).padStart(3, "0")}`,
      buildingName: parts.length > 1 ? parts.slice(1).join(" - ") : "Phòng từ hợp đồng",
      roomLabel: displayText(c.room_label) ?? "Phòng thuê",
      areaLabel: "Đồng bộ từ hợp đồng",
      landlordLabel: shortName(c.landlord?.full_name ?? null) ?? "Chủ nhà",
      listedRentAmount: c.rent_amount,
      listedDepositAmount: c.deposit_amount,
      occupancyStatus: c.status === "ACTIVE" ? "OCCUPIED" : "VACANT",
      currentContractId: c.id,
      contractStatus: c.status,
      contractEndDate: c.end_date,
      daysUntilEnd,
      isExpiringSoon,
      overduePeriods: c.overdue[0]?.count ?? 0,
    });
  }

  const summary = {
    total: allItems.length,
    occupied: allItems.filter((p) => p.occupancyStatus === "OCCUPIED").length,
    vacant: allItems.filter((p) => p.occupancyStatus === "VACANT").length,
    maintenance: allItems.filter((p) => p.occupancyStatus === "MAINTENANCE").length,
    expiringSoon: allItems.filter((p) => p.isExpiringSoon).length,
  };

  let filtered = allItems;
  if (filters?.occupancy) {
    filtered = filtered.filter((p) => p.occupancyStatus === filters.occupancy);
  }
  if (filters?.expiring === "soon") {
    filtered = filtered.filter((p) => p.isExpiringSoon);
  }
  if (filters?.q) {
    const q = filters.q.trim().toLowerCase();
    filtered = filtered.filter(
      (p) =>
        p.roomLabel.toLowerCase().includes(q) ||
        p.buildingName.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.landlordLabel.toLowerCase().includes(q),
    );
  }

  return { summary, items: filtered };
}
