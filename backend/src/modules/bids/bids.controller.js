import * as service from './bids.service.js';

export async function placeBid(req, res) {
  const bid = await service.placeBid(req.user.userId, req.validated.params.listingId, req.validated.body);
  res.status(201).json(bid);
}

export async function getBidHistory(req, res) {
  const result = await service.getBidHistory(req.validated.params.listingId, req.validated.query);
  res.status(200).json(result);
}
