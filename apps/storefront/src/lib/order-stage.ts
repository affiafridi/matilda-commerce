/** How far along an order is: 0 received, 1 being arranged, 2 on the way, 3 delivered. */
export function stageOf(order: { status: string; fulfillmentStatus: string }) {
  const f = order.fulfillmentStatus;
  if (f === 'DELIVERED' || f === 'PICKED_UP' || order.status === 'COMPLETED') return 3;
  if (f === 'OUT_FOR_DELIVERY' || f === 'FAILED_DELIVERY' || f === 'RETURNED') return 2;
  return order.status === 'IN_PROGRESS' ? 1 : 0;
}
