import {
  createAuctionSession,
  addListing,
  listPublicSessions,
  getPublicSession,
  listManagedSessions,
  getManagedSession,
  submitAuctionSession,
  approveAuctionSession,
  cancelAuctionSession,
} from './sessions.service.js';

export async function createSession(req, res) {
  const session = await createAuctionSession(
    req.user.userId,
    req.validated.body,
  );

  res.status(201).json(session);
}

export async function createListing(req, res) {
  const listing = await addListing(
    req.user.userId,
    req.validated.params.id,
    req.validated.body,
  );

  res.status(201).json(listing);
}

export async function getSessions(_req, res) {
  const sessions = await listPublicSessions();

  res.status(200).json(sessions);
}

export async function getSessionDetails(req, res) {
  const session = await getPublicSession(req.validated.params.id);

  res.status(200).json(session);
}

export async function getManagementSessions(req, res) {
  const sessions = await listManagedSessions(req.user);

  res.status(200).json(sessions);
}

export async function getManagementSessionDetails(req, res) {
  const session = await getManagedSession(req.user, req.validated.params.id);

  res.status(200).json(session);
}

export async function submitSession(req, res) {
  const session = await submitAuctionSession(
    req.user.userId,
    req.validated.params.id,
  );

  res.status(200).json(session);
}

export async function approveSession(req, res) {
  const session = await approveAuctionSession(
    req.user.userId,
    req.validated.params.id,
  );

  res.status(200).json(session);
}

export async function cancelSession(req, res) {
  const session = await cancelAuctionSession(
    req.user.userId,
    req.validated.params.id,
  );

  res.status(200).json(session);
}
