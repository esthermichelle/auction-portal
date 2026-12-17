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

// --- Detailed Statistical Reports ---

const SORT_DIRECTIONS = Object.freeze({
  asc: 'ASC',
  desc: 'DESC',
});

const SESSIONS_PERFORMANCE_SORT_COLUMNS = Object.freeze({
  startTime: 's.start_time',
  endTime: 's.end_time',
  participantCount: 'participant_count',
  listingCount: 'listing_count',
  paidListingCount: 'paid_listing_count',
  realizedRevenue: 'realized_revenue',
  avgWinningPrice: 'avg_winning_price',
});

const INVENTORY_BY_STORAGE_SITE_SORT_COLUMNS = Object.freeze({
  yardName: 'ss.yard_name',
  totalLots: 'total_lots',
  availableLots: 'available_lots',
  listedLots: 'listed_lots',
  soldLots: 'sold_lots',
  carItemCount: 'car_item_count',
  scrapItemCount: 'scrap_item_count',
  totalScrapWeight: 'total_scrap_weight',
});

const BIDDER_ACTIVITY_SORT_COLUMNS = Object.freeze({
  displayName: 'display_name',
  sessionsJoined: 'sessions_joined',
  bidsPlaced: 'bids_placed',
  lotsWon: 'lots_won',
  lotsPaid: 'lots_paid',
  lotsDefaulted: 'lots_defaulted',
  totalSpent: 'total_spent',
  maxWinningPrice: 'max_winning_price',
});

const SELLER_PERFORMANCE_SORT_COLUMNS = Object.freeze({
  sellerName: 'seller_name',
  sessionsCreated: 'sessions_created',
  listingsManaged: 'listings_managed',
  paidListings: 'paid_listings',
  realizedRevenue: 'realized_revenue',
  releasePassesIssued: 'release_passes_issued',
});

// SQL placeholders ($1, $2) only bind values, never column names or ASC/DESC,
// so sorting always maps validated keys through hardcoded allowlists.
function resolveOrderBy(sortBy, sortOrder, allowedColumns) {
  const column = allowedColumns[sortBy];
  const direction = SORT_DIRECTIONS[sortOrder];

  if (!column || !direction) {
    throw new TypeError(
      `Invalid report sort configuration: ${sortBy} ${sortOrder}`,
    );
  }

  return `${column} ${direction} NULLS LAST`;
}

function buildWhereClause(filterPairs) {
  const conditions = [];
  const params = [];

  for (const [clauseTemplate, value] of filterPairs) {
    if (value === undefined || value === null) {
      continue;
    }
    params.push(value);
    conditions.push(clauseTemplate.replace('?', `$${params.length}`));
  }

  const whereSql =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereSql, params };
}

// Counts participants in a one-line subquery so joining participates_in never
// multiplies auction_listing rows and inflates realized_revenue.
export async function findSessionsPerformanceReport(
  filters,
  { sortBy, sortOrder, limit, offset },
  client = pool,
) {
  const { whereSql, params } = buildWhereClause([
    ['s.session_status = ?', filters.sessionStatus],
    ['s.session_type = ?', filters.sessionType],
    ['s.seller_id = ?', filters.sellerId],
    ['s.start_time >= ?::timestamptz', filters.from],
    ['s.start_time <= ?::timestamptz', filters.to],
  ]);

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total_items
     FROM auction_session s
     ${whereSql}`,
    params,
  );
  const totalItems = countRes.rows[0].total_items;

  if (totalItems === 0) {
    return { items: [], totalItems: 0 };
  }

  const orderBySql = resolveOrderBy(
    sortBy,
    sortOrder,
    SESSIONS_PERFORMANCE_SORT_COLUMNS,
  );
  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}::bigint`;

  const { rows } = await client.query(
    `SELECT
       s.session_id,
       s.session_type,
       s.session_status,
       s.start_time,
       s.end_time,
       s.deposit_amount,
       s.seller_id,
       (sel.fname || ' ' || sel.lname) AS seller_name,
       (
         SELECT COUNT(*)::int
         FROM participates_in pi
         WHERE pi.session_id = s.session_id
       ) AS participant_count,
       COUNT(al.listing_id)::int AS listing_count,
       COUNT(al.listing_id) FILTER (WHERE al.listing_status = 'PAID')::int AS paid_listing_count,
       COUNT(al.listing_id) FILTER (WHERE al.listing_status = 'UNSOLD')::int AS unsold_listing_count,
       COUNT(al.listing_id) FILTER (WHERE al.listing_status = 'DEFAULTED')::int AS defaulted_listing_count,
       ROUND(
         COALESCE(SUM(al.winning_price) FILTER (WHERE al.listing_status = 'PAID'), 0),
         2
       ) AS realized_revenue,
       MIN(al.winning_price) FILTER (WHERE al.listing_status = 'PAID') AS min_winning_price,
       ROUND(
         AVG(al.winning_price) FILTER (WHERE al.listing_status = 'PAID'),
         2
       ) AS avg_winning_price,
       MAX(al.winning_price) FILTER (WHERE al.listing_status = 'PAID') AS max_winning_price
     FROM auction_session s
     JOIN seller sel ON sel.user_id = s.seller_id
     LEFT JOIN auction_listing al ON al.session_id = s.session_id
     ${whereSql}
     GROUP BY s.session_id, sel.user_id
     ORDER BY ${orderBySql}, s.session_id DESC
     LIMIT ${limitParam} OFFSET ${offsetParam}`,
    [...params, limit, offset],
  );

  return {
    totalItems,
    items: rows.map((row) => ({
      sessionId: row.session_id,
      sessionType: row.session_type,
      sessionStatus: row.session_status,
      startTime: row.start_time,
      endTime: row.end_time,
      depositAmount: row.deposit_amount,
      sellerId: row.seller_id,
      sellerName: row.seller_name,
      participantCount: row.participant_count,
      listingCount: row.listing_count,
      paidListingCount: row.paid_listing_count,
      unsoldListingCount: row.unsold_listing_count,
      defaultedListingCount: row.defaulted_listing_count,
      realizedRevenue: row.realized_revenue,
      minWinningPrice: row.min_winning_price,
      avgWinningPrice: row.avg_winning_price,
      maxWinningPrice: row.max_winning_price,
    })),
  };
}

// Groups by storage_site (one yard per lot) and filters lotType in the LEFT JOIN
// so yards with zero matching lots still appear with 0 counts.
export async function findInventoryByStorageSiteReport(
  { lotType = null } = {},
  { sortBy, sortOrder, limit, offset },
  client = pool,
) {
  const countRes = await client.query(
    'SELECT COUNT(*)::int AS total_items FROM storage_site',
  );
  const totalItems = countRes.rows[0].total_items;

  if (totalItems === 0) {
    return { items: [], totalItems: 0 };
  }

  const orderBySql = resolveOrderBy(
    sortBy,
    sortOrder,
    INVENTORY_BY_STORAGE_SITE_SORT_COLUMNS,
  );

  const { rows } = await client.query(
    `SELECT
       ss.yard_id,
       ss.yard_name,
       ss.location,
       COUNT(DISTINCT l.lot_id)::int AS total_lots,
       COUNT(DISTINCT l.lot_id) FILTER (WHERE l.lot_status = 'AVAILABLE')::int AS available_lots,
       COUNT(DISTINCT l.lot_id) FILTER (WHERE l.lot_status = 'LISTED')::int AS listed_lots,
       COUNT(DISTINCT l.lot_id) FILTER (WHERE l.lot_status = 'SOLD')::int AS sold_lots,
       COUNT(c.item_id)::int AS car_item_count,
       COUNT(sc.item_id)::int AS scrap_item_count,
       ROUND(COALESCE(SUM(sc.estimated_weight), 0), 2) AS total_scrap_weight,
       MIN(sc.estimated_weight) AS min_scrap_weight,
       ROUND(AVG(sc.estimated_weight), 2) AS avg_scrap_weight,
       MAX(sc.estimated_weight) AS max_scrap_weight
     FROM storage_site ss
     LEFT JOIN item i ON i.yard_id = ss.yard_id
     LEFT JOIN lot l
       ON l.lot_id = i.lot_id
      AND ($1::text IS NULL OR l.lot_type = $1)
     LEFT JOIN car c
       ON c.item_id = i.item_id
      AND l.lot_id IS NOT NULL
     LEFT JOIN scrap sc
       ON sc.item_id = i.item_id
      AND l.lot_id IS NOT NULL
     GROUP BY ss.yard_id
     ORDER BY ${orderBySql}, ss.yard_id ASC
     LIMIT $2 OFFSET $3::bigint`,
    [lotType, limit, offset],
  );

  return {
    totalItems,
    items: rows.map((row) => ({
      yardId: row.yard_id,
      yardName: row.yard_name,
      location: row.location,
      totalLots: row.total_lots,
      availableLots: row.available_lots,
      listedLots: row.listed_lots,
      soldLots: row.sold_lots,
      carItemCount: row.car_item_count,
      scrapItemCount: row.scrap_item_count,
      totalScrapWeight: row.total_scrap_weight,
      minScrapWeight: row.min_scrap_weight,
      avgScrapWeight: row.avg_scrap_weight,
      maxScrapWeight: row.max_scrap_weight,
    })),
  };
}

// Counts sessions_joined and bids_placed in one-line subqueries so joining
// participates_in or bid never duplicates won auction_listing rows.
export async function findBidderActivityReport(
  filters,
  { sortBy, sortOrder, limit, offset },
  client = pool,
) {
  const { whereSql, params } = buildWhereClause([
    ['b.bidder_type = ?', filters.bidderType],
    ['b.verification_status = ?', filters.verificationStatus],
    ['u.account_status = ?', filters.accountStatus],
  ]);

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total_items
     FROM bidder b
     JOIN users u ON u.user_id = b.user_id
     ${whereSql}`,
    params,
  );
  const totalItems = countRes.rows[0].total_items;

  if (totalItems === 0) {
    return { items: [], totalItems: 0 };
  }

  const orderBySql = resolveOrderBy(
    sortBy,
    sortOrder,
    BIDDER_ACTIVITY_SORT_COLUMNS,
  );
  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}::bigint`;

  const { rows } = await client.query(
    `SELECT
       u.user_id AS bidder_id,
       CASE
         WHEN b.bidder_type = 'INDIVIDUAL' THEN ib.fname || ' ' || ib.lname
         ELSE db.company_name
       END AS display_name,
       u.email,
       b.bidder_type,
       b.verification_status,
       u.account_status,
       (
         SELECT COUNT(*)::int
         FROM participates_in pi
         WHERE pi.bidder_id = b.user_id
       ) AS sessions_joined,
       (
         SELECT COUNT(*)::int
         FROM bid bd
         WHERE bd.bidder_id = b.user_id
       ) AS bids_placed,
       COUNT(al.listing_id)::int AS lots_won,
       COUNT(al.listing_id) FILTER (WHERE al.listing_status = 'PAID')::int AS lots_paid,
       COUNT(al.listing_id) FILTER (WHERE al.listing_status = 'DEFAULTED')::int AS lots_defaulted,
       ROUND(
         COALESCE(SUM(al.winning_price) FILTER (WHERE al.listing_status = 'PAID'), 0),
         2
       ) AS total_spent,
       ROUND(
         AVG(al.winning_price) FILTER (WHERE al.listing_status = 'PAID'),
         2
       ) AS avg_winning_price,
       MAX(al.winning_price) FILTER (WHERE al.listing_status = 'PAID') AS max_winning_price
     FROM bidder b
     JOIN users u ON u.user_id = b.user_id
     LEFT JOIN individual_bidder ib ON ib.user_id = b.user_id
     LEFT JOIN dealer_bidder db ON db.user_id = b.user_id
     LEFT JOIN auction_listing al ON al.winner_bidder_id = b.user_id
     ${whereSql}
     GROUP BY u.user_id, b.user_id, ib.user_id, db.user_id
     ORDER BY ${orderBySql}, u.user_id ASC
     LIMIT ${limitParam} OFFSET ${offsetParam}`,
    [...params, limit, offset],
  );

  return {
    totalItems,
    items: rows.map((row) => ({
      bidderId: row.bidder_id,
      displayName: row.display_name,
      email: row.email,
      bidderType: row.bidder_type,
      verificationStatus: row.verification_status,
      accountStatus: row.account_status,
      sessionsJoined: row.sessions_joined,
      bidsPlaced: row.bids_placed,
      lotsWon: row.lots_won,
      lotsPaid: row.lots_paid,
      lotsDefaulted: row.lots_defaulted,
      totalSpent: row.total_spent,
      avgWinningPrice: row.avg_winning_price,
      maxWinningPrice: row.max_winning_price,
    })),
  };
}

// seller -> auction_session -> auction_listing -> release_pass (UNIQUE listing_id)
// is a pure 1->N->N->0/1 chain, so one flat GROUP BY has zero fan-out.
// Date bounds stay on the LEFT JOIN so sellers with 0 sessions in range stay visible.
export async function findSellerPerformanceReport(
  { accountStatus = null, from = null, to = null } = {},
  { sortBy, sortOrder, limit, offset },
  client = pool,
) {
  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total_items
     FROM seller sel
     JOIN users u ON u.user_id = sel.user_id
     WHERE ($1::text IS NULL OR u.account_status = $1)`,
    [accountStatus],
  );
  const totalItems = countRes.rows[0].total_items;

  if (totalItems === 0) {
    return { items: [], totalItems: 0 };
  }

  const orderBySql = resolveOrderBy(
    sortBy,
    sortOrder,
    SELLER_PERFORMANCE_SORT_COLUMNS,
  );

  const { rows } = await client.query(
    `SELECT
       u.user_id AS seller_id,
       (sel.fname || ' ' || sel.lname) AS seller_name,
       sel.department,
       sel.employee_code,
       u.account_status,
       COUNT(DISTINCT s.session_id)::int AS sessions_created,
       COUNT(al.listing_id)::int AS listings_managed,
       COUNT(al.listing_id) FILTER (WHERE al.approval_status = 'APPROVED')::int AS approved_winners,
       COUNT(al.listing_id) FILTER (WHERE al.approval_status = 'REJECTED')::int AS rejected_winners,
       COUNT(al.listing_id) FILTER (WHERE al.listing_status = 'PAID')::int AS paid_listings,
       ROUND(
         COALESCE(SUM(al.winning_price) FILTER (WHERE al.listing_status = 'PAID'), 0),
         2
       ) AS realized_revenue,
       COUNT(rp.release_pass_id)::int AS release_passes_issued
     FROM seller sel
     JOIN users u ON u.user_id = sel.user_id
     LEFT JOIN auction_session s
       ON s.seller_id = sel.user_id
      AND ($2::timestamptz IS NULL OR s.start_time >= $2)
      AND ($3::timestamptz IS NULL OR s.start_time <= $3)
     LEFT JOIN auction_listing al ON al.session_id = s.session_id
     LEFT JOIN release_pass rp ON rp.listing_id = al.listing_id
     WHERE ($1::text IS NULL OR u.account_status = $1)
     GROUP BY u.user_id, sel.user_id
     ORDER BY ${orderBySql}, u.user_id ASC
     LIMIT $4 OFFSET $5::bigint`,
    [accountStatus, from, to, limit, offset],
  );

  return {
    totalItems,
    items: rows.map((row) => ({
      sellerId: row.seller_id,
      sellerName: row.seller_name,
      department: row.department,
      employeeCode: row.employee_code,
      accountStatus: row.account_status,
      sessionsCreated: row.sessions_created,
      listingsManaged: row.listings_managed,
      approvedWinners: row.approved_winners,
      rejectedWinners: row.rejected_winners,
      paidListings: row.paid_listings,
      realizedRevenue: row.realized_revenue,
      releasePassesIssued: row.release_passes_issued,
    })),
  };
}
