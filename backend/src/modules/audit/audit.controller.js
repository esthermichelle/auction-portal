import * as auditService from './audit.service.js';

export async function listAuditLogs(req, res) {
  const result = await auditService.listAuditLogs(req.validated.query);
  res.status(200).json(result);
}

export async function getAuditLogById(req, res) {
  const auditLog = await auditService.getAuditLogById(
    req.validated.params.logId,
  );
  res.status(200).json({ auditLog }); // shorthand for: { auditLog: auditLog }
}
