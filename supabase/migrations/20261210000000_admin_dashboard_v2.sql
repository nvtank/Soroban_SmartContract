-- Migration: 20261210000000_admin_dashboard_v2.sql
-- Mở rộng schema cho Admin Dashboard RentFlow:
-- 1. Quản lý tài khoản, KYC mô phỏng, phân quyền quản trị (VIEWER / OPERATOR)
-- 2. Danh mục bất động sản / phòng gắn với hợp đồng
-- 3. Đối soát ngân hàng (sao kê CSV mô phỏng, idempotency theo hash, xử lý thủ công có audit)
-- 4. Giám sát giao dịch theo quy tắc minh bạch (không AI) + lịch sử xử lý
-- 5. Doanh thu phí nền tảng tách bạch khỏi tiền thuê/tiền cọc
-- 6. Sổ quỹ phí XLM (Fee Pool) ghi rõ nguồn xác minh Testnet / fixture
-- 7. Quản lý phiên quản trị (thu hồi phiên có audit)

begin;

-- =========================================================================
-- 1. Mở rộng profiles: trạng thái khóa, KYC mô phỏng, phạm vi quyền admin
-- =========================================================================
alter table public.profiles
  add column if not exists account_status text not null default 'ACTIVE'
    check (account_status in ('ACTIVE', 'LOCKED')),
  add column if not exists kyc_status text not null default 'UNVERIFIED'
    check (kyc_status in ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED')),
  add column if not exists kyc_note text,
  add column if not exists kyc_updated_at timestamptz,
  add column if not exists admin_scope text not null default 'NONE'
    check (admin_scope in ('NONE', 'VIEWER', 'OPERATOR')),
  add column if not exists locked_reason text,
  add column if not exists locked_at timestamptz,
  add column if not exists locked_by uuid references public.profiles(id) on delete set null;

-- Gán quyền OPERATOR mặc định cho tài khoản quản trị hiện có (nếu chưa thiết lập)
update public.profiles
set admin_scope = 'OPERATOR'
where role = 'ADMIN_DEMO' and admin_scope = 'NONE';

create index if not exists idx_profiles_account_status on public.profiles(account_status);
create index if not exists idx_profiles_kyc_status on public.profiles(kyc_status);

-- Đảm bảo người dùng thường chỉ có quyền update full_name (không tự mở khóa hay tự đổi KYC/admin_scope)
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

-- =========================================================================
-- 2. Bất động sản / Phòng (nối với rental_contracts)
-- =========================================================================
create table if not exists public.properties (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null references public.profiles(id) on delete cascade,
  code text not null unique,
  building_name text not null,
  room_label text not null,
  area_label text not null default '',
  listed_rent_amount bigint not null check (listed_rent_amount >= 0),
  listed_deposit_amount bigint not null check (listed_deposit_amount >= 0),
  occupancy_status text not null default 'VACANT'
    check (occupancy_status in ('VACANT', 'OCCUPIED', 'MAINTENANCE')),
  current_contract_id uuid references public.rental_contracts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_properties_landlord on public.properties(landlord_id);
create index if not exists idx_properties_occupancy on public.properties(occupancy_status);
create index if not exists idx_properties_contract on public.properties(current_contract_id);

alter table public.properties enable row level security;
revoke all on public.properties from public, anon, authenticated;
grant all on public.properties to service_role, postgres;

-- =========================================================================
-- 3. Đối soát ngân hàng (sao kê CSV mô phỏng)
-- =========================================================================
create table if not exists public.bank_statement_batches (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  file_hash text not null unique,
  bank_name text not null default 'Ngân hàng mô phỏng (CSV)',
  statement_date date,
  opening_balance bigint not null default 0,
  closing_balance bigint not null default 0,
  total_rows integer not null default 0 check (total_rows >= 0),
  matched_count integer not null default 0 check (matched_count >= 0),
  discrepancy_count integer not null default 0 check (discrepancy_count >= 0),
  is_simulated boolean not null default true,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_bank_batches_created_at on public.bank_statement_batches(created_at desc);

alter table public.bank_statement_batches enable row level security;
revoke all on public.bank_statement_batches from public, anon, authenticated;
grant all on public.bank_statement_batches to service_role, postgres;

create table if not exists public.bank_statement_rows (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.bank_statement_batches(id) on delete cascade,
  row_number integer not null check (row_number >= 1),
  bank_tx_id text not null,
  reference_code text not null,
  amount bigint not null check (amount >= 0),
  direction text not null check (direction in ('CREDIT', 'DEBIT')),
  tx_time timestamptz not null,
  bank_status text not null check (bank_status in ('SUCCESS', 'PENDING', 'FAILED', 'REVERSED')),
  description text not null default '',
  row_fingerprint text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists idx_bank_rows_batch on public.bank_statement_rows(batch_id);
create index if not exists idx_bank_rows_ref on public.bank_statement_rows(reference_code);
create index if not exists idx_bank_rows_time on public.bank_statement_rows(tx_time desc);

alter table public.bank_statement_rows enable row level security;
revoke all on public.bank_statement_rows from public, anon, authenticated;
grant all on public.bank_statement_rows to service_role, postgres;

create table if not exists public.reconciliation_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.bank_statement_batches(id) on delete cascade,
  statement_row_id uuid references public.bank_statement_rows(id) on delete cascade,
  payment_id uuid references public.payments(id) on delete set null,
  contract_id uuid references public.rental_contracts(id) on delete set null,
  reference_code text,
  match_status text not null check (
    match_status in (
      'MATCHED',
      'AMOUNT_MISMATCH',
      'MISSING_IN_RENTFLOW',
      'MISSING_IN_BANK',
      'DUPLICATE',
      'AMBIGUOUS'
    )
  ),
  bank_amount bigint,
  system_amount bigint,
  amount_diff bigint not null default 0,
  bank_time timestamptz,
  system_time timestamptz,
  bank_status text,
  system_status text,
  discrepancy_reason text not null default '',
  candidate_payment_ids jsonb not null default '[]'::jsonb,
  resolution_status text not null default 'PENDING' check (
    resolution_status in ('PENDING', 'MANUALLY_MATCHED', 'NOTED_DISCREPANCY', 'ESCALATED', 'IGNORED')
  ),
  resolution_note text,
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_recon_items_batch on public.reconciliation_items(batch_id);
create index if not exists idx_recon_items_match_status on public.reconciliation_items(match_status);
create index if not exists idx_recon_items_resolution on public.reconciliation_items(resolution_status);
create index if not exists idx_recon_items_payment on public.reconciliation_items(payment_id);

alter table public.reconciliation_items enable row level security;
revoke all on public.reconciliation_items from public, anon, authenticated;
grant all on public.reconciliation_items to service_role, postgres;

-- =========================================================================
-- 4. Giám sát giao dịch & Cảnh báo rủi ro theo quy tắc (không AI)
-- =========================================================================
create table if not exists public.risk_alerts (
  id uuid primary key default gen_random_uuid(),
  fingerprint text not null unique,
  rule_code text not null check (
    rule_code in (
      'DUPLICATE_TX',
      'LARGE_AMOUNT_DEVIATION',
      'RAPID_CONSECUTIVE_TX',
      'REPEATED_FAILURES',
      'ABNORMAL_AMOUNT_VS_CONTRACT'
    )
  ),
  rule_name text not null,
  severity text not null check (severity in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  status text not null default 'OPEN' check (status in ('OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED')),
  contract_id uuid references public.rental_contracts(id) on delete set null,
  payment_id uuid references public.payments(id) on delete set null,
  user_id uuid references public.profiles(id) on delete set null,
  reconciliation_item_id uuid references public.reconciliation_items(id) on delete set null,
  threshold_desc text not null,
  reason_detail text not null,
  evidence jsonb not null default '{}'::jsonb,
  detected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  latest_note text
);

create index if not exists idx_risk_alerts_status on public.risk_alerts(status);
create index if not exists idx_risk_alerts_severity on public.risk_alerts(severity);
create index if not exists idx_risk_alerts_rule on public.risk_alerts(rule_code);
create index if not exists idx_risk_alerts_detected on public.risk_alerts(detected_at desc);

alter table public.risk_alerts enable row level security;
revoke all on public.risk_alerts from public, anon, authenticated;
grant all on public.risk_alerts to service_role, postgres;

create table if not exists public.risk_alert_histories (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.risk_alerts(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  from_status text,
  to_status text not null,
  reason text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_risk_histories_alert on public.risk_alert_histories(alert_id, created_at desc);

alter table public.risk_alert_histories enable row level security;
revoke all on public.risk_alert_histories from public, anon, authenticated;
grant all on public.risk_alert_histories to service_role, postgres;

-- =========================================================================
-- 5. Doanh thu phí RentFlow (tách bạch tuyệt đối khỏi tiền thuê & tiền cọc)
-- =========================================================================
create table if not exists public.platform_fee_entries (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid references public.rental_contracts(id) on delete set null,
  payment_id uuid references public.payments(id) on delete set null,
  fee_type text not null check (
    fee_type in ('CONTRACT_SERVICE_FEE', 'PAYMENT_PROCESSING_FEE', 'SUBSCRIPTION_PLAN')
  ),
  label text not null,
  amount bigint not null check (amount >= 0),
  status text not null check (status in ('COLLECTED', 'RECEIVABLE', 'WAIVED')),
  incurred_at timestamptz not null default now(),
  collected_at timestamptz,
  is_simulated boolean not null default true,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_platform_fees_status on public.platform_fee_entries(status);
create index if not exists idx_platform_fees_incurred on public.platform_fee_entries(incurred_at desc);
create index if not exists idx_platform_fees_type on public.platform_fee_entries(fee_type);

alter table public.platform_fee_entries enable row level security;
revoke all on public.platform_fee_entries from public, anon, authenticated;
grant all on public.platform_fee_entries to service_role, postgres;

-- =========================================================================
-- 6. Quỹ phí XLM (Fee Pool Ledger — ghi rõ nguồn Testnet thật / Fixture)
-- =========================================================================
create table if not exists public.fee_pool_ledger (
  id uuid primary key default gen_random_uuid(),
  entry_type text not null check (entry_type in ('TOP_UP', 'TX_FEE_SPENT')),
  amount_stroops bigint not null check (amount_stroops >= 0),
  tx_hash text,
  contract_id text,
  fee_source text not null,
  tx_status text not null check (tx_status in ('CONFIRMED', 'FAILED', 'RECORDED')),
  action text not null default '',
  source_origin text not null check (
    source_origin in ('TESTNET_VERIFIED', 'TESTNET_RPC_LIVE', 'DEMO_FIXTURE')
  ),
  occurred_at timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_fee_pool_occurred on public.fee_pool_ledger(occurred_at desc);
create index if not exists idx_fee_pool_type on public.fee_pool_ledger(entry_type);

alter table public.fee_pool_ledger enable row level security;
revoke all on public.fee_pool_ledger from public, anon, authenticated;
grant all on public.fee_pool_ledger to service_role, postgres;

-- =========================================================================
-- 7. Quản lý phiên quản trị (Admin Sessions)
-- =========================================================================
create table if not exists public.admin_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_jti text not null unique,
  ip_masked text not null default '127.0.0.1',
  user_agent text not null default '',
  auth_method text not null default 'OTP_DEMO',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete set null,
  revoke_reason text
);

create index if not exists idx_admin_sessions_user on public.admin_sessions(user_id, created_at desc);
create index if not exists idx_admin_sessions_jti on public.admin_sessions(session_jti);

alter table public.admin_sessions enable row level security;
revoke all on public.admin_sessions from public, anon, authenticated;
grant all on public.admin_sessions to service_role, postgres;

-- Reload PostgREST schema cache
notify pgrst, 'reload schema';

commit;
