import * as bidsService from './bids.service.js';

export async function placeBid(req, res) {
  const bidderId = req.user.userId;
  const data = req.validated.body;

  const bid = await bidsService.placeBid(
    bidderId,
    data,
  );

  res.status(201).json(bid);
}

export async function getCurrentBid(req, res) {
  const { id } = req.validated.params;

  const currentBid = await bidsService.getCurrentBid(id);

  res.status(200).json(currentBid);
}

export async function getBidHistory(req, res) {
  const { id } = req.validated.params;
  const pagination = req.validated.query;

  const history = await bidsService.getBidHistory(
    id,
    pagination,
  );

  res.status(200).json(history);
}
