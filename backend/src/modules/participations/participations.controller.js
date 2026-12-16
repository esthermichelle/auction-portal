import * as service from './participations.service.js';

export async function register(req, res) {
  const result = await service.registerForSession(req.user.userId, req.validated.params.sessionId);
  res.status(201).json(result);
}

export async function getMyParticipation(req, res) {
  const result = await service.getMyParticipation(req.user.userId, req.validated.params.sessionId);
  res.status(200).json(result);
}

export async function getMyParticipations(req, res) {
  const result = await service.getMyParticipations(req.user.userId, req.validated.query);
  res.status(200).json(result);
}
