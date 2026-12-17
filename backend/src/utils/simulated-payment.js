import { randomUUID } from 'node:crypto';

// Local simulation only: no external provider or real funds are involved.
export function createSimulatedPaymentDetails() {
  return {
    paymentMethod: 'SIMULATED',
    transactionReference: `SIM-${randomUUID()}`,
  };
}
