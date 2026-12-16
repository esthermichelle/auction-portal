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

export async function getSessions(req, res) {
  res.status(200).json(await listPublicSessions(req.validated.query));
}

export async function getSessionDetails(req, res) {
  res.status(200).json(await getPublicSession(req.validated.params.id));
}

export async function getManagementSessions(req, res) {
  res
    .status(200)
    .json(await listManagedSessions(req.user, req.validated.query));
}

export async function getManagementSessionDetails(req, res) {
  res
    .status(200)
    .json(await getManagedSession(req.user, req.validated.params.id));
}

export async function submitSession(req, res) {
  res
    .status(200)
    .json(await submitAuctionSession(req.user.userId, req.validated.params.id));
}

export async function approveSession(req, res) {
  res
    .status(200)
    .json(
      await approveAuctionSession(req.user.userId, req.validated.params.id),
    );
}

export async function cancelSession(req, res) {
  const session = await cancelAuctionSession(
    req.user.userId,
    req.validated.params.id,
    req.validated.body.reason,
  );
  res.status(200).json(session);
}
