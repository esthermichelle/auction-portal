import { pool } from '../../src/db/pool.js';
import { createSession as createAuthSession } from '../../src/modules/auth/auth.repository.js';
import {
  generateSessionTokens,
  getSessionCookieName,
} from '../../src/modules/auth/session.utils.js';
import { approveWinner } from '../../src/modules/listings/listings.service.js';
import { registerBidder } from './bids-fixtures.js';
import {
  createBidder,
  createListing,
  createLot,
  createSeller,
  createSession,
} from './factories.js';

export async function createAuth(userId) {
  const tokens = generateSessionTokens();
  await createAuthSession({
    sessionId: tokens.sessionId,
    secretHash: tokens.secretHash,
    csrfToken: tokens.csrfToken,
    userId,
    absoluteTimeoutHours: 8,
  });

  return {
    sessionId: tokens.sessionId,
    cookie: `${getSessionCookieName('test')}=${tokens.cookieValue}`,
    csrfToken: tokens.csrfToken,
  };
}

export async function seedWonListing({
  bidderOverrides = {},
  winningPrice = '100000.00',
  session: existingSession = null,
  bidder: existingBidder = null,
  seller: existingSeller = null,
  register = true,
  approve = true,
} = {}) {
  const seller = existingSeller ?? (await createSeller());
  const bidder = existingBidder ?? (await createBidder(bidderOverrides));
  const session =
    existingSession ??
    (await createSession({
      sellerId: seller.userId,
      sessionStatus: 'CLOSED',
      depositAmount: '5000.00',
      startTime: '2026-01-01T10:00:00.000Z',
      endTime: '2026-01-01T12:00:00.000Z',
    }));

  if (register) {
    await registerBidder(bidder.userId, session.sessionId, {
      refundStatus: 'HELD',
      depositAmount: '5000.00',
    });
  }

  const lot = await createLot({ lotStatus: 'LISTED' });
  const listing = await createListing({
    sessionId: session.sessionId,
    lotId: lot.lotId,
    startingPrice: '10000.00',
    minBidIncrement: '500.00',
    listingStatus: 'PENDING_APPROVAL',
  });

  await pool.query(
    `UPDATE auction_listing
     SET winner_bidder_id = $2,
         winning_price = $3,
         win_date = '2026-01-01T12:00:05.000Z',
         approval_status = 'PENDING'
     WHERE listing_id = $1`,
    [listing.listingId, bidder.userId, winningPrice],
  );

  if (!approve) {
    return {
      seller,
      bidder,
      session,
      lot,
      listing,
      downPayment: null,
      finalBalance: null,
    };
  }

  const { payments } = await approveWinner(seller.userId, listing.listingId);
  const downPayment = payments.find((p) => p.paymentType === 'DOWN_PAYMENT');
  const finalBalance = payments.find((p) => p.paymentType === 'FINAL_BALANCE');

  return { seller, bidder, session, lot, listing, downPayment, finalBalance };
}

export async function expirePayment(paymentId, secondsAgo = 60) {
  await pool.query(
    `UPDATE payment
     SET due_date = NOW() - make_interval(secs => $2::int)
     WHERE payment_id = $1`,
    [paymentId, secondsAgo],
  );
}

export async function findPaymentsForListing(listingId) {
  const { rows } = await pool.query(
    `SELECT
       payment_id,
       payment_type,
       payment_status,
       payment_date,
       transaction_reference,
       amount
     FROM payment
     WHERE listing_id = $1
     ORDER BY payment_id ASC`,
    [listingId],
  );
  return rows;
}

export async function findAutoDefaultAuditLogs(userId) {
  const { rows } = await pool.query(
    `SELECT
       a.log_id,
       a.log_type,
       a.actor_type,
       a.action_type,
       a.action_description,
       a.admin_id,
       ul.target_user_id,
       ul.previous_account_status,
       ul.new_account_status
     FROM audit_log a
     INNER JOIN user_log ul ON ul.log_id = a.log_id
     WHERE ul.target_user_id = $1
       AND a.action_type = 'AUTO_DEFAULT_BIDDER'
     ORDER BY a.log_id ASC`,
    [userId],
  );
  return rows;
}
