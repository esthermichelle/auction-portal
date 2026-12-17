import * as reportsRepository from './reports.repository.js';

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
