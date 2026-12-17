import { pool } from '../../db/pool.js';

// --- Managerial Reports ---

// Aggregates PAID listings once so completed sales revenue, winning price
// distribution, and price uplift always cover the exact same cohort.
export async function getPaidSalesSummary(
  { from = null, to = null } = {},
  client = pool,
) {
  const { rows } = await client.query(
    `SELECT
       COUNT(*)::int AS paid_listing_count,
       ROUND(COALESCE(SUM(winning_price), 0), 2) AS completed_sales_revenue,
       MIN(winning_price) AS min_winning_price,
       MAX(winning_price) AS max_winning_price,
       ROUND(AVG(winning_price), 2) AS avg_winning_price,
       ROUND(
         MIN(((winning_price - starting_price) / starting_price) * 100),
         2
       ) AS min_uplift_percent,
       ROUND(
         MAX(((winning_price - starting_price) / starting_price) * 100),
         2
       ) AS max_uplift_percent,
       ROUND(
         AVG(((winning_price - starting_price) / starting_price) * 100),
         2
       ) AS avg_uplift_percent
     FROM auction_listing
     WHERE listing_status = 'PAID'
       AND ($1::timestamptz IS NULL OR win_date >= $1)
       AND ($2::timestamptz IS NULL OR win_date <= $2)`,
    [from, to],
  );

  const row = rows[0];
  return {
    paidListingCount: row.paid_listing_count,
    completedSalesRevenue: row.completed_sales_revenue,
    minWinningPrice: row.min_winning_price,
    maxWinningPrice: row.max_winning_price,
    avgWinningPrice: row.avg_winning_price,
    minUpliftPercent: row.min_uplift_percent,
    maxUpliftPercent: row.max_uplift_percent,
    avgUpliftPercent: row.avg_uplift_percent,
  };
}

export async function getInstallmentRevenueSummary(
  { from = null, to = null } = {},
  client = pool,
) {
  const { rows } = await client.query(
    `SELECT
       ROUND(
         COALESCE(
           SUM(amount) FILTER (
             WHERE payment_status = 'PAID'
               AND ($1::timestamptz IS NULL OR payment_date >= $1)
               AND ($2::timestamptz IS NULL OR payment_date <= $2)
           ),
           0
         ),
         2
       ) AS collected_installment_revenue,
       ROUND(
         COALESCE(
           SUM(amount) FILTER (
             WHERE payment_status = 'PENDING'
               AND ($1::timestamptz IS NULL OR due_date >= $1)
               AND ($2::timestamptz IS NULL OR due_date <= $2)
           ),
           0
         ),
         2
       ) AS pending_installment_receivables
     FROM payment
     WHERE payment_type IN ('DOWN_PAYMENT', 'FINAL_BALANCE')`,
    [from, to],
  );

  const row = rows[0];
  return {
    collectedInstallmentRevenue: row.collected_installment_revenue,
    pendingInstallmentReceivables: row.pending_installment_receivables,
  };
}

export async function getBiddingCompetitivenessSummary(
  { from = null, to = null } = {},
  client = pool,
) {
  const [totalBidsRes, closedListingsRes] = await Promise.all([
    client.query(
      `SELECT COUNT(*)::int AS total_bids
       FROM bid
       WHERE ($1::timestamptz IS NULL OR bid_timestamp >= $1)
         AND ($2::timestamptz IS NULL OR bid_timestamp <= $2)`,
      [from, to],
    ),
    client.query(
      `SELECT
         COUNT(*)::int AS closed_listing_count,
         ROUND(AVG(listing_bids.bid_count), 2) AS avg_bids_per_closed_listing,
         MAX(listing_bids.bid_count)::int AS max_bids_on_single_listing,
         MIN(listing_bids.bid_count) FILTER (
           WHERE listing_bids.bid_count > 0
         )::int AS min_bids_on_won_listing
       FROM (
         SELECT
           al.listing_id,
           COUNT(b.bid_id)::int AS bid_count
         FROM auction_listing al
         JOIN auction_session s ON s.session_id = al.session_id
         LEFT JOIN bid b ON b.listing_id = al.listing_id
         WHERE s.session_status = 'CLOSED'
           AND ($1::timestamptz IS NULL OR s.end_time >= $1)
           AND ($2::timestamptz IS NULL OR s.end_time <= $2)
         GROUP BY al.listing_id
       ) listing_bids`,
      [from, to],
    ),
  ]);

  const closedRow = closedListingsRes.rows[0];
  return {
    totalBids: totalBidsRes.rows[0].total_bids,
    closedListingCount: closedRow.closed_listing_count,
    avgBidsPerClosedListing: closedRow.avg_bids_per_closed_listing,
    maxBidsOnSingleListing: closedRow.max_bids_on_single_listing,
    minBidsOnWonListing: closedRow.min_bids_on_won_listing,
  };
}

// NULLIF(..., 0) prevents division-by-zero and returns NULL when no listings
// have reached a terminal status yet.
export async function getLotConversionSummary(
  { from = null, to = null } = {},
  client = pool,
) {
  const { rows } = await client.query(
    `SELECT
       counts.concluded_count,
       counts.paid_count,
       counts.unsold_count,
       counts.rejected_count,
       counts.defaulted_count,
       counts.cancelled_count,
       counts.pending_approval_count,
       counts.awaiting_down_payment_count,
       counts.awaiting_final_payment_count,
       ROUND(
         counts.paid_count::numeric * 100 / NULLIF(counts.concluded_count, 0),
         2
       ) AS sell_through_rate_percent,
       ROUND(
         counts.unsold_count::numeric * 100 / NULLIF(counts.concluded_count, 0),
         2
       ) AS unsold_rate_percent,
       ROUND(
         counts.rejected_count::numeric * 100 / NULLIF(counts.concluded_count, 0),
         2
       ) AS rejected_rate_percent,
       ROUND(
         counts.defaulted_count::numeric * 100 / NULLIF(counts.concluded_count, 0),
         2
       ) AS defaulted_rate_percent,
       ROUND(
         counts.cancelled_count::numeric * 100 / NULLIF(counts.concluded_count, 0),
         2
       ) AS cancelled_rate_percent
     FROM (
       SELECT
         COUNT(*) FILTER (
           WHERE al.listing_status IN (
             'PAID', 'UNSOLD', 'REJECTED', 'DEFAULTED', 'CANCELLED'
           )
         )::int AS concluded_count,
         COUNT(*) FILTER (WHERE al.listing_status = 'PAID')::int AS paid_count,
         COUNT(*) FILTER (WHERE al.listing_status = 'UNSOLD')::int AS unsold_count,
         COUNT(*) FILTER (WHERE al.listing_status = 'REJECTED')::int AS rejected_count,
         COUNT(*) FILTER (WHERE al.listing_status = 'DEFAULTED')::int AS defaulted_count,
         COUNT(*) FILTER (WHERE al.listing_status = 'CANCELLED')::int AS cancelled_count,
         COUNT(*) FILTER (
           WHERE al.listing_status = 'PENDING_APPROVAL'
         )::int AS pending_approval_count,
         COUNT(*) FILTER (
           WHERE al.listing_status = 'AWAITING_DOWN_PAYMENT'
         )::int AS awaiting_down_payment_count,
         COUNT(*) FILTER (
           WHERE al.listing_status = 'AWAITING_FINAL_PAYMENT'
         )::int AS awaiting_final_payment_count
       FROM auction_listing al
       JOIN auction_session s ON s.session_id = al.session_id
       WHERE ($1::timestamptz IS NULL OR s.start_time >= $1)
         AND ($2::timestamptz IS NULL OR s.start_time <= $2)
     ) counts`,
    [from, to],
  );

  const row = rows[0];
  return {
    concludedCount: row.concluded_count,
    paidCount: row.paid_count,
    unsoldCount: row.unsold_count,
    rejectedCount: row.rejected_count,
    defaultedCount: row.defaulted_count,
    cancelledCount: row.cancelled_count,
    pendingApprovalCount: row.pending_approval_count,
    awaitingDownPaymentCount: row.awaiting_down_payment_count,
    awaitingFinalPaymentCount: row.awaiting_final_payment_count,
    sellThroughRatePercent: row.sell_through_rate_percent,
    unsoldRatePercent: row.unsold_rate_percent,
    rejectedRatePercent: row.rejected_rate_percent,
    defaultedRatePercent: row.defaulted_rate_percent,
    cancelledRatePercent: row.cancelled_rate_percent,
  };
}

export async function getDefaultsAndForfeituresSummary(
  { from = null, to = null } = {},
  client = pool,
) {
  const [defaultRateRes, forfeitedTotalsRes] = await Promise.all([
    client.query(
      `SELECT
         COUNT(*)::int AS approved_listing_count,
         COUNT(*) FILTER (
           WHERE listing_status = 'DEFAULTED'
         )::int AS defaulted_listing_count,
         ROUND(
           COUNT(*) FILTER (WHERE listing_status = 'DEFAULTED')::numeric * 100
           / NULLIF(COUNT(*), 0),
           2
         ) AS default_rate_percent
       FROM auction_listing
       WHERE approval_status = 'APPROVED'
         AND ($1::timestamptz IS NULL OR approval_date >= $1)
         AND ($2::timestamptz IS NULL OR approval_date <= $2)`,
      [from, to],
    ),
    // Sum forfeited down payments and forfeited deposits in SQL NUMERIC so JS
    // floats never touch monetary addition.
    client.query(
      `SELECT
         totals.forfeited_down_payments_total,
         totals.forfeited_deposits_total,
         ROUND(
           totals.forfeited_down_payments_total + totals.forfeited_deposits_total,
           2
         ) AS total_forfeited_funds
       FROM (
         SELECT
           ROUND(
             COALESCE((
               SELECT SUM(p.amount)
               FROM payment p
               WHERE p.payment_type = 'DOWN_PAYMENT'
                 AND p.payment_status = 'FORFEITED'
                 AND ($1::timestamptz IS NULL OR p.payment_date >= $1)
                 AND ($2::timestamptz IS NULL OR p.payment_date <= $2)
             ), 0),
             2
           ) AS forfeited_down_payments_total,
           ROUND(
             COALESCE((
               SELECT SUM(s.deposit_amount)
               FROM participates_in pi
               JOIN auction_session s ON s.session_id = pi.session_id
               WHERE pi.refund_status = 'FORFEITED'
                 AND ($1::timestamptz IS NULL OR pi.register_date >= $1)
                 AND ($2::timestamptz IS NULL OR pi.register_date <= $2)
             ), 0),
             2
           ) AS forfeited_deposits_total
       ) totals`,
      [from, to],
    ),
  ]);

  const rateRow = defaultRateRes.rows[0];
  const forfeitedRow = forfeitedTotalsRes.rows[0];
  return {
    approvedListingCount: rateRow.approved_listing_count,
    defaultedListingCount: rateRow.defaulted_listing_count,
    defaultRatePercent: rateRow.default_rate_percent,
    forfeitedDownPaymentsTotal: forfeitedRow.forfeited_down_payments_total,
    forfeitedDepositsTotal: forfeitedRow.forfeited_deposits_total,
    totalForfeitedFunds: forfeitedRow.total_forfeited_funds,
  };
}

// Live snapshot: ignores from/to so held/eligible balances always show current liability.
// Session deposit MIN/MAX/AVG runs in its own query so sessions with many bidders
// are counted once per session rather than weighted by participant count.
export async function getSecurityDepositsSnapshot(client = pool) {
  const [holdTotalsRes, sessionDepositRes] = await Promise.all([
    client.query(
      `SELECT
         COUNT(*) FILTER (WHERE pi.refund_status = 'HELD')::int AS held_count,
         ROUND(
           COALESCE(SUM(s.deposit_amount) FILTER (WHERE pi.refund_status = 'HELD'), 0),
           2
         ) AS held_total,
         COUNT(*) FILTER (WHERE pi.refund_status = 'ELIGIBLE')::int AS eligible_count,
         ROUND(
           COALESCE(SUM(s.deposit_amount) FILTER (WHERE pi.refund_status = 'ELIGIBLE'), 0),
           2
         ) AS eligible_total,
         COUNT(*) FILTER (WHERE pi.refund_status = 'REFUNDED')::int AS refunded_count,
         ROUND(
           COALESCE(SUM(s.deposit_amount) FILTER (WHERE pi.refund_status = 'REFUNDED'), 0),
           2
         ) AS refunded_total,
         COUNT(*) FILTER (WHERE pi.refund_status = 'FORFEITED')::int AS forfeited_count,
         ROUND(
           COALESCE(SUM(s.deposit_amount) FILTER (WHERE pi.refund_status = 'FORFEITED'), 0),
           2
         ) AS forfeited_total
       FROM participates_in pi
       JOIN auction_session s ON s.session_id = pi.session_id`,
    ),
    client.query(
      `SELECT
         MIN(deposit_amount) AS min_session_deposit,
         MAX(deposit_amount) AS max_session_deposit,
         ROUND(AVG(deposit_amount), 2) AS avg_session_deposit
       FROM auction_session`,
    ),
  ]);

  const holdRow = holdTotalsRes.rows[0];
  const sessionRow = sessionDepositRes.rows[0];
  return {
    heldCount: holdRow.held_count,
    heldTotal: holdRow.held_total,
    eligibleCount: holdRow.eligible_count,
    eligibleTotal: holdRow.eligible_total,
    refundedCount: holdRow.refunded_count,
    refundedTotal: holdRow.refunded_total,
    forfeitedCount: holdRow.forfeited_count,
    forfeitedTotal: holdRow.forfeited_total,
    minSessionDeposit: sessionRow.min_session_deposit,
    maxSessionDeposit: sessionRow.max_session_deposit,
    avgSessionDeposit: sessionRow.avg_session_deposit,
  };
}

// Live snapshot: explicit aggregates only (never SELECT * on users).
export async function getUsersAndVerificationSnapshot(client = pool) {
  const { rows } = await client.query(
    `SELECT
       COUNT(*)::int AS total_users,
       COUNT(*) FILTER (WHERE u.user_role = 'ADMIN')::int AS admin_count,
       COUNT(*) FILTER (WHERE u.user_role = 'SELLER')::int AS seller_count,
       COUNT(*) FILTER (WHERE u.user_role = 'BIDDER')::int AS bidder_count,
       COUNT(*) FILTER (WHERE b.bidder_type = 'INDIVIDUAL')::int AS individual_bidder_count,
       COUNT(*) FILTER (WHERE b.bidder_type = 'DEALER')::int AS dealer_bidder_count,
       COUNT(*) FILTER (WHERE b.verification_status = 'VERIFIED')::int AS verified_bidder_count,
       COUNT(*) FILTER (WHERE b.verification_status = 'PENDING')::int AS pending_bidder_count,
       COUNT(*) FILTER (WHERE b.verification_status = 'REJECTED')::int AS rejected_bidder_count,
       COUNT(*) FILTER (WHERE b.verification_status = 'EXPIRED')::int AS expired_bidder_count,
       ROUND(
         COUNT(*) FILTER (WHERE b.verification_status = 'VERIFIED')::numeric * 100
         / NULLIF(COUNT(b.user_id), 0),
         2
       ) AS verification_approval_rate_percent,
       COUNT(*) FILTER (WHERE u.account_status = 'ACTIVE')::int AS active_account_count,
       COUNT(*) FILTER (WHERE u.account_status = 'SUSPENDED')::int AS suspended_account_count,
       COUNT(*) FILTER (WHERE u.account_status = 'BANNED')::int AS banned_account_count,
       COUNT(*) FILTER (WHERE u.account_status = 'DEFAULTED')::int AS defaulted_account_count
     FROM users u
     LEFT JOIN bidder b ON b.user_id = u.user_id`,
  );

  const row = rows[0];
  return {
    totalUsers: row.total_users,
    roles: {
      admin: row.admin_count,
      seller: row.seller_count,
      bidder: row.bidder_count,
    },
    bidderTypes: {
      individual: row.individual_bidder_count,
      dealer: row.dealer_bidder_count,
    },
    verificationStatuses: {
      verified: row.verified_bidder_count,
      pending: row.pending_bidder_count,
      rejected: row.rejected_bidder_count,
      expired: row.expired_bidder_count,
    },
    verificationApprovalRatePercent: row.verification_approval_rate_percent,
    accountStatuses: {
      active: row.active_account_count,
      suspended: row.suspended_account_count,
      banned: row.banned_account_count,
      defaulted: row.defaulted_account_count,
    },
  };
}
