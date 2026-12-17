const days = (dayOffset) => new Date(Date.now() + dayOffset * 86400000).toISOString();
const copy = (entry) => JSON.parse(JSON.stringify(entry));
function initial() {
  return {
    sessions: [
      {
        sessionId: '101',
        title: 'Ministry of Finance — Surplus Fleet Session',
        sellerId: '20',
        sellerName: 'seller_gags',
        sessionType: 'SINGLE_VEHICLES',
        status: 'LIVE',
        endTime: days(1),
        depositAmount: 50000,
        listingCount: 6,
        bidCount: 19,
      },
      {
        sessionId: '102',
        title: 'Alexandria Customs — Bulk & Scrap Machinery',
        sellerId: '21',
        sellerName: 'seller_customs',
        sessionType: 'BULK_AND_SCRAP',
        status: 'PENDING_APPROVAL',
        endTime: days(5),
        depositAmount: 100000,
        listingCount: 4,
        bidCount: 0,
      },
      {
        sessionId: '103',
        title: 'New Cairo Depot — Utility Vehicles',
        sellerId: '20',
        sellerName: 'seller_gags',
        sessionType: 'SINGLE_VEHICLES',
        status: 'SUSPENDED',
        endTime: days(2),
        depositAmount: 40000,
        listingCount: 3,
        bidCount: 8,
      },
    ],
    escalations: [
      {
        listingId: '401',
        sessionId: '98',
        sessionTitle: 'GAGS Surplus Sedans — Round 12',
        lotTitle: '2021 Toyota Corolla Sedan (Fleet Verified)',
        sellerName: 'seller_gags',
        winnerBidderId: '301',
        winnerLabel: 'bidder_cairo',
        winningPrice: 540000,
        startingPrice: 480000,
        escalatedAt: days(-4),
        escalationReason: 'Seller approval SLA exceeded (48h)',
        approvalStatus: 'PENDING',
      },
      {
        listingId: '402',
        sessionId: '98',
        sessionTitle: 'GAGS Surplus Sedans — Round 12',
        lotTitle: '2020 Mitsubishi L200 4x4 Pickup',
        sellerName: 'seller_gags',
        winnerBidderId: '302',
        winnerLabel: 'delta_dealers',
        winningPrice: 665000,
        startingPrice: 620000,
        escalatedAt: days(-3),
        escalationReason: 'Seller requested admin override review',
        approvalStatus: 'PENDING',
      },
    ],
    overdueDefaults: [
      {
        paymentId: '701',
        listingId: '390',
        lotTitle: '2019 Nissan Sunny Fleet Lot',
        sessionId: '95',
        bidderId: '303',
        bidderLabel: 'nile_auto_trade',
        paymentType: 'DOWN_PAYMENT',
        amountDue: 95000,
        depositToForfeit: 50000,
        dueDate: days(-5),
        daysOverdue: 5,
      },
      {
        paymentId: '702',
        listingId: '391',
        lotTitle: 'Perkins 150 kVA Generator',
        sessionId: '96',
        bidderId: '304',
        bidderLabel: 'port_said_metals',
        paymentType: 'FINAL_BALANCE',
        amountDue: 410000,
        depositToForfeit: 100000,
        dueDate: days(-2),
        daysOverdue: 2,
      },
    ],
    users: [
      {
        userId: '301',
        userRole: 'BIDDER',
        email: 'cairo.bidder@example.com',
        username: 'bidder_cairo',
        accountStatus: 'ACTIVE',
        bidderType: 'INDIVIDUAL',
        verificationStatus: 'PENDING',
        fname: 'Karim',
        lname: 'Hassan',
        createdAt: days(-10),
      },
      {
        userId: '302',
        userRole: 'BIDDER',
        email: 'ops@deltadealers.example.com',
        username: 'delta_dealers',
        accountStatus: 'ACTIVE',
        bidderType: 'DEALER',
        verificationStatus: 'PENDING',
        companyName: 'Delta Fleet & Scrap Co.',
        taxCardExpiryDate: days(180).slice(0, 10),
        createdAt: days(-6),
      },
      {
        userId: '303',
        userRole: 'BIDDER',
        email: 'trade@nileauto.example.com',
        username: 'nile_auto_trade',
        accountStatus: 'ACTIVE',
        bidderType: 'DEALER',
        verificationStatus: 'VERIFIED',
        companyName: 'Nile Auto Trading LLC',
        createdAt: days(-40),
      },
      {
        userId: '20',
        userRole: 'SELLER',
        email: 'seller@gags.gov.example',
        username: 'seller_gags',
        accountStatus: 'ACTIVE',
        fname: 'Mona',
        lname: 'El-Sayed',
        department: 'Fleet Disposal',
        createdAt: days(-120),
      },
      {
        userId: '1',
        userRole: 'ADMIN',
        email: 'admin@portal.gov.example',
        username: 'admin_root',
        accountStatus: 'ACTIVE',
        fname: 'Tarek',
        lname: 'Mansour',
        createdAt: days(-200),
      },
    ],
    auditLogs: [
      {
        logId: '9005',
        logType: 'SESSION',
        actorType: 'ADMIN',
        actionType: 'OPEN_SESSION',
        adminId: '1',
        sessionId: '101',
        previousStatus: 'SCHEDULED',
        newStatus: 'LIVE',
        reason: 'Scheduled auction window opened',
        createdAt: days(-1),
      },
      {
        logId: '9004',
        logType: 'SESSION',
        actorType: 'ADMIN',
        actionType: 'SUSPEND_SESSION',
        adminId: '1',
        sessionId: '103',
        previousStatus: 'LIVE',
        newStatus: 'SUSPENDED',
        reason: 'Inspecting disputed vehicle mileage sheet',
        createdAt: days(-1),
      },
      {
        logId: '9003',
        logType: 'USER',
        actorType: 'ADMIN',
        actionType: 'APPROVE_BIDDER_VERIFICATION',
        adminId: '1',
        targetUserId: '303',
        createdAt: days(-30),
      },
    ],
    nextLogId: 9006,
  };
}
let state = initial();
const log = (logData) =>
  state.auditLogs.unshift({
    logId: String(state.nextLogId++),
    adminId: '1',
    createdAt: new Date().toISOString(),
    ...logData,
  });
const getSession = (recordId) => {
  const session = state.sessions.find((entry) => entry.sessionId === String(recordId));
  if (!session) throw Error(`Session ${recordId} not found.`);
  return session;
};
const user = (recordId) => {
  const user = state.users.find((entry) => entry.userId === String(recordId));
  if (!user) throw Error(`User ${recordId} not found.`);
  return user;
};
export const mockAdminApi = {
  async fetchManagedSessions({ page = 1, limit = 50 } = {}) {
    const start = (page - 1) * limit;
    return {
      data: copy(state.sessions.slice(start, start + limit)),
      pagination: {
        page,
        limit,
        totalItems: state.sessions.length,
        totalPages: Math.max(1, Math.ceil(state.sessions.length / limit)),
        hasNextPage: start + limit < state.sessions.length,
        hasPrevPage: page > 1,
      },
    };
  },
  async closeSession(recordId, reason = '') {
    const session = getSession(recordId);
    if (!['LIVE', 'SUSPENDED'].includes(session.status))
      throw Error(`Session ${recordId} cannot be closed from status ${session.status}.`);
    const previousStatus = session.status;
    session.status = 'CLOSED';
    log({
      logType: 'SESSION',
      actorType: 'ADMIN',
      actionType: 'CLOSE_SESSION',
      sessionId: session.sessionId,
      previousStatus: previousStatus,
      newStatus: 'CLOSED',
      reason: reason || 'Closed by administrator',
    });
    return copy(session);
  },
  async approveSession(recordId) {
    const session = getSession(recordId),
      previousStatus = session.status;
    session.status = 'SCHEDULED';
    log({
      logType: 'SESSION',
      actorType: 'ADMIN',
      actionType: 'APPROVE_SESSION',
      sessionId: session.sessionId,
      previousStatus: previousStatus,
      newStatus: session.status,
    });
    return copy(session);
  },
  async returnSession(recordId, reason) {
    const session = getSession(recordId),
      previousStatus = session.status;
    session.status = 'DRAFT';
    log({
      logType: 'SESSION',
      actorType: 'ADMIN',
      actionType: 'RETURN_SESSION_TO_DRAFT',
      sessionId: session.sessionId,
      previousStatus: previousStatus,
      newStatus: session.status,
      reason,
    });
    return copy(session);
  },
  async suspendSession(recordId, reason) {
    const session = getSession(recordId),
      previousStatus = session.status;
    session.status = 'SUSPENDED';
    log({
      logType: 'SESSION',
      actorType: 'ADMIN',
      actionType: 'SUSPEND_SESSION',
      sessionId: session.sessionId,
      previousStatus: previousStatus,
      newStatus: session.status,
      reason,
    });
    return copy(session);
  },
  async resumeSession(recordId, { reason, newEndTime } = {}) {
    const session = getSession(recordId),
      previousStatus = session.status;
    session.status = 'LIVE';
    if (newEndTime) session.endTime = newEndTime;
    log({
      logType: 'SESSION',
      actorType: 'ADMIN',
      actionType: 'RESUME_SESSION',
      sessionId: session.sessionId,
      previousStatus: previousStatus,
      newStatus: session.status,
      reason,
    });
    return copy(session);
  },
  async extendSession(recordId, { newEndTime, reason }) {
    const session = getSession(recordId);
    session.endTime = newEndTime;
    log({
      logType: 'SESSION',
      actorType: 'ADMIN',
      actionType: 'EXTEND_SESSION',
      sessionId: session.sessionId,
      previousStatus: session.status,
      newStatus: session.status,
      reason,
    });
    return copy(session);
  },
  async cancelSession(recordId, reason) {
    const session = getSession(recordId),
      previousStatus = session.status;
    session.status = 'CANCELLED';
    log({
      logType: 'SESSION',
      actorType: 'ADMIN',
      actionType: 'CANCEL_SESSION',
      sessionId: session.sessionId,
      previousStatus: previousStatus,
      newStatus: session.status,
      reason,
    });
    return copy(session);
  },
  async fetchEscalatedApprovals() {
    return copy(state.escalations);
  },
  async adminApproveWin(recordId, reason = '') {
    const escalation = state.escalations.find((entry) => entry.listingId === String(recordId));
    if (!escalation) throw Error(`Escalation for listing ${recordId} not found.`);
    if (escalation.approvalStatus !== 'PENDING')
      throw Error(`Listing ${recordId} has already been decided.`);
    escalation.approvalStatus = 'APPROVED';
    escalation.decisionReason = reason || 'Approved on behalf of seller';
    escalation.decidedAt = new Date().toISOString();
    return copy(escalation);
  },
  async adminRejectWin(recordId, reason = '') {
    const escalation = state.escalations.find((entry) => entry.listingId === String(recordId));
    if (!escalation) throw Error(`Escalation for listing ${recordId} not found.`);
    if (escalation.approvalStatus !== 'PENDING')
      throw Error(`Listing ${recordId} has already been decided.`);
    escalation.approvalStatus = 'REJECTED';
    escalation.decisionReason = reason || 'Rejected on behalf of seller';
    escalation.decidedAt = new Date().toISOString();
    return copy(escalation);
  },
  async previewOverdueDefaults() {
    return copy(state.overdueDefaults);
  },
  async processOverdueDefaults() {
    const items = state.overdueDefaults.splice(0);
    const ids = [];
    for (const entry of items) {
      const user = state.users.find((userRecord) => userRecord.userId === entry.bidderId);
      if (user) {
        const previousStatus = user.accountStatus;
        user.accountStatus = 'DEFAULTED';
        ids.push(user.userId);
        log({
          logType: 'USER',
          actorType: 'SYSTEM',
          adminId: null,
          actionType: 'AUTO_DEFAULT_BIDDER',
          targetUserId: user.userId,
          previousStatus,
          newStatus: 'DEFAULTED',
          reason: 'Overdue payment default processed',
        });
      }
    }
    return {
      processedCount: items.length,
      defaultedBidderIds: [...new Set(ids)],
      forfeitedDepositTotal: items.reduce(
        (totalAmount, entry) => totalAmount + Number(entry.depositToForfeit || 0),
        0,
      ),
      cancelledListingIds: items.map((entry) => entry.listingId),
      items: items.map((entry) => ({
        paymentId: entry.paymentId,
        listingId: entry.listingId,
        lotTitle: entry.lotTitle,
        bidderId: entry.bidderId,
        bidderLabel: entry.bidderLabel,
        depositForfeited: entry.depositToForfeit,
        outcome: 'DEFAULTED',
      })),
      message: items.length
        ? `Processed ${items.length} overdue default${items.length === 1 ? '' : 's'}.`
        : 'Nothing to process. No overdue payments remain.',
    };
  },
  async fetchAdminUsers(filters = {}) {
    return copy(
      state.users.filter(
        (user) =>
          (!filters.role || filters.role === 'ALL' || user.userRole === filters.role) &&
          (!filters.verificationStatus ||
            filters.verificationStatus === 'ALL' ||
            user.verificationStatus === filters.verificationStatus) &&
          (!filters.search ||
            JSON.stringify(user).toLowerCase().includes(filters.search.toLowerCase())),
      ),
    );
  },
  async fetchUserById(recordId) {
    return copy(user(recordId));
  },
  async updateBidderVerification(recordId, { verificationStatus, reason }) {
    const updatedUser = user(recordId);
    if (updatedUser.userRole !== 'BIDDER')
      throw Error('Verification applies only to BIDDER accounts.');
    const previousStatus = updatedUser.verificationStatus;
    updatedUser.verificationStatus = verificationStatus;
    log({
      logType: 'USER',
      actorType: 'ADMIN',
      actionType:
        verificationStatus === 'VERIFIED'
          ? 'APPROVE_BIDDER_VERIFICATION'
          : 'REJECT_BIDDER_VERIFICATION',
      targetUserId: updatedUser.userId,
      previousStatus: previousStatus,
      newStatus: verificationStatus,
      reason,
    });
    return copy(updatedUser);
  },
  async updateUserAccountStatus(recordId, { accountStatus, reason }) {
    const updatedUser = user(recordId);
    if (updatedUser.userRole === 'ADMIN')
      throw Error('ADMIN account statuses cannot be modified here.');
    const previousStatus = updatedUser.accountStatus;
    updatedUser.accountStatus = accountStatus;
    log({
      logType: 'USER',
      actorType: 'ADMIN',
      actionType:
        accountStatus === 'BANNED'
          ? 'BAN_USER'
          : accountStatus === 'SUSPENDED'
            ? 'SUSPEND_USER'
            : previousStatus === 'BANNED'
              ? 'RESTORE_BANNED_USER'
              : previousStatus === 'DEFAULTED'
                ? 'RESTORE_DEFAULTED_USER'
                : 'REACTIVATE_USER',
      targetUserId: updatedUser.userId,
      previousStatus: previousStatus,
      newStatus: accountStatus,
      reason,
    });
    return copy(updatedUser);
  },
  async fetchAuditLogs(filters = {}) {
    const rows = state.auditLogs.filter(
      (entry) =>
        [
          'logType',
          'actorType',
          'actionType',
          'adminId',
          'targetUserId',
          'sessionId',
        ].every((fieldName) => !filters[fieldName] || String(entry[fieldName]) === String(filters[fieldName])) &&
        (!filters.from || Date.parse(entry.createdAt) >= Date.parse(filters.from)) &&
        (!filters.to || Date.parse(entry.createdAt) <= Date.parse(filters.to)),
    );
    const page = Number(filters.page) || 1,
      limit = Number(filters.limit) || 20,
      start = (page - 1) * limit;
    return {
      data: copy(rows.slice(start, start + limit)),
      pagination: {
        page,
        limit,
        totalItems: rows.length,
        totalPages: Math.max(1, Math.ceil(rows.length / limit)),
        hasNextPage: start + limit < rows.length,
        hasPrevPage: page > 1,
      },
    };
  },
  async fetchAuditLogById(recordId) {
    const entry = state.auditLogs.find((userRecord) => userRecord.logId === String(recordId));
    if (!entry) throw Error(`Audit log ${recordId} not found.`);
    return copy(entry);
  },
};
export function resetAdminMock() {
  state = initial();
}
