import * as storageSitesService from './storage-sites.service.js';

export async function listStorageSites(req, res) {
  const result = await storageSitesService.listStorageSites(
    req.validated.query,
  );
  res.status(200).json(result);
}

export async function getStorageSiteById(req, res) {
  const site = await storageSitesService.getStorageSiteById(
    req.validated.params.yardId,
  );
  res.status(200).json(site);
}

export async function createStorageSite(req, res) {
  const site = await storageSitesService.createStorageSite(req.validated.body);
  res.status(201).json(site);
}

export async function updateStorageSite(req, res) {
  const site = await storageSitesService.updateStorageSite(
    req.validated.params.yardId,
    req.validated.body,
  );
  res.status(200).json(site);
}

export async function deleteStorageSite(req, res) {
  await storageSitesService.deleteStorageSite(req.validated.params.yardId);
  res.status(204).send();
}
