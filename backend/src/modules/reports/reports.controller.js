import * as reportsService from './reports.service.js';

export async function getManagerialReport(req, res) {
  const report = await reportsService.getManagerialReport(req.validated.query);
  res.status(200).json(report);
}

export async function getSessionsPerformanceReport(req, res) {
  const report = await reportsService.getSessionsPerformanceReport(
    req.validated.query,
  );
  res.status(200).json(report);
}

export async function getInventoryByStorageSiteReport(req, res) {
  const report = await reportsService.getInventoryByStorageSiteReport(
    req.validated.query,
  );
  res.status(200).json(report);
}

export async function getBidderActivityReport(req, res) {
  const report = await reportsService.getBidderActivityReport(
    req.validated.query,
  );
  res.status(200).json(report);
}

export async function getSellerPerformanceReport(req, res) {
  const report = await reportsService.getSellerPerformanceReport(
    req.validated.query,
  );
  res.status(200).json(report);
}
