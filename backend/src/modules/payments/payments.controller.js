import * as paymentsService from './payments.service.js';

export async function getMyPayments(req, res) {
  const result = await paymentsService.listMyPayments(
    req.user.userId,
    req.validated.query,
  );
  res.status(200).json(result);
}

export async function getPaymentDetails(req, res) {
  const payment = await paymentsService.getPaymentById(
    req.user,
    req.validated.params.paymentId,
  );
  res.status(200).json(payment);
}

export async function payInstallment(req, res) {
  const result = await paymentsService.payInstallment(
    req.user.userId,
    req.validated.params.paymentId,
  );
  res.status(200).json(result);
}

export async function refundParticipationDeposit(req, res) {
  const result = await paymentsService.refundDeposit(req.user.userId, {
    ...req.validated.params,
    reason: req.validated.body.reason,
  });
  res.status(200).json(result);
}
