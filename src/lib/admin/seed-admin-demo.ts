import type { SupabaseClient } from "@supabase/supabase-js";
import { importBankStatementCsv } from "@/domain/admin/reconciliation";
import { scanRiskAlerts } from "@/domain/admin/risk";
import { DEMO_CONTRACTS, DEMO_USERS, seedDemoData } from "@/lib/supabase/seed";

function assertLocalSupabaseOnly() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  let hostname = "";
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    hostname = "";
  }
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error(
      `[SAFETY LOCK] seedAdminDemoDataset chỉ được phép chạy trên DB local cô lập (127.0.0.1 / localhost). URL hiện tại: ${url}`,
    );
  }
}

export const ADMIN_DEMO_IDS = {
  PROP_301: "30000000-0000-0000-0000-000000000001",
  PROP_402: "30000000-0000-0000-0000-000000000002",
  PROP_102: "30000000-0000-0000-0000-000000000003",
  PROP_205_VACANT: "30000000-0000-0000-0000-000000000004",
  PAY_MATCHED: "40000000-0000-0000-0000-000000000001",
  PAY_MISMATCH: "40000000-0000-0000-0000-000000000002",
  PAY_MISSING_BANK: "40000000-0000-0000-0000-000000000003",
  PAY_AMBIGUOUS_CANDIDATE: "40000000-0000-0000-0000-000000000004",
  PAY_FAIL_1: "40000000-0000-0000-0000-000000000005",
  PAY_FAIL_2: "40000000-0000-0000-0000-000000000006",
  PAY_FAIL_3: "40000000-0000-0000-0000-000000000007",
  FEE_1: "50000000-0000-0000-0000-000000000001",
  FEE_2: "50000000-0000-0000-0000-000000000002",
  FEE_3: "50000000-0000-0000-0000-000000000003",
  FEE_POOL_TOPUP: "60000000-0000-0000-0000-000000000001",
} as const;

/**
 * Các giao dịch Soroban thật đã xác nhận trên Stellar Testnet của chính repo này
 * (Contract CCDNF4D4HRIDYSHBEOV2IYC2XQSTD7VPSFZ4NSGCT2QVDPJ7RX4UBVXU).
 */
const VERIFIED_TESTNET_SNAPSHOT = [
  {
    id: "61000000-0000-0000-0000-000000000001",
    action: "create_contract",
    txHash: "b6d5859008aa4e5f3ec47715135c96e9e7dac5aad309f098ad462dd263d246e3",
    occurredAt: "2026-11-24T15:25:43.314Z",
    amountStroops: "118420",
  },
  {
    id: "61000000-0000-0000-0000-000000000002",
    action: "tenant_confirm",
    txHash: "c052114bd66251cf0d83d58aec2319d60a51e5e9366702dc2219a55568205ac9",
    occurredAt: "2026-11-24T15:25:43.446Z",
    amountStroops: "124100",
  },
  {
    id: "61000000-0000-0000-0000-000000000003",
    action: "record_deposit_paid",
    txHash: "653c9d29fb2b431196a6f0fbd884ce83c733de3cada9dbc091a7e9a1c2c573f2",
    occurredAt: "2026-11-24T15:25:43.700Z",
    amountStroops: "121500",
  },
  {
    id: "61000000-0000-0000-0000-000000000004",
    action: "propose_deduction",
    txHash: "af3455aadae2f782dca5265a7487ece9059f0d4ba5f06a09a722487a907bc036",
    occurredAt: "2026-11-24T15:25:44.067Z",
    amountStroops: "119800",
  },
  {
    id: "61000000-0000-0000-0000-000000000005",
    action: "respond_deduction",
    txHash: "aa5dcdfeb895be0368442f846bb0cfba9650723271f39d2d42bacd58eff52dbe",
    occurredAt: "2026-11-24T15:25:44.226Z",
    amountStroops: "122300",
  },
] as const;

/**
 * Seed dữ liệu Admin Dashboard đầy đủ trên DB local cô lập (idempotent):
 * - Người dùng + KYC mô phỏng + Admin Operator & Admin Viewer
 * - Bất động sản/phòng (đã thuê, trống, hợp đồng sắp hết hạn)
 * - Giao dịch mẫu tạo đủ 5 tình huống đối soát: Khớp, Sai tiền, Thiếu ở NH, Thiếu ở RentFlow, Trùng, Mơ hồ
 * - Cảnh báo rủi ro theo quy tắc ngưỡng rõ
 * - Doanh thu phí RentFlow tách bạch khỏi tiền thuê & tiền cọc
 * - Sổ Fee Pool XLM với giao dịch Testnet thật đã xác minh + 1 mục nạp fixture ghi rõ nguồn
 */
export async function seedAdminDemoDataset(admin: SupabaseClient) {
  assertLocalSupabaseOnly();

  // 1. Seed cơ sở (tài khoản, 3 hợp đồng mẫu)
  await seedDemoData(admin);

  // Cập nhật trạng thái KYC mô phỏng & admin_scope
  await Promise.all([
    admin
      .from("profiles")
      .update({ kyc_status: "VERIFIED", kyc_note: "Hồ sơ eKYC chủ nhà mô phỏng đã đối chiếu" })
      .eq("id", DEMO_USERS.LANDLORD.id),
    admin
      .from("profiles")
      .update({ kyc_status: "VERIFIED", kyc_note: "Hồ sơ eKYC người thuê mô phỏng đã đối chiếu" })
      .eq("id", DEMO_USERS.TENANT_1.id),
    admin
      .from("profiles")
      .update({ kyc_status: "PENDING", kyc_note: "Đang chờ xác minh eKYC mô phỏng" })
      .eq("id", DEMO_USERS.TENANT_2.id),
    admin
      .from("profiles")
      .update({ admin_scope: "OPERATOR", kyc_status: "VERIFIED" })
      .eq("id", DEMO_USERS.ADMIN.id),
    admin
      .from("profiles")
      .update({ admin_scope: "VIEWER", kyc_status: "VERIFIED" })
      .eq("id", DEMO_USERS.ADMIN_VIEWER.id),
  ]);

  // Đặt hợp đồng 3 sắp hết hạn trong 15 ngày để mục "Sắp hết hạn" luôn có dữ liệu thật
  const soonDate = new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10);
  await admin
    .from("rental_contracts")
    .update({ end_date: soonDate })
    .eq("id", DEMO_CONTRACTS.CONTRACT_3);

  // 2. Bất động sản / Phòng (3 phòng gắn hợp đồng + 1 phòng trống)
  await admin.from("properties").upsert(
    [
      {
        id: ADMIN_DEMO_IDS.PROP_301,
        landlord_id: DEMO_USERS.LANDLORD.id,
        code: "SR-301",
        building_name: "Tòa Sunrise",
        room_label: "Phòng 301 - Tòa Sunrise",
        area_label: "Quận 7, TP.HCM",
        listed_rent_amount: 5000000,
        listed_deposit_amount: 10000000,
        occupancy_status: "VACANT",
        current_contract_id: DEMO_CONTRACTS.CONTRACT_1,
      },
      {
        id: ADMIN_DEMO_IDS.PROP_402,
        landlord_id: DEMO_USERS.LANDLORD.id,
        code: "ML-402",
        building_name: "Căn hộ Moonlight",
        room_label: "Phòng 402 - Căn hộ Moonlight",
        area_label: "Thủ Đức, TP.HCM",
        listed_rent_amount: 6500000,
        listed_deposit_amount: 13000000,
        occupancy_status: "OCCUPIED",
        current_contract_id: DEMO_CONTRACTS.CONTRACT_2,
      },
      {
        id: ADMIN_DEMO_IDS.PROP_102,
        landlord_id: DEMO_USERS.LANDLORD.id,
        code: "GR-102",
        building_name: "Nhà phố Green",
        room_label: "Phòng 102 - Nhà phố Green",
        area_label: "Bình Thạnh, TP.HCM",
        listed_rent_amount: 4500000,
        listed_deposit_amount: 9000000,
        occupancy_status: "OCCUPIED",
        current_contract_id: DEMO_CONTRACTS.CONTRACT_3,
      },
      {
        id: ADMIN_DEMO_IDS.PROP_205_VACANT,
        landlord_id: DEMO_USERS.LANDLORD.id,
        code: "SR-205",
        building_name: "Tòa Sunrise",
        room_label: "Phòng 205 - Tòa Sunrise",
        area_label: "Quận 7, TP.HCM",
        listed_rent_amount: 4800000,
        listed_deposit_amount: 9600000,
        occupancy_status: "VACANT",
        current_contract_id: null,
      },
    ],
    { onConflict: "id" },
  );

  // 3. Giao dịch thanh toán mô phỏng phục vụ đối soát & giám sát rủi ro
  const baseTime = new Date("2026-12-09T09:00:00.000Z");
  const atMin = (offsetMinutes: number) =>
    new Date(baseTime.getTime() + offsetMinutes * 60_000).toISOString();

  await admin.from("payments").upsert(
    [
      // Khớp 100% với sao kê
      {
        id: ADMIN_DEMO_IDS.PAY_MATCHED,
        contract_id: DEMO_CONTRACTS.CONTRACT_2,
        kind: "DEPOSIT",
        period_no: null,
        business_amount: 13000000,
        expected_amount: 13000000,
        paid_amount: 13000000,
        provider: "SIMULATED",
        order_code: 910000101,
        status: "CONFIRMED",
        is_simulated: true,
        created_at: atMin(0),
      },
      // Nộp thừa 700.000 đ -> tạo sai lệch lớn + sai tiền khi đối soát sao kê
      {
        id: ADMIN_DEMO_IDS.PAY_MISMATCH,
        contract_id: DEMO_CONTRACTS.CONTRACT_2,
        kind: "RENT",
        period_no: 1,
        business_amount: 6500000,
        expected_amount: 6500000,
        paid_amount: 7200000,
        provider: "SIMULATED",
        order_code: 910000102,
        status: "OVERPAID",
        is_simulated: true,
        created_at: atMin(30),
      },
      // Đã ghi nhận trên RentFlow nhưng thiếu trong sao kê NH (MISSING_IN_BANK)
      {
        id: ADMIN_DEMO_IDS.PAY_MISSING_BANK,
        contract_id: DEMO_CONTRACTS.CONTRACT_3,
        kind: "DEPOSIT",
        period_no: null,
        business_amount: 9000000,
        expected_amount: 9000000,
        paid_amount: 9000000,
        provider: "SIMULATED",
        order_code: 910000103,
        status: "CONFIRMED",
        is_simulated: true,
        created_at: atMin(60),
      },
      // Ứng viên cho dòng sao kê mơ hồ (thiếu mã tham chiếu nhưng cùng 4.500.000 đ)
      {
        id: ADMIN_DEMO_IDS.PAY_AMBIGUOUS_CANDIDATE,
        contract_id: DEMO_CONTRACTS.CONTRACT_3,
        kind: "RENT",
        period_no: 1,
        business_amount: 4500000,
        expected_amount: 4500000,
        paid_amount: 4500000,
        provider: "SIMULATED",
        order_code: 910000104,
        status: "CONFIRMED",
        is_simulated: true,
        created_at: atMin(90),
      },
      // 3 giao dịch thất bại liên tiếp trong 6 phút -> kích hoạt DUPLICATE_TX + RAPID_CONSECUTIVE_TX + REPEATED_FAILURES
      {
        id: ADMIN_DEMO_IDS.PAY_FAIL_1,
        contract_id: DEMO_CONTRACTS.CONTRACT_1,
        kind: "DEPOSIT",
        period_no: null,
        business_amount: 10000000,
        expected_amount: 10000000,
        paid_amount: 0,
        provider: "SIMULATED",
        order_code: 910000105,
        status: "FAILED",
        is_simulated: true,
        created_at: atMin(120),
      },
      {
        id: ADMIN_DEMO_IDS.PAY_FAIL_2,
        contract_id: DEMO_CONTRACTS.CONTRACT_1,
        kind: "DEPOSIT",
        period_no: null,
        business_amount: 10000000,
        expected_amount: 10000000,
        paid_amount: 0,
        provider: "SIMULATED",
        order_code: 910000106,
        status: "FAILED",
        is_simulated: true,
        created_at: atMin(123),
      },
      {
        id: ADMIN_DEMO_IDS.PAY_FAIL_3,
        contract_id: DEMO_CONTRACTS.CONTRACT_1,
        kind: "DEPOSIT",
        period_no: null,
        business_amount: 10000000,
        expected_amount: 10000000,
        paid_amount: 0,
        provider: "SIMULATED",
        order_code: 910000107,
        status: "FAILED",
        is_simulated: true,
        created_at: atMin(126),
      },
    ],
    { onConflict: "id" },
  );

  // 4. Nhập sao kê CSV mô phỏng chuẩn (idempotent theo SHA-256)
  const seedCsv = [
    "bank_tx_id,reference_code,amount,direction,tx_time,status,description",
    `FT-SEED-001,910000101,13000000,CREDIT,${atMin(2)},SUCCESS,Nop coc Phong 402 khop hoan toan`,
    `FT-SEED-002,910000102,6500000,CREDIT,${atMin(32)},SUCCESS,Nop tien thue Phong 402 lech 700k so voi RentFlow`,
    `FT-SEED-002,910000102,6500000,CREDIT,${atMin(32)},SUCCESS,Dong sao ke trung lap ma giao dich`,
    `FT-SEED-003,910009999,3200000,CREDIT,${atMin(50)},SUCCESS,Chuyen khoan vao NH nhung thieu o RentFlow`,
    `FT-SEED-004,KHONG-MA-THAM-CHIEU,4500000,CREDIT,${atMin(95)},SUCCESS,Chuyen khoan mo ho cung so tien 4.5tr khong co ma`,
  ].join("\n");

  const reconResult = await importBankStatementCsv(admin, DEMO_USERS.ADMIN.id, {
    fileName: "sao-ke-ngan-hang-mo-phong-demo.csv",
    csvContent: seedCsv,
    bankName: "Ngân hàng đối tác mô phỏng (Demo CSV)",
    openingBalance: "0",
    closingBalance: "27200000",
  });

  // 5. Quét quy tắc rủi ro để sinh cảnh báo minh bạch (không AI)
  const riskResult = await scanRiskAlerts(admin, DEMO_USERS.ADMIN.id);

  // 6. Doanh thu phí RentFlow (tách bạch tuyệt đối khỏi tiền cọc và tiền thuê)
  await admin.from("platform_fee_entries").upsert(
    [
      {
        id: ADMIN_DEMO_IDS.FEE_1,
        contract_id: DEMO_CONTRACTS.CONTRACT_2,
        payment_id: ADMIN_DEMO_IDS.PAY_MATCHED,
        fee_type: "CONTRACT_SERVICE_FEE",
        label: "Phí dịch vụ bảo chứng hợp đồng Phòng 402",
        amount: 150000,
        status: "COLLECTED",
        incurred_at: atMin(5),
        collected_at: atMin(5),
        is_simulated: true,
        note: "Phí nền tảng RentFlow (mô phỏng), tách bạch hoàn toàn khỏi cọc 13.000.000 đ.",
      },
      {
        id: ADMIN_DEMO_IDS.FEE_2,
        contract_id: DEMO_CONTRACTS.CONTRACT_3,
        payment_id: ADMIN_DEMO_IDS.PAY_MISSING_BANK,
        fee_type: "CONTRACT_SERVICE_FEE",
        label: "Phí dịch vụ bảo chứng hợp đồng Phòng 102",
        amount: 150000,
        status: "COLLECTED",
        incurred_at: atMin(65),
        collected_at: atMin(65),
        is_simulated: true,
        note: "Phí nền tảng RentFlow (mô phỏng), tách bạch khỏi cọc 9.000.000 đ.",
      },
      {
        id: ADMIN_DEMO_IDS.FEE_3,
        contract_id: DEMO_CONTRACTS.CONTRACT_1,
        payment_id: null,
        fee_type: "CONTRACT_SERVICE_FEE",
        label: "Phí khởi tạo hợp đồng Phòng 301 (chờ thu khi kích hoạt)",
        amount: 150000,
        status: "RECEIVABLE",
        incurred_at: atMin(100),
        collected_at: null,
        is_simulated: true,
        note: "Khoản phải thu khi hợp đồng hoàn tất ký xác nhận.",
      },
    ],
    { onConflict: "id" },
  );

  // 7. Sổ Fee Pool XLM: 1 mục nạp fixture ghi rõ nguồn + 5 giao dịch Testnet đã xác minh của chính contract
  const contractId =
    process.env.STELLAR_CONTRACT_ID || "CCDNF4D4HRIDYSHBEOV2IYC2XQSTD7VPSFZ4NSGCT2QVDPJ7RX4UBVXU";

  await admin.from("fee_pool_ledger").upsert(
    [
      {
        id: ADMIN_DEMO_IDS.FEE_POOL_TOPUP,
        entry_type: "TOP_UP",
        amount_stroops: "100000000000", // 10,000 XLM Testnet Friendbot
        tx_hash: null,
        contract_id: contractId,
        fee_source: "Stellar Testnet Friendbot",
        tx_status: "RECORDED",
        action: "friendbot_topup",
        source_origin: "DEMO_FIXTURE",
        occurred_at: "2026-11-24T10:00:00.000Z",
        note: "Mốc nạp XLM Testnet ban đầu ghi nhận từ Friendbot (fixture ghi rõ nguồn, không dựng hash giả).",
      },
      ...VERIFIED_TESTNET_SNAPSHOT.map((tx) => ({
        id: tx.id,
        entry_type: "TX_FEE_SPENT" as const,
        amount_stroops: tx.amountStroops,
        tx_hash: tx.txHash,
        contract_id: contractId,
        fee_source: "Platform Fee-Bump (CAP-15)",
        tx_status: "CONFIRMED" as const,
        action: tx.action,
        source_origin: "TESTNET_VERIFIED" as const,
        occurred_at: tx.occurredAt,
        note: "Giao dịch Soroban đã xác nhận trên Stellar Testnet của dự án RentFlow.",
      })),
    ],
    { onConflict: "id" },
  );

  return { reconResult, riskResult };
}
