import * as governmentBodiesService from './government-bodies.service.js';

export async function listGovernmentBodies(req, res) {
  const result = await governmentBodiesService.listGovernmentBodies(
    req.validated.query,
  );
  res.status(200).json(result);
}

export async function getGovernmentBodyById(req, res) {
  const body = await governmentBodiesService.getGovernmentBodyById(
    req.validated.params.bodyId,
  );
  res.status(200).json(body);
}

export async function createGovernmentBody(req, res) {
  const body = await governmentBodiesService.createGovernmentBody(
    req.validated.body,
  );
  res.status(201).json(body);
}

export async function updateGovernmentBody(req, res) {
  const body = await governmentBodiesService.updateGovernmentBody(
    req.validated.params.bodyId,
    req.validated.body,
  );
  res.status(200).json(body);
}

export async function deleteGovernmentBody(req, res) {
  await governmentBodiesService.deleteGovernmentBody(
    req.validated.params.bodyId,
  );
  res.status(204).send();
}
