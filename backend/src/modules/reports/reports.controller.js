import * as reportsService from './reports.service.js';

export async function getManagerialReport(req, res) {
  const report = await reportsService.getManagerialReport(req.validated.query);
  res.status(200).json(report);
}
