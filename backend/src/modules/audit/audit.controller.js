import * as service from './audit.service.js';

/** HTTP layer only: read req, call the service, send res. */

export async function listAuditLogs(req, res, next) {
  try {
    const query = req.validated?.query ?? req.query;
    const result = await service.listAuditLogs(query);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function getAuditLog(req, res, next) {
  try {
    const logId = req.validated?.params?.id ?? req.params.id;
    const auditLog = await service.getAuditLog(logId);
    res.status(200).json({ audit_log: auditLog });
  } catch (err) {
    next(err);
  }
}
