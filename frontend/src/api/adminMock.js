const days = (n) => new Date(Date.now() + n * 86400000).toISOString();
const copy = (x) => JSON.parse(JSON.stringify(x));
function initial() {
  return {
    sessions: [
      {
        sessionId: "101",
        title: "Ministry of Finance — Surplus Fleet Session",
        sellerId: "20",
        sellerName: "seller_gags",
        sessionType: "SINGLE_VEHICLES",
        status: "LIVE",
        endTime: days(1),
        depositAmount: 50000,
        listingCount: 6,
        bidCount: 19,
      },
      {
        sessionId: "102",
        title: "Alexandria Customs — Bulk & Scrap Machinery",
        sellerId: "21",
        sellerName: "seller_customs",
        sessionType: "BULK_AND_SCRAP",
        status: "PENDING_APPROVAL",
        endTime: days(5),
        depositAmount: 100000,
        listingCount: 4,
        bidCount: 0,
      },
      {
        sessionId: "103",
        title: "New Cairo Depot — Utility Vehicles",
        sellerId: "20",
        sellerName: "seller_gags",
        sessionType: "SINGLE_VEHICLES",
        status: "SUSPENDED",
        endTime: days(2),
        depositAmount: 40000,
        listingCount: 3,
        bidCount: 8,
      },
    ],
    escalations: [
      {
        listingId: "401",
        sessionId: "98",
        sessionTitle: "GAGS Surplus Sedans — Round 12",
        lotTitle: "2021 Toyota Corolla Sedan (Fleet Verified)",
        sellerName: "seller_gags",
        winnerBidderId: "301",
        winnerLabel: "bidder_cairo",
        winningPrice: 540000,
        startingPrice: 480000,
        escalatedAt: days(-4),
        escalationReason: "Seller approval SLA exceeded (48h)",
        approvalStatus: "PENDING",
      },
      {
        listingId: "402",
        sessionId: "98",
        sessionTitle: "GAGS Surplus Sedans — Round 12",
        lotTitle: "2020 Mitsubishi L200 4x4 Pickup",
        sellerName: "seller_gags",
        winnerBidderId: "302",
        winnerLabel: "delta_dealers",
        winningPrice: 665000,
        startingPrice: 620000,
        escalatedAt: days(-3),
        escalationReason: "Seller requested admin override review",
        approvalStatus: "PENDING",
      },
    ],
    overdueDefaults: [
      {
        paymentId: "701",
        listingId: "390",
        lotTitle: "2019 Nissan Sunny Fleet Lot",
        sessionId: "95",
        bidderId: "303",
        bidderLabel: "nile_auto_trade",
        paymentType: "DOWN_PAYMENT",
        amountDue: 95000,
        depositToForfeit: 50000,
        dueDate: days(-5),
        daysOverdue: 5,
      },
      {
        paymentId: "702",
        listingId: "391",
        lotTitle: "Perkins 150 kVA Generator",
        sessionId: "96",
        bidderId: "304",
        bidderLabel: "port_said_metals",
        paymentType: "FINAL_BALANCE",
        amountDue: 410000,
        depositToForfeit: 100000,
        dueDate: days(-2),
        daysOverdue: 2,
      },
    ],
    users: [
      {
        userId: "301",
        userRole: "BIDDER",
        email: "cairo.bidder@example.com",
        username: "bidder_cairo",
        accountStatus: "ACTIVE",
        bidderType: "INDIVIDUAL",
        verificationStatus: "PENDING",
        fname: "Karim",
        lname: "Hassan",
        createdAt: days(-10),
      },
      {
        userId: "302",
        userRole: "BIDDER",
        email: "ops@deltadealers.example.com",
        username: "delta_dealers",
        accountStatus: "ACTIVE",
        bidderType: "DEALER",
        verificationStatus: "PENDING",
        companyName: "Delta Fleet & Scrap Co.",
        taxCardExpiryDate: days(180).slice(0, 10),
        createdAt: days(-6),
      },
      {
        userId: "303",
        userRole: "BIDDER",
        email: "trade@nileauto.example.com",
        username: "nile_auto_trade",
        accountStatus: "ACTIVE",
        bidderType: "DEALER",
        verificationStatus: "VERIFIED",
        companyName: "Nile Auto Trading LLC",
        createdAt: days(-40),
      },
      {
        userId: "20",
        userRole: "SELLER",
        email: "seller@gags.gov.example",
        username: "seller_gags",
        accountStatus: "ACTIVE",
        fname: "Mona",
        lname: "El-Sayed",
        department: "Fleet Disposal",
        createdAt: days(-120),
      },
      {
        userId: "1",
        userRole: "ADMIN",
        email: "admin@portal.gov.example",
        username: "admin_root",
        accountStatus: "ACTIVE",
        fname: "Tarek",
        lname: "Mansour",
        createdAt: days(-200),
      },
    ],
    auditLogs: [
      {
        logId: "9005",
        logType: "SESSION",
        actorType: "ADMIN",
        actionType: "OPEN_SESSION",
        adminId: "1",
        sessionId: "101",
        previousStatus: "SCHEDULED",
        newStatus: "LIVE",
        reason: "Scheduled auction window opened",
        createdAt: days(-1),
      },
      {
        logId: "9004",
        logType: "SESSION",
        actorType: "ADMIN",
        actionType: "SUSPEND_SESSION",
        adminId: "1",
        sessionId: "103",
        previousStatus: "LIVE",
        newStatus: "SUSPENDED",
        reason: "Inspecting disputed vehicle mileage sheet",
        createdAt: days(-1),
      },
      {
        logId: "9003",
        logType: "USER",
        actorType: "ADMIN",
        actionType: "APPROVE_BIDDER_VERIFICATION",
        adminId: "1",
        targetUserId: "303",
        createdAt: days(-30),
      },
    ],
    nextLogId: 9006,
  };
}
let state = initial();
const log = (o) =>
  state.auditLogs.unshift({
    logId: String(state.nextLogId++),
    adminId: "1",
    createdAt: new Date().toISOString(),
    ...o,
  });
const session = (i) => {
  const s = state.sessions.find((x) => x.sessionId === String(i));
  if (!s) throw Error(`Session ${i} not found.`);
  return s;
};
const user = (i) => {
  const u = state.users.find((x) => x.userId === String(i));
  if (!u) throw Error(`User ${i} not found.`);
  return u;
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
  async closeSession(i, reason = "") {
    const s = session(i);
    if (!["LIVE", "SUSPENDED"].includes(s.status))
      throw Error(`Session ${i} cannot be closed from status ${s.status}.`);
    const p = s.status;
    s.status = "CLOSED";
    log({
      logType: "SESSION",
      actorType: "ADMIN",
      actionType: "CLOSE_SESSION",
      sessionId: s.sessionId,
      previousStatus: p,
      newStatus: "CLOSED",
      reason: reason || "Closed by administrator",
    });
    return copy(s);
  },
  async approveSession(i) {
    const s = session(i),
      p = s.status;
    s.status = "SCHEDULED";
    log({
      logType: "SESSION",
      actorType: "ADMIN",
      actionType: "APPROVE_SESSION",
      sessionId: s.sessionId,
      previousStatus: p,
      newStatus: s.status,
    });
    return copy(s);
  },
  async returnSession(i, reason) {
    const s = session(i),
      p = s.status;
    s.status = "DRAFT";
    log({
      logType: "SESSION",
      actorType: "ADMIN",
      actionType: "RETURN_SESSION_TO_DRAFT",
      sessionId: s.sessionId,
      previousStatus: p,
      newStatus: s.status,
      reason,
    });
    return copy(s);
  },
  async suspendSession(i, reason) {
    const s = session(i),
      p = s.status;
    s.status = "SUSPENDED";
    log({
      logType: "SESSION",
      actorType: "ADMIN",
      actionType: "SUSPEND_SESSION",
      sessionId: s.sessionId,
      previousStatus: p,
      newStatus: s.status,
      reason,
    });
    return copy(s);
  },
  async resumeSession(i, { reason, newEndTime } = {}) {
    const s = session(i),
      p = s.status;
    s.status = "LIVE";
    if (newEndTime) s.endTime = newEndTime;
    log({
      logType: "SESSION",
      actorType: "ADMIN",
      actionType: "RESUME_SESSION",
      sessionId: s.sessionId,
      previousStatus: p,
      newStatus: s.status,
      reason,
    });
    return copy(s);
  },
  async extendSession(i, { newEndTime, reason }) {
    const s = session(i);
    s.endTime = newEndTime;
    log({
      logType: "SESSION",
      actorType: "ADMIN",
      actionType: "EXTEND_SESSION",
      sessionId: s.sessionId,
      previousStatus: s.status,
      newStatus: s.status,
      reason,
    });
    return copy(s);
  },
  async cancelSession(i, reason) {
    const s = session(i),
      p = s.status;
    s.status = "CANCELLED";
    log({
      logType: "SESSION",
      actorType: "ADMIN",
      actionType: "CANCEL_SESSION",
      sessionId: s.sessionId,
      previousStatus: p,
      newStatus: s.status,
      reason,
    });
    return copy(s);
  },
  async fetchEscalatedApprovals() {
    return copy(state.escalations);
  },
  async adminApproveWin(i, reason = "") {
    const e = state.escalations.find((x) => x.listingId === String(i));
    if (!e) throw Error(`Escalation for listing ${i} not found.`);
    if (e.approvalStatus !== "PENDING")
      throw Error(`Listing ${i} has already been decided.`);
    e.approvalStatus = "APPROVED";
    e.decisionReason = reason || "Approved on behalf of seller";
    e.decidedAt = new Date().toISOString();
    return copy(e);
  },
  async adminRejectWin(i, reason = "") {
    const e = state.escalations.find((x) => x.listingId === String(i));
    if (!e) throw Error(`Escalation for listing ${i} not found.`);
    if (e.approvalStatus !== "PENDING")
      throw Error(`Listing ${i} has already been decided.`);
    e.approvalStatus = "REJECTED";
    e.decisionReason = reason || "Rejected on behalf of seller";
    e.decidedAt = new Date().toISOString();
    return copy(e);
  },
  async previewOverdueDefaults() {
    return copy(state.overdueDefaults);
  },
  async processOverdueDefaults() {
    const items = state.overdueDefaults.splice(0);
    const ids = [];
    for (const x of items) {
      const u = state.users.find((v) => v.userId === x.bidderId);
      if (u) {
        const previousStatus = u.accountStatus;
        u.accountStatus = "DEFAULTED";
        ids.push(u.userId);
        log({
          logType: "USER",
          actorType: "SYSTEM",
          adminId: null,
          actionType: "AUTO_DEFAULT_BIDDER",
          targetUserId: u.userId,
          previousStatus,
          newStatus: "DEFAULTED",
          reason: "Overdue payment default processed",
        });
      }
    }
    return {
      processedCount: items.length,
      defaultedBidderIds: [...new Set(ids)],
      forfeitedDepositTotal: items.reduce(
        (a, x) => a + Number(x.depositToForfeit || 0),
        0,
      ),
      cancelledListingIds: items.map((x) => x.listingId),
      items: items.map((x) => ({
        paymentId: x.paymentId,
        listingId: x.listingId,
        lotTitle: x.lotTitle,
        bidderId: x.bidderId,
        bidderLabel: x.bidderLabel,
        depositForfeited: x.depositToForfeit,
        outcome: "DEFAULTED",
      })),
      message: items.length
        ? `Processed ${items.length} overdue default${items.length === 1 ? "" : "s"}.`
        : "Nothing to process. No overdue payments remain.",
    };
  },
  async fetchAdminUsers(f = {}) {
    return copy(
      state.users.filter(
        (u) =>
          (!f.role || f.role === "ALL" || u.userRole === f.role) &&
          (!f.verificationStatus ||
            f.verificationStatus === "ALL" ||
            u.verificationStatus === f.verificationStatus) &&
          (!f.search ||
            JSON.stringify(u).toLowerCase().includes(f.search.toLowerCase())),
      ),
    );
  },
  async fetchUserById(i) {
    return copy(user(i));
  },
  async updateBidderVerification(i, { verificationStatus, reason }) {
    const u = user(i);
    if (u.userRole !== "BIDDER")
      throw Error("Verification applies only to BIDDER accounts.");
    const p = u.verificationStatus;
    u.verificationStatus = verificationStatus;
    log({
      logType: "USER",
      actorType: "ADMIN",
      actionType:
        verificationStatus === "VERIFIED"
          ? "APPROVE_BIDDER_VERIFICATION"
          : "REJECT_BIDDER_VERIFICATION",
      targetUserId: u.userId,
      previousStatus: p,
      newStatus: verificationStatus,
      reason,
    });
    return copy(u);
  },
  async updateUserAccountStatus(i, { accountStatus, reason }) {
    const u = user(i);
    if (u.userRole === "ADMIN")
      throw Error("ADMIN account statuses cannot be modified here.");
    const p = u.accountStatus;
    u.accountStatus = accountStatus;
    log({
      logType: "USER",
      actorType: "ADMIN",
      actionType:
        accountStatus === "BANNED"
          ? "BAN_USER"
          : accountStatus === "SUSPENDED"
            ? "SUSPEND_USER"
            : p === "BANNED"
              ? "RESTORE_BANNED_USER"
              : p === "DEFAULTED"
                ? "RESTORE_DEFAULTED_USER"
                : "REACTIVATE_USER",
      targetUserId: u.userId,
      previousStatus: p,
      newStatus: accountStatus,
      reason,
    });
    return copy(u);
  },
  async fetchAuditLogs(f = {}) {
    const rows = state.auditLogs.filter(
      (x) =>
        [
          "logType",
          "actorType",
          "actionType",
          "adminId",
          "targetUserId",
          "sessionId",
        ].every((k) => !f[k] || String(x[k]) === String(f[k])) &&
        (!f.from || Date.parse(x.createdAt) >= Date.parse(f.from)) &&
        (!f.to || Date.parse(x.createdAt) <= Date.parse(f.to)),
    );
    const page = Number(f.page) || 1,
      limit = Number(f.limit) || 20,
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
  async fetchAuditLogById(i) {
    const x = state.auditLogs.find((v) => v.logId === String(i));
    if (!x) throw Error(`Audit log ${i} not found.`);
    return copy(x);
  },
};
export function resetAdminMock() {
  state = initial();
}
