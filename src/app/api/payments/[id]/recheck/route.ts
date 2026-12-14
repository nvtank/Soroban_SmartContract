import { ok, withApi } from "@/lib/api/http";
import { getSessionUser } from "@/domain/payments/auth-helper";
import { recheckPayment } from "@/domain/payments/service";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export const POST = withApi<RouteContext>(async (request, context) => {
  const user = await getSessionUser(request, true);
  const { id: paymentId } = await context.params;

  const payment = await recheckPayment(paymentId, { user });

  return ok(payment, 200);
});
