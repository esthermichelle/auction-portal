import { z } from 'zod';
import {
  BIDDER_TYPE_VALUES,
  LOT_TYPE_VALUES,
  SESSION_STATUS_VALUES,
  SESSION_TYPE_VALUES,
  USER_ACCOUNT_STATUS_VALUES,
  VERIFICATION_STATUS_VALUES,
} from '../../config/constants.js';
import {
  idField,
  isoTimestampField,
  paginationQuerySchema,
} from '../../utils/common.schema.js';

const SORT_ORDER_VALUES = ['asc', 'desc'];

const SESSIONS_PERFORMANCE_SORT_VALUES = [
  'startTime',
  'endTime',
  'participantCount',
  'listingCount',
  'paidListingCount',
  'realizedRevenue',
  'avgWinningPrice',
];

const INVENTORY_BY_STORAGE_SITE_SORT_VALUES = [
  'yardName',
  'totalLots',
  'availableLots',
  'listedLots',
  'soldLots',
  'carItemCount',
  'scrapItemCount',
  'totalScrapWeight',
];

const BIDDER_ACTIVITY_SORT_VALUES = [
  'displayName',
  'sessionsJoined',
  'bidsPlaced',
  'lotsWon',
  'lotsPaid',
  'lotsDefaulted',
  'totalSpent',
  'maxWinningPrice',
];

const SELLER_PERFORMANCE_SORT_VALUES = [
  'sellerName',
  'sessionsCreated',
  'listingsManaged',
  'paidListings',
  'realizedRevenue',
  'releasePassesIssued',
];

export function addDateRangeCheck(schema) {
  return schema.superRefine((data, ctx) => {
    if (data.from && data.to && Date.parse(data.from) > Date.parse(data.to)) {
      ctx.addIssue({
        code: 'custom',
        path: ['from'],
        message: 'from must be earlier than or equal to to',
      });
    }
  });
}

export const managerialReportQuerySchema = addDateRangeCheck(
  z
    .object({
      from: isoTimestampField.optional(),
      to: isoTimestampField.optional(),
    })
    .strict(),
);

export const sessionsPerformanceQuerySchema = addDateRangeCheck(
  paginationQuerySchema
    .extend({
      sessionStatus: z.enum(SESSION_STATUS_VALUES).optional(),
      sessionType: z.enum(SESSION_TYPE_VALUES).optional(),
      sellerId: idField.optional(),
      from: isoTimestampField.optional(),
      to: isoTimestampField.optional(),
      sortBy: z.enum(SESSIONS_PERFORMANCE_SORT_VALUES).default('startTime'),
      sortOrder: z.enum(SORT_ORDER_VALUES).default('desc'),
    })
    .strict(),
);

export const inventoryByStorageSiteQuerySchema = paginationQuerySchema
  .extend({
    lotType: z.enum(LOT_TYPE_VALUES).optional(),
    sortBy: z.enum(INVENTORY_BY_STORAGE_SITE_SORT_VALUES).default('yardName'),
    sortOrder: z.enum(SORT_ORDER_VALUES).default('asc'),
  })
  .strict();

export const bidderActivityQuerySchema = paginationQuerySchema
  .extend({
    bidderType: z.enum(BIDDER_TYPE_VALUES).optional(),
    verificationStatus: z.enum(VERIFICATION_STATUS_VALUES).optional(),
    accountStatus: z.enum(USER_ACCOUNT_STATUS_VALUES).optional(),
    sortBy: z.enum(BIDDER_ACTIVITY_SORT_VALUES).default('totalSpent'),
    sortOrder: z.enum(SORT_ORDER_VALUES).default('desc'),
  })
  .strict();

export const sellerPerformanceQuerySchema = addDateRangeCheck(
  paginationQuerySchema
    .extend({
      accountStatus: z.enum(USER_ACCOUNT_STATUS_VALUES).optional(),
      from: isoTimestampField.optional(),
      to: isoTimestampField.optional(),
      sortBy: z.enum(SELLER_PERFORMANCE_SORT_VALUES).default('realizedRevenue'),
      sortOrder: z.enum(SORT_ORDER_VALUES).default('desc'),
    })
    .strict(),
);
