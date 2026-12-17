import {
  createAuctionSession,
  updateDraftSession,
  deleteDraftSession,
  addListing,
  updateDraftListing,
  deleteDraftListing,
  listPublicSessions,
  getPublicSession,
  listManagedSessions,
  getManagedSession,
  submitAuctionSession,
  approveAuctionSession,
  returnAuctionSession,
  joinSessionMonitoring,
  leaveSessionMonitoring,
  suspendAuctionSession,
  resumeAuctionSession,
  extendAuctionSession,
  cancelAuctionSession,
} from './sessions.service.js';

export async function createSession(req, res) {
  const session = await createAuctionSession(
    req.user.userId,
    req.validated.body,
  );
  res.status(201).json(session);
}

export async function updateSession(req, res) {
  const session = await updateDraftSession(
    req.user.userId,
    req.validated.params.id,
    req.validated.body,
  );
  res.status(200).json(session);
}

export async function deleteSession(req, res) {
  await deleteDraftSession(req.user.userId, req.validated.params.id);
  res.status(204).send();
}

export async function createListing(req, res) {
  const listing = await addListing(
    req.user.userId,
    req.validated.params.id,
    req.validated.body,
  );
  res.status(201).json(listing);
}

export async function updateListing(req, res) {
  const listing = await updateDraftListing(
    req.user.userId,
    req.validated.params.id,
    req.validated.params.listingId,
    req.validated.body,
  );
  res.status(200).json(listing);
}

export async function deleteListing(req, res) {
  await deleteDraftListing(
    req.user.userId,
    req.validated.params.id,
    req.validated.params.listingId,
  );
  res.status(204).send();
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

export async function returnSession(req, res) {
  const session = await returnAuctionSession(
    req.user.userId,
    req.validated.params.id,
    req.validated.body.reason,
  );
  res.status(200).json(session);
}

export async function joinSessionMonitor(req, res) {
  const monitor = await joinSessionMonitoring(
    req.user.userId,
    req.validated.params.id,
  );
  res.status(200).json(monitor);
}

export async function leaveSessionMonitor(req, res) {
  await leaveSessionMonitoring(req.user.userId, req.validated.params.id);
  res.status(204).send();
}

export async function suspendSession(req, res) {
  const session = await suspendAuctionSession(
    req.user.userId,
    req.validated.params.id,
    req.validated.body.reason,
  );
  res.status(200).json(session);
}

export async function resumeSession(req, res) {
  const session = await resumeAuctionSession(
    req.user.userId,
    req.validated.params.id,
    req.validated.body,
  );
  res.status(200).json(session);
}

export async function extendSession(req, res) {
  const session = await extendAuctionSession(
    req.user.userId,
    req.validated.params.id,
    req.validated.body,
  );
  res.status(200).json(session);
}

export async function cancelSession(req, res) {
  const session = await cancelAuctionSession(
    req.user.userId,
    req.validated.params.id,
    req.validated.body.reason,
  );
  res.status(200).json(session);
}
