import * as service from './lots.service.js';

/** HTTP layer only: read req, call the service, send res. */

export async function createLot(req, res, next) {
  try {
    const lot = await service.createLot(req.body ?? {});
    res.status(201).json({ lot });
  } catch (err) {
    next(err);
  }
}

export async function listLots(req, res, next) {
  try {
    const status = req.validated?.query?.status;
    const lots = await service.listLots(status);
    res.status(200).json({ lots });
  } catch (err) {
    next(err);
  }
}

export async function getLot(req, res, next) {
  try {
    const lotId = req.validated?.params?.id ?? req.params.id;
    const lot = await service.getLot(lotId);
    res.status(200).json({ lot });
  } catch (err) {
    next(err);
  }
}

export async function updateItem(req, res, next) {
  try {
    const itemId = req.validated?.params?.id ?? req.params.id;
    const item = await service.updateItem(itemId, req.body ?? {});
    res.status(200).json({ item });
  } catch (err) {
    next(err);
  }
}

export async function withdrawLot(req, res, next) {
  try {
    const lotId = req.validated?.params?.id ?? req.params.id;
    const lot = await service.withdrawLot(lotId);
    res.status(200).json({ lot });
  } catch (err) {
    next(err);
  }
}
