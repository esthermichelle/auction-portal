// --- Users & Bidders ---

export const USER_ROLES = Object.freeze({
  ADMIN: 'ADMIN',
  SELLER: 'SELLER',
  BIDDER: 'BIDDER',
});

export const USER_ROLE_VALUES = Object.freeze(Object.values(USER_ROLES));

export const BIDDER_TYPES = Object.freeze({
  INDIVIDUAL: 'INDIVIDUAL',
  DEALER: 'DEALER',
});

export const BIDDER_TYPE_VALUES = Object.freeze(Object.values(BIDDER_TYPES));

export const USER_ACCOUNT_STATUSES = Object.freeze({
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
  BANNED: 'BANNED',
  DEFAULTED: 'DEFAULTED',
});

export const USER_ACCOUNT_STATUS_VALUES = Object.freeze(
  Object.values(USER_ACCOUNT_STATUSES),
);

export const VERIFICATION_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
  EXPIRED: 'EXPIRED',
});

export const VERIFICATION_STATUS_VALUES = Object.freeze(
  Object.values(VERIFICATION_STATUSES),
);

// --- Inventory & Lots ---

export const LOT_TYPES = Object.freeze({
  SINGLE: 'SINGLE',
  BULK: 'BULK',
  SCRAP: 'SCRAP',
});

export const LOT_TYPE_VALUES = Object.freeze(Object.values(LOT_TYPES));

export const LOT_STATUSES = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  LISTED: 'LISTED',
  SOLD: 'SOLD',
});

export const LOT_STATUS_VALUES = Object.freeze(Object.values(LOT_STATUSES));

export const ITEM_TYPES = Object.freeze({
  CAR: 'CAR',
  SCRAP: 'SCRAP',
});

export const ITEM_TYPE_VALUES = Object.freeze(Object.values(ITEM_TYPES));

export const ITEM_STATUSES = Object.freeze({
  IN_YARD: 'IN_YARD',
  RELEASED: 'RELEASED',
});

export const ITEM_STATUS_VALUES = Object.freeze(Object.values(ITEM_STATUSES));

// --- Auction Sessions ---

export const SESSION_STATUSES = Object.freeze({
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  SCHEDULED: 'SCHEDULED',
  LIVE: 'LIVE',
  SUSPENDED: 'SUSPENDED',
  CLOSED: 'CLOSED',
  CANCELLED: 'CANCELLED',
});

export const SESSION_STATUS_VALUES = Object.freeze(
  Object.values(SESSION_STATUSES),
);
export const SESSION_TYPES = Object.freeze({
  SINGLE_VEHICLES: 'SINGLE_VEHICLES',
  BULK_AND_SCRAP: 'BULK_AND_SCRAP',
});

export const SESSION_TYPE_VALUES = Object.freeze(Object.values(SESSION_TYPES));

// --- Auction Listings & Settlement ---

export const LISTING_STATUSES = Object.freeze({
  SCHEDULED: 'SCHEDULED',
  LIVE: 'LIVE',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  AWAITING_DOWN_PAYMENT: 'AWAITING_DOWN_PAYMENT',
  AWAITING_FINAL_PAYMENT: 'AWAITING_FINAL_PAYMENT',
  PAID: 'PAID',
  UNSOLD: 'UNSOLD',
  REJECTED: 'REJECTED',
  DEFAULTED: 'DEFAULTED',
  CANCELLED: 'CANCELLED',
});

export const LISTING_STATUS_VALUES = Object.freeze(
  Object.values(LISTING_STATUSES),
);

export const APPROVAL_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
});

export const APPROVAL_STATUS_VALUES = Object.freeze(
  Object.values(APPROVAL_STATUSES),
);

export const PAYMENT_TYPES = Object.freeze({
  DEPOSIT: 'DEPOSIT',
  DOWN_PAYMENT: 'DOWN_PAYMENT',
  FINAL_BALANCE: 'FINAL_BALANCE',
});

export const PAYMENT_TYPE_VALUES = Object.freeze(Object.values(PAYMENT_TYPES));

export const PAYMENT_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  PAID: 'PAID',
  OVERDUE: 'OVERDUE',
  FORFEITED: 'FORFEITED',
  CANCELLED: 'CANCELLED',
});

export const PAYMENT_STATUS_VALUES = Object.freeze(
  Object.values(PAYMENT_STATUSES),
);

export const REFUND_STATUSES = Object.freeze({
  HELD: 'HELD',
  ELIGIBLE: 'ELIGIBLE',
  REFUNDED: 'REFUNDED',
  FORFEITED: 'FORFEITED',
});

export const REFUND_STATUS_VALUES = Object.freeze(
  Object.values(REFUND_STATUSES),
);

export const RELEASE_PASS_STATUSES = Object.freeze({
  ISSUED: 'ISSUED',
});

export const RELEASE_PASS_STATUS_VALUES = Object.freeze(
  Object.values(RELEASE_PASS_STATUSES),
);

// --- Audit Logs ---

export const AUDIT_LOG_TYPES = Object.freeze({
  USER: 'USER',
  SESSION: 'SESSION',
});

export const AUDIT_LOG_TYPE_VALUES = Object.freeze(
  Object.values(AUDIT_LOG_TYPES),
);

export const AUDIT_ACTOR_TYPES = Object.freeze({
  ADMIN: 'ADMIN',
  SYSTEM: 'SYSTEM',
});

export const AUDIT_ACTOR_TYPE_VALUES = Object.freeze(
  Object.values(AUDIT_ACTOR_TYPES),
);

// Explicit USER_LOG action types across Phases 1-8.
export const USER_AUDIT_ACTIONS = Object.freeze({
  BOOTSTRAP_ADMIN: 'BOOTSTRAP_ADMIN',
  CREATE_ADMIN: 'CREATE_ADMIN',
  CREATE_SELLER: 'CREATE_SELLER',
  SUSPEND_USER: 'SUSPEND_USER',
  REACTIVATE_USER: 'REACTIVATE_USER',
  BAN_USER: 'BAN_USER',
  RESTORE_BANNED_USER: 'RESTORE_BANNED_USER',
  RESTORE_DEFAULTED_USER: 'RESTORE_DEFAULTED_USER',
  AUTO_DEFAULT_BIDDER: 'AUTO_DEFAULT_BIDDER',
  APPROVE_BIDDER_VERIFICATION: 'APPROVE_BIDDER_VERIFICATION',
  REJECT_BIDDER_VERIFICATION: 'REJECT_BIDDER_VERIFICATION',
  EXPIRE_DEALER_TAX_CARD: 'EXPIRE_DEALER_TAX_CARD',
  REFUND_DEPOSIT: 'REFUND_DEPOSIT',
});

export const USER_AUDIT_ACTION_VALUES = Object.freeze(
  Object.values(USER_AUDIT_ACTIONS),
);

// Explicit SESSION_LOG action types across Phases 3-7.
export const SESSION_AUDIT_ACTIONS = Object.freeze({
  APPROVE_SESSION: 'APPROVE_SESSION',
  RETURN_SESSION_TO_DRAFT: 'RETURN_SESSION_TO_DRAFT',
  OPEN_SESSION: 'OPEN_SESSION',
  SUSPEND_SESSION: 'SUSPEND_SESSION',
  RESUME_SESSION: 'RESUME_SESSION',
  EXTEND_SESSION: 'EXTEND_SESSION',
  CANCEL_SESSION: 'CANCEL_SESSION',
  CLOSE_SESSION: 'CLOSE_SESSION',
});

export const SESSION_AUDIT_ACTION_VALUES = Object.freeze(
  Object.values(SESSION_AUDIT_ACTIONS),
);

export const AUDIT_ACTION_TYPE_VALUES = Object.freeze([
  ...USER_AUDIT_ACTION_VALUES,
  ...SESSION_AUDIT_ACTION_VALUES,
]);
