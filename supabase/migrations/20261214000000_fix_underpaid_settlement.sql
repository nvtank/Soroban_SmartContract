-- Sửa lỗi quyết toán khi giao dịch chuyển từ UNDERPAID -> CONFIRMED / OVERPAID (tiền thuê và tiền cọc):
-- 1. Chỉ đóng dấu settled_at khi giao dịch đạt trạng thái quyết toán cuối cùng (CONFIRMED / OVERPAID).
-- 2. Lưu settled_amount để theo dõi chính xác phần tiền đã cộng vào kỳ thuê, tránh cộng trùng và hỗ trợ nâng cấp PARTIALLY_PAID -> PAID hoặc cọc UNPAID -> RECORDED.

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS settled_amount bigint NOT NULL DEFAULT 0;

-- Backfill an toàn cho dữ liệu hiện có
UPDATE public.payments
SET settled_amount = business_amount
WHERE settled_at IS NOT NULL
  AND status IN ('CONFIRMED', 'OVERPAID')
  AND settled_amount = 0;

UPDATE public.payments
SET settled_amount = LEAST(paid_amount, business_amount),
    settled_at = NULL
WHERE status = 'UNDERPAID'
  AND kind = 'RENT'
  AND settled_at IS NOT NULL
  AND settled_amount = 0;

UPDATE public.payments
SET settled_at = NULL
WHERE status = 'UNDERPAID'
  AND kind = 'DEPOSIT'
  AND settled_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.settle_payment_atomic(p_payment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_contract public.rental_contracts%ROWTYPE;
  v_deposit public.deposits%ROWTYPE;
  v_rent_period public.rent_periods%ROWTYPE;
  v_new_paid bigint;
  v_target_credit bigint;
  v_delta bigint;
  v_target_status text;
  v_settle_result text;
BEGIN
  -- Lock payment row
  SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'PAYMENT_NOT_FOUND');
  END IF;

  -- Idempotency check: chỉ trả ngay khi đã quyết toán hoàn tất (CONFIRMED / OVERPAID)
  IF v_payment.settled_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'action_taken', 'ALREADY_SETTLED',
      'payment', row_to_json(v_payment)
    );
  END IF;

  SELECT * INTO v_contract FROM public.rental_contracts WHERE id = v_payment.contract_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'CONTRACT_NOT_FOUND');
  END IF;

  IF v_payment.status IN ('CONFIRMED', 'OVERPAID') THEN
    IF v_payment.kind = 'DEPOSIT' THEN
      SELECT * INTO v_deposit FROM public.deposits WHERE contract_id = v_payment.contract_id FOR UPDATE;
      IF FOUND AND v_deposit.status = 'UNPAID' THEN
        UPDATE public.deposits
        SET status = 'RECORDED',
            paid_amount = v_payment.business_amount
        WHERE contract_id = v_payment.contract_id
        RETURNING * INTO v_deposit;
        v_settle_result := 'DEPOSIT_RECORDED';
      ELSE
        v_settle_result := 'DEPOSIT_ALREADY_RECORDED';
      END IF;

      UPDATE public.payments
      SET settled_at = now(),
          settled_amount = v_payment.business_amount
      WHERE id = p_payment_id
      RETURNING * INTO v_payment;

    ELSIF v_payment.kind = 'RENT' AND v_payment.period_no IS NOT NULL THEN
      SELECT * INTO v_rent_period FROM public.rent_periods
      WHERE contract_id = v_payment.contract_id AND period_no = v_payment.period_no
      FOR UPDATE;

      IF FOUND THEN
        v_delta := GREATEST(0, v_payment.business_amount - COALESCE(v_payment.settled_amount, 0));
        v_new_paid := v_rent_period.amount_paid + v_delta;
        IF v_new_paid >= v_rent_period.amount_due THEN
          v_target_status := 'PAID';
        ELSE
          v_target_status := 'PARTIALLY_PAID';
        END IF;

        UPDATE public.rent_periods
        SET amount_paid = v_new_paid,
            status = v_target_status
        WHERE contract_id = v_payment.contract_id AND period_no = v_payment.period_no
        RETURNING * INTO v_rent_period;

        v_settle_result := 'RENT_UPDATED';
      END IF;

      UPDATE public.payments
      SET settled_at = now(),
          settled_amount = v_payment.business_amount
      WHERE id = p_payment_id
      RETURNING * INTO v_payment;
    ELSE
      UPDATE public.payments
      SET settled_at = now()
      WHERE id = p_payment_id
      RETURNING * INTO v_payment;
    END IF;

  ELSIF v_payment.status = 'UNDERPAID' THEN
    -- KHÔNG đặt settled_at cho UNDERPAID để khi nộp bổ sung (UNDERPAID -> CONFIRMED) vẫn quyết toán tiếp được
    IF v_payment.kind = 'RENT' AND v_payment.period_no IS NOT NULL AND v_payment.paid_amount > 0 THEN
      v_target_credit := LEAST(v_payment.paid_amount, v_payment.business_amount);
      v_delta := GREATEST(0, v_target_credit - COALESCE(v_payment.settled_amount, 0));

      IF v_delta = 0 THEN
        RETURN jsonb_build_object(
          'action_taken', 'ALREADY_SETTLED',
          'payment', row_to_json(v_payment)
        );
      END IF;

      SELECT * INTO v_rent_period FROM public.rent_periods
      WHERE contract_id = v_payment.contract_id AND period_no = v_payment.period_no
      FOR UPDATE;

      IF FOUND THEN
        v_new_paid := v_rent_period.amount_paid + v_delta;
        UPDATE public.rent_periods
        SET amount_paid = v_new_paid,
            status = CASE WHEN v_new_paid >= v_rent_period.amount_due THEN 'PAID' ELSE 'PARTIALLY_PAID' END
        WHERE contract_id = v_payment.contract_id AND period_no = v_payment.period_no
        RETURNING * INTO v_rent_period;

        UPDATE public.payments
        SET settled_amount = v_target_credit
        WHERE id = p_payment_id
        RETURNING * INTO v_payment;

        v_settle_result := 'RENT_PARTIALLY_PAID';
      END IF;
    ELSE
      -- Cọc nộp thiếu KHÔNG chuyển sang RECORDED và KHÔNG đóng dấu settled_at
      v_settle_result := 'DEPOSIT_UNDERPAID_IGNORED';
    END IF;
  ELSE
    -- Trạng thái PENDING / FAILED / EXPIRED không quyết toán và không đóng dấu settled_at
    v_settle_result := 'NOOP';
  END IF;

  RETURN jsonb_build_object(
    'action_taken', coalesce(v_settle_result, 'SETTLED'),
    'payment', row_to_json(v_payment),
    'deposit', row_to_json(v_deposit),
    'rent_period', row_to_json(v_rent_period)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.settle_payment_atomic(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_payment_atomic(uuid) TO postgres, service_role;
