import * as service from './reference.service.js';

/** HTTP layer only: read req, call the service, send res. */

export async function listStorageSites(_req, res, next) {
  try {
    const storageSites = await service.listStorageSites();
    res.status(200).json({ storage_sites: storageSites });
  } catch (err) {
    next(err);
  }
}

export async function createStorageSite(req, res, next) {
  try {
    const storageSite = await service.createStorageSite(req.body ?? {});
    res.status(201).json({ storage_site: storageSite });
  } catch (err) {
    next(err);
  }
}

export async function updateStorageSite(req, res, next) {
  try {
    const yardId = req.validated?.params?.id ?? req.params.id;
    const storageSite = await service.updateStorageSite(yardId, req.body ?? {});
    res.status(200).json({ storage_site: storageSite });
  } catch (err) {
    next(err);
  }
}

export async function listGovernmentBodies(_req, res, next) {
  try {
    const governmentBodies = await service.listGovernmentBodies();
    res.status(200).json({ government_bodies: governmentBodies });
  } catch (err) {
    next(err);
  }
}

export async function createGovernmentBody(req, res, next) {
  try {
    const governmentBody = await service.createGovernmentBody(req.body ?? {});
    res.status(201).json({ government_body: governmentBody });
  } catch (err) {
    next(err);
  }
}

export async function updateGovernmentBody(req, res, next) {
  try {
    const bodyId = req.validated?.params?.id ?? req.params.id;
    const governmentBody = await service.updateGovernmentBody(
      bodyId,
      req.body ?? {},
    );
    res.status(200).json({ government_body: governmentBody });
  } catch (err) {
    next(err);
  }
}
