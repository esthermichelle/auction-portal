import crypto from 'node:crypto';
import { LISTING_STATUSES, USER_ROLES } from '../../config/constants.js';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import {
  buildPaginationMeta,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
} from '../../utils/common.schema.js';
import * as listingsRepository from '../listings/listings.repository.js';
import * as lotsRepository from '../lots/lots.repository.js';
import { buildReleasePassHtml } from './release-pass.document.js';
import * as releasePassesRepository from './release-passes.repository.js';

const MAX_CODE_GENERATION_ATTEMPTS = 5;

function generateReleasePassCode() {
  return `RP-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

function toPublicReleasePass(record, lot) {
  const publicPass = {
    releasePassId: record.releasePassId,
    releasePassCode: record.releasePassCode,
    issueDate: record.issueDate,
    releaseStatus: record.releaseStatus,
    sellerId: record.sellerId,
    listingId: record.listingId,
    sessionId: record.sessionId,
    lotId: record.lotId,
    lotType: record.lotType,
    winnerBidderId: record.winnerBidderId,
    winningPrice: record.winningPrice,
  };
  return lot === undefined ? publicPass : { ...publicPass, lot };
}

async function insertWithUniqueCode({ sellerId, listingId }, client) {
  for (let attempt = 0; attempt < MAX_CODE_GENERATION_ATTEMPTS; attempt += 1) {
    const releasePassCode = generateReleasePassCode();
    try {
      const inserted = await releasePassesRepository.insertReleasePass(
        { releasePassCode, sellerId, listingId },
        client,
      );
      if (inserted) {
        return inserted;
      }
    } catch (err) {
      if (err?.code === '23505') {
        throw new AppError(
          409,
          'Release pass has already been issued for this listing',
        );
      }
      throw err;
    }
  }

  throw new AppError(
    500,
    'Unable to generate a unique release pass code. Please try again.',
  );
}

export async function issueReleasePass(sellerId, listingId) {
  return withTransaction(async (client) => {
    const sessionId = await listingsRepository.findListingSessionId(
      listingId,
      client,
    );
    if (!sessionId) {
      throw new AppError(404, 'Auction listing not found');
    }

    // Lock order: AUCTION_SESSION (FOR SHARE) -> AUCTION_LISTING -> LOT.
    const session = await listingsRepository.lockSessionForDecision(
      sessionId,
      client,
    );
    if (!session) {
      throw new AppError(404, 'Auction session not found');
    }
    if (String(session.sellerId) !== String(sellerId)) {
      throw new AppError(403, 'You do not own this auction session');
    }

    const listing = await listingsRepository.lockListingForDecision(
      sessionId,
      listingId,
      client,
    );
    if (!listing) {
      throw new AppError(404, 'Auction listing not found');
    }

    const lockedLot = await lotsRepository.lockLotById(listing.lotId, client);
    if (!lockedLot) {
      throw new AppError(404, 'Lot not found');
    }

    // Intentionally does not check winner account_status so already-PAID lots
    // remain releasable even if the bidder later defaults on another lot.
    if (listing.listingStatus !== LISTING_STATUSES.PAID) {
      throw new AppError(
        409,
        'Release pass can only be issued for a paid listing',
      );
    }

    const existing = await releasePassesRepository.findReleasePassByListingId(
      listingId,
      client,
    );
    if (existing) {
      throw new AppError(
        409,
        'Release pass has already been issued for this listing',
      );
    }

    const inserted = await insertWithUniqueCode(
      { sellerId, listingId },
      client,
    );
    await releasePassesRepository.markLotItemsReleased(listing.lotId, client);

    const lot = await lotsRepository.findLotById(listing.lotId, client);

    return {
      ...inserted,
      sessionId: listing.sessionId,
      lotId: listing.lotId,
      lotType: lockedLot.lotType,
      winnerBidderId: listing.winnerBidderId,
      winningPrice: listing.winningPrice,
      lot,
    };
  });
}

export async function getReleasePassByListing(user, listingId) {
  const pass =
    await releasePassesRepository.findReleasePassByListingId(listingId);
  if (!pass) {
    throw new AppError(404, 'Release pass not found');
  }

  if (
    user.userRole === USER_ROLES.BIDDER &&
    String(pass.winnerBidderId) !== String(user.userId)
  ) {
    throw new AppError(403, 'You do not have access to this release pass');
  }

  if (
    user.userRole === USER_ROLES.SELLER &&
    String(pass.sessionSellerId) !== String(user.userId)
  ) {
    throw new AppError(403, 'You do not own this auction session');
  }

  const lot = await lotsRepository.findLotById(pass.lotId);
  return toPublicReleasePass(pass, lot);
}

export async function listMyReleasePasses(
  bidderId,
  { page = DEFAULT_PAGE, limit = DEFAULT_LIMIT } = {},
) {
  const offset = ((BigInt(page) - 1n) * BigInt(limit)).toString();
  const { items, totalItems } =
    await releasePassesRepository.listReleasePassesByBidder(bidderId, {
      limit,
      offset,
    });

  return {
    data: items.map((item) => toPublicReleasePass(item)),
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}

export async function verifyReleasePassCode(user, code) {
  const pass = await releasePassesRepository.findReleasePassByCode(code);
  if (!pass) {
    throw new AppError(404, 'Release pass not found');
  }

  if (
    user.userRole === USER_ROLES.SELLER &&
    String(pass.sessionSellerId) !== String(user.userId)
  ) {
    throw new AppError(
      403,
      'You do not own the auction session for this release pass',
    );
  }

  const lot = await lotsRepository.findLotById(pass.lotId);
  return toPublicReleasePass(pass, lot);
}

/**
 * Same access rules as getReleasePassByListing (winner, owning seller,
 * admin), rendered as an Arabic PDF.
 */
export async function getReleasePassPdf(user, listingId, pdfRenderer) {
  const pass = await getReleasePassByListing(user, listingId);
  const parties =
    await releasePassesRepository.findReleasePassParties(listingId);
  if (!parties) {
    throw new AppError(404, 'Release pass not found');
  }

  const html = buildReleasePassHtml({ pass, lot: pass.lot, ...parties });
  const pdf = await pdfRenderer.render(html);
  return { pdf, fileName: `release-pass-${pass.releasePassCode}.pdf` };
}
