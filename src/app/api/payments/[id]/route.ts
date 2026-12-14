import { ok, withApi } from "@/lib/api/http";
import { getSessionUser } from "@/domain/payments/auth-helper";
import { getPaymentById } from "@/domain/payments/service";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export const GET = withApi<RouteContext>(async (request, context) => {
  const user = await getSessionUser(request, true);
  const { id: paymentId } = await context.params;

  const payment = await getPaymentById(paymentId, { user });

  return ok(payment, 200);
});
