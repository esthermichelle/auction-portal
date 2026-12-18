import * as itemPhotosService from './item-photos.service.js';
import * as lotsService from './lots.service.js';

export async function listLots(req, res) {
  const result = await lotsService.listLots(req.validated.query);
  res.status(200).json(result);
}

export async function getLotById(req, res) {
  const lot = await lotsService.getLotById(req.validated.params.lotId);
  res.status(200).json(lot);
}

export async function createLot(req, res) {
  const lot = await lotsService.createLot(req.validated.body);
  res.status(201).json(lot);
}

export async function updateLotYard(req, res) {
  const lot = await lotsService.updateLotYard(
    req.validated.params.lotId,
    req.validated.body,
  );
  res.status(200).json(lot);
}

export async function deleteLot(req, res) {
  await lotsService.deleteLot(req.validated.params.lotId);
  res.status(204).send();
}

export async function addItemToLot(req, res) {
  const item = await lotsService.addItemToLot(
    req.validated.params.lotId,
    req.validated.body,
  );
  res.status(201).json(item);
}

export async function updateItem(req, res) {
  const item = await lotsService.updateItem(
    req.validated.params.itemId,
    req.validated.body,
  );
  res.status(200).json(item);
}

export async function deleteItem(req, res) {
  await lotsService.deleteItem(req.validated.params.itemId);
  res.status(204).send();
}

export async function setItemPhoto(req, res) {
  const item = await itemPhotosService.setItemPhoto(
    req.validated.params.itemId,
    req.file.buffer,
    req.app.locals.photoStorage,
  );
  res.status(200).json(item);
}

export async function removeItemPhoto(req, res) {
  const item = await itemPhotosService.removeItemPhoto(
    req.validated.params.itemId,
    req.app.locals.photoStorage,
  );
  res.status(200).json(item);
}
