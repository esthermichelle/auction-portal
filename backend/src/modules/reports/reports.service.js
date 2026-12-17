import {
  buildPaginationMeta,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
} from '../../utils/common.schema.js';
import * as reportsRepository from './reports.repository.js';

function computeOffset(page, limit) {
  return ((BigInt(page) - 1n) * BigInt(limit)).toString();
}

export async function getManagerialReport({ from = null, to = null } = {}) {
  const periodFilters = { from, to };
  const periodScope =
    from !== null || to !== null ? 'FILTERED_PERIOD' : 'ALL_TIME';

  const [
    paidSales,
    installmentRevenue,
    biddingCompetitiveness,
    lotConversion,
    defaultsAndForfeitures,
    securityDeposits,
    usersAndVerification,
  ] = await Promise.all([
    reportsRepository.getPaidSalesSummary(periodFilters),
    reportsRepository.getInstallmentRevenueSummary(periodFilters),
    reportsRepository.getBiddingCompetitivenessSummary(periodFilters),
    reportsRepository.getLotConversionSummary(periodFilters),
    reportsRepository.getDefaultsAndForfeituresSummary(periodFilters),
    reportsRepository.getSecurityDepositsSnapshot(),
    reportsRepository.getUsersAndVerificationSnapshot(),
  ]);

  return {
    filters: { from, to },
    revenue: {
      scope: periodScope,
      completedSalesRevenue: paidSales.completedSalesRevenue,
      collectedInstallmentRevenue:
        installmentRevenue.collectedInstallmentRevenue,
      pendingInstallmentReceivables:
        installmentRevenue.pendingInstallmentReceivables,
    },
    winningPrices: {
      scope: periodScope,
      paidListingCount: paidSales.paidListingCount,
      minWinningPrice: paidSales.minWinningPrice,
      maxWinningPrice: paidSales.maxWinningPrice,
      avgWinningPrice: paidSales.avgWinningPrice,
    },
    priceUplift: {
      scope: periodScope,
      paidListingCount: paidSales.paidListingCount,
      minUpliftPercent: paidSales.minUpliftPercent,
      maxUpliftPercent: paidSales.maxUpliftPercent,
      avgUpliftPercent: paidSales.avgUpliftPercent,
    },
    biddingCompetitiveness: {
      scope: periodScope,
      ...biddingCompetitiveness,
    },
    lotConversion: {
      scope: periodScope,
      ...lotConversion,
    },
    defaultsAndForfeitures: {
      scope: periodScope,
      ...defaultsAndForfeitures,
    },
    securityDeposits: {
      scope: 'ALL_TIME_SNAPSHOT',
      ...securityDeposits,
    },
    usersAndVerification: {
      scope: 'ALL_TIME_SNAPSHOT',
      ...usersAndVerification,
    },
  };
}

export async function getSessionsPerformanceReport({
  page = DEFAULT_PAGE,
  limit = DEFAULT_LIMIT,
  sortBy = 'startTime',
  sortOrder = 'desc',
  ...filters
} = {}) {
  const { items, totalItems } =
    await reportsRepository.findSessionsPerformanceReport(filters, {
      sortBy,
      sortOrder,
      limit,
      offset: computeOffset(page, limit),
    });

  return {
    data: items,
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}

export async function getInventoryByStorageSiteReport({
  page = DEFAULT_PAGE,
  limit = DEFAULT_LIMIT,
  sortBy = 'yardName',
  sortOrder = 'asc',
  lotType = null,
} = {}) {
  const { items, totalItems } =
    await reportsRepository.findInventoryByStorageSiteReport(
      { lotType },
      {
        sortBy,
        sortOrder,
        limit,
        offset: computeOffset(page, limit),
      },
    );

  return {
    data: items,
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}

export async function getBidderActivityReport({
  page = DEFAULT_PAGE,
  limit = DEFAULT_LIMIT,
  sortBy = 'totalSpent',
  sortOrder = 'desc',
  ...filters
} = {}) {
  const { items, totalItems } =
    await reportsRepository.findBidderActivityReport(filters, {
      sortBy,
      sortOrder,
      limit,
      offset: computeOffset(page, limit),
    });

  return {
    data: items,
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}

export async function getSellerPerformanceReport({
  page = DEFAULT_PAGE,
  limit = DEFAULT_LIMIT,
  sortBy = 'realizedRevenue',
  sortOrder = 'desc',
  accountStatus = null,
  from = null,
  to = null,
} = {}) {
  const { items, totalItems } =
    await reportsRepository.findSellerPerformanceReport(
      { accountStatus, from, to },
      {
        sortBy,
        sortOrder,
        limit,
        offset: computeOffset(page, limit),
      },
    );

  return {
    data: items,
    pagination: buildPaginationMeta({ page, limit, totalItems }),
  };
}
