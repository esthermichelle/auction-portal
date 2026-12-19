import React, { useCallback, useEffect, useState } from "react";
import { getErrorMessage } from "../api/client.js";
import {
  ADMIN_DEMO_BANNER,
  adminApproveWin,
  adminRejectWin,
  approveSession,
  cancelSession,
  closeSession,
  createSellerAccount,
  extendSession,
  fetchAdminUsers,
  fetchEscalatedApprovals,
  fetchManagedSessions,
  refundSessionDeposit,
  fetchUserById,
  isAdminMockMode,
  previewOverdueDefaults,
  processOverdueDefaults,
  resumeSession,
  returnSession,
  suspendSession,
  updateBidderVerification,
  updateUserAccountStatus,
} from "../api/admin.js";
import { ConfirmActionModal } from "../components/admin/ConfirmActionModal.jsx";
import { SessionsTab } from "../components/admin/SessionsTab.jsx";
import { EscalationsTab } from "../components/admin/EscalationsTab.jsx";
import { DefaultsTab } from "../components/admin/DefaultsTab.jsx";
import { DepositRefundsTab } from "../components/admin/DepositRefundsTab.jsx";
import { UsersVerificationTab } from "../components/admin/UsersVerificationTab.jsx";
import { AuditLogsPage } from "./AuditLogsPage.jsx";
import "../styles/admin.css";

const TABS = [
  ["sessions", "Sessions & Closing"],
  ["escalations", "Escalated Approvals"],
  ["defaults", "Overdue Defaults"],
  ["refunds", "Deposit Refunds"],
  ["users", "Users & Verification"],
  ["audit", "Audit Logs"],
];

export function AdminDashboardPage() {
  const [tab, setTab] = useState("sessions");
  const [tick, setTick] = useState(0);
  const [banner, setBanner] = useState("");
  const [spec, setSpec] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState("");

  const [escalations, setEscalations] = useState([]);
  const [escalationsLoading, setEscalationsLoading] = useState(true);
  const [escalationsError, setEscalationsError] = useState("");

  const [defaults, setDefaults] = useState([]);
  const [defaultsLoading, setDefaultsLoading] = useState(true);
  const [defaultsError, setDefaultsError] = useState("");
  const [lastResult, setLastResult] = useState(null);
  const [processing, setProcessing] = useState(false);

  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState("");



  const refresh = useCallback(() => {
    setTick((currentTick) => currentTick + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setSessionsLoading(true);

    fetchManagedSessions({ page: 1, limit: 50, signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setSessions(result.data);
        setSessionsError("");
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setSessions([]);
        setSessionsError(getErrorMessage(error, "Could not load sessions."));
      })
      .finally(() => {
        if (controller.signal.aborted) return;
        setSessionsLoading(false);
      });

    return () => controller.abort();
  }, [tick]);

  useEffect(() => {
    let isCurrent = true;
    setEscalationsLoading(true);

    fetchEscalatedApprovals()
      .then((result) => {
        if (!isCurrent) return;
        setEscalations(result);
        setEscalationsError("");
      })
      .catch((error) => {
        if (!isCurrent) return;
        setEscalations([]);
        setEscalationsError(
          getErrorMessage(error, "Could not load escalated approvals."),
        );
      })
      .finally(() => {
        if (isCurrent) setEscalationsLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [tick]);

  useEffect(() => {
    let isCurrent = true;
    setDefaultsLoading(true);

    previewOverdueDefaults()
      .then((result) => {
        if (!isCurrent) return;
        setDefaults(result);
        setDefaultsError("");
      })
      .catch((error) => {
        if (!isCurrent) return;
        setDefaults([]);
        setDefaultsError(
          getErrorMessage(error, "Could not load overdue defaults preview."),
        );
      })
      .finally(() => {
        if (isCurrent) setDefaultsLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [tick]);

  useEffect(() => {
    const controller = new AbortController();
    setUsersLoading(true);

    fetchAdminUsers({}, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setUsers(result);
        setUsersError("");
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setUsers([]);
        setUsersError(
          getErrorMessage(error, "User directory endpoint unavailable."),
        );
      })
      .finally(() => {
        if (controller.signal.aborted) return;
        setUsersLoading(false);
      });

    return () => controller.abort();
  }, [tick]);



  function confirm(actionSpec) {
    setActionError("");
    setSpec({ ...actionSpec, nonce: Date.now() });
  }

  function cancel() {
    if (busy) return;
    setSpec(null);
    setActionError("");
  }

  async function run(payload) {
    if (!spec) return;

    setBusy(true);
    setActionError("");

    try {
      const message = await spec.execute(payload);
      setSpec(null);
      setBanner(message);
      refresh();
    } catch (error) {
      setActionError(getErrorMessage(error, "Operation failed."));
    } finally {
      setBusy(false);
    }
  }

  function sessionAction(actionName, session) {
    const sessionId = session.sessionId;
    const actionConfigs = {
      CLOSE_SESSION: {
        title: `Close session #${sessionId}?`,
        description: `Closing "${session.title}" ends bidding immediately and moves active listings to settlement review.`,
        confirmLabel: "Close session",
        tone: "danger",
        showReason: true,
        execute: async ({ reason }) => {
          await closeSession(sessionId, reason);
          return `Session #${sessionId} closed successfully.`;
        },
      },
      APPROVE_SESSION: {
        title: `Approve session #${sessionId}?`,
        description: `Approving "${session.title}" schedules it for the auction. Confirm that its listings and schedule are ready.`,
        confirmLabel: "Approve session",
        tone: "primary",
        execute: async () => {
          await approveSession(sessionId);
          return `Session #${sessionId} approved and scheduled.`;
        },
      },
      RETURN_SESSION: {
        title: `Return session #${sessionId} to draft?`,
        description: `Returning "${session.title}" to draft removes it from the approval queue until the seller resubmits it.`,
        confirmLabel: "Return to draft",
        requireReason: true,
        execute: async ({ reason }) => {
          await returnSession(sessionId, reason);
          return `Session #${sessionId} returned to DRAFT.`;
        },
      },
      SUSPEND_SESSION: {
        title: `Suspend live session #${sessionId}?`,
        description: `Suspending "${session.title}" pauses bidding while the issue is reviewed.`,
        confirmLabel: "Suspend session",
        requireReason: true,
        execute: async ({ reason }) => {
          await suspendSession(sessionId, reason);
          return `Session #${sessionId} suspended.`;
        },
      },
      RESUME_SESSION: {
        title: `Resume session #${sessionId}?`,
        description: `Resuming "${session.title}" reopens bidding. You can optionally set a new end time.`,
        confirmLabel: "Resume session",
        tone: "primary",
        showReason: true,
        showEndTime: true,
        execute: async (payload) => {
          await resumeSession(sessionId, payload);
          return `Session #${sessionId} resumed and is now LIVE.`;
        },
      },
      EXTEND_SESSION: {
        title: `Extend session #${sessionId}?`,
        description: `Set a new end time for "${session.title}" and provide the reason for the extension.`,
        confirmLabel: "Extend session",
        tone: "gold",
        requireReason: true,
        showEndTime: true,
        endTimeRequired: true,
        execute: async (payload) => {
          await extendSession(sessionId, payload);
          return `Session #${sessionId} end time extended.`;
        },
      },
      CANCEL_SESSION: {
        title: `Cancel session #${sessionId}?`,
        description: `Cancelling "${session.title}" stops the auction and prevents further bidding.`,
        confirmLabel: "Cancel session",
        requireReason: true,
        execute: async ({ reason }) => {
          await cancelSession(sessionId, reason);
          return `Session #${sessionId} cancelled.`;
        },
      },
    };

    confirm(actionConfigs[actionName]);
  }

  function decideWinner(escalation, isApproved) {
    confirm({
      title: `${isApproved ? "Approve" : "Reject"} win for listing #${escalation.listingId}?`,
      confirmLabel: isApproved ? "Approve win" : "Reject win",
      tone: isApproved ? "gold" : "danger",
      requireReason: !isApproved,
      showReason: isApproved,
      execute: async ({ reason }) => {
        if (isApproved) {
          await adminApproveWin(escalation.listingId, reason);
        } else {
          await adminRejectWin(escalation.listingId, reason);
        }

        return `Listing #${escalation.listingId} win ${isApproved ? "approved" : "rejected"} on behalf of seller.`;
      },
    });
  }

  function requestDefaultProcessing() {
    confirm({
      title: "Process overdue defaults now?",
      description: defaults.length
        ? `This will process ${defaults.length} overdue installment(s), forfeit deposits, and mark defaulting bidders as DEFAULTED.`
        : "No overdue installments are currently previewed. Running this will confirm there is nothing to process.",
      confirmLabel: "Process Defaults",
      execute: async () => {
        setProcessing(true);

        try {
          const result = await processOverdueDefaults();
          setLastResult(result);
          return result.processedCount
            ? `Processed ${result.processedCount} overdue default(s); ${result.defaultedBidderIds.length} bidder(s) defaulted.`
            : "Nothing to process — no overdue defaults found.";
        } finally {
          setProcessing(false);
        }
      },
    });
  }
  async function handleCreateSeller(payload) {
    await createSellerAccount(payload);

    setBanner(`Seller account created: ${payload.email}`);

    refresh();
  }
  function decideVerification(user, verificationStatus) {
    const isRejected = verificationStatus === "REJECTED";

    confirm({
      title: `${isRejected ? "Reject verification for" : "Verify bidder"} #${user.userId}?`,
      confirmLabel: isRejected ? "Reject verification" : "Approve verification",
      tone: isRejected ? "danger" : "primary",
      requireReason: isRejected,
      showReason: !isRejected,
      execute: async ({ reason }) => {
        await updateBidderVerification(user.userId, {
          verificationStatus,
          reason,
        });
        return `Bidder #${user.userId} verification updated to ${verificationStatus}.`;
      },
    });
  }

  function changeUserStatus(user, accountStatus) {
    confirm({
      title: `Set user #${user.userId} to ${accountStatus}?`,
      confirmLabel: `Set ${accountStatus}`,
      requireReason: true,
      execute: async ({ reason }) => {
        await updateUserAccountStatus(user.userId, { accountStatus, reason });
        return `User #${user.userId} status changed to ${accountStatus}.`;
      },
    });
  }

  const liveSessionCount = sessions.filter(
    (session) => session.status === "LIVE",
  ).length;
  const pendingEscalationCount = escalations.filter(
    (escalation) => escalation.approvalStatus === "PENDING",
  ).length;
  const pendingVerificationCount = users.filter(
    (user) =>
      user.userRole === "BIDDER" && user.verificationStatus === "PENDING",
  ).length;

  const kpis = [
    {
      label: "Live sessions",
      value: sessionsError ? "—" : liveSessionCount,
      description: `${sessions.length} total managed`,
      isWarning: false,
    },
    {
      label: isAdminMockMode() ? "Escalated approvals" : "Pending winner approvals",
      value: escalationsError ? "—" : pendingEscalationCount,
      description: isAdminMockMode() ? "awaiting admin decision" : "awaiting seller decision",
      isWarning: pendingEscalationCount > 0,
    },
    {
      label: isAdminMockMode() ? "Overdue defaults" : "Defaulted listings",
      value: defaultsError ? "—" : defaults.length,
      description: isAdminMockMode() ? "ready to process" : "processed by background jobs",
      isWarning: defaults.length > 0,
    },
    {
      label: "Pending verifications",
      value: usersError ? "—" : pendingVerificationCount,
      description: "bidder reviews",
      isWarning: false,
    },
  ];

  return (
    <div className="bidder-dashboard admin-dashboard">
      {isAdminMockMode() && (
        <div className="alert alert--info demo-mode-banner" role="status">
          {ADMIN_DEMO_BANNER}
        </div>
      )}
      <section className="bidder-hero">
        <div>
          <h1 className="bidder-hero__title">Admin Dashboard</h1>
          <p className="bidder-hero__subtitle">
            Auction sessions, winner approvals, deposit refunds,
            account governance and audit logs
          </p>
        </div>
        <div className="bidder-kpi-grid">
          {kpis.map((kpi) => (
            <div
              className={`bidder-kpi${kpi.isWarning ? " is-warn" : ""}`}
              key={kpi.label}
            >
              <span className="bidder-kpi__label">{kpi.label}</span>
              <span className="bidder-kpi__value">{kpi.value}</span>
              <span className="bidder-kpi__meta">{kpi.description}</span>
            </div>
          ))}
        </div>
      </section>

      {banner && (
        <div
          className="alert alert--success admin-operation-banner"
          role="status"
        >
          <span>{banner}</span>
          <button
            type="button"
            className="btn btn--outline btn--sm"
            onClick={() => setBanner("")}
          >
            Dismiss
          </button>
        </div>
      )}

      <nav
        className="bidder-tabs"
        role="tablist"
        aria-label="Admin dashboard sections"
      >
        {TABS.filter(([tabId]) => tabId !== "refunds" || !isAdminMockMode()).map(([tabId, label]) => (
          <button
            key={tabId}
            type="button"
            role="tab"
            id={`admin-tab-${tabId}`}
            aria-selected={tab === tabId}
            className={`bidder-tab ${tab === tabId ? "is-active" : ""}`}
            onClick={() => setTab(tabId)}
          >
            {!isAdminMockMode() && tabId === "escalations" ? "Winner Approvals" : !isAdminMockMode() && tabId === "defaults" ? "Defaulted Listings" : label}
          </button>
        ))}
      </nav>

      <div role="tabpanel" aria-labelledby={`admin-tab-${tab}`}>
        {tab === "sessions" && (
          <SessionsTab
            sessions={sessions}
            loading={sessionsLoading}
            error={sessionsError}
            onActionRequest={sessionAction}
            allowManualClose={isAdminMockMode()}
          />
        )}
        {tab === "escalations" && (
          <EscalationsTab
            escalations={escalations}
            loading={escalationsLoading}
            error={escalationsError}
            readOnly={!isAdminMockMode()}
            onApproveWin={(escalation) => decideWinner(escalation, true)}
            onRejectWin={(escalation) => decideWinner(escalation, false)}
          />
        )}
        {tab === "defaults" && (
          <DefaultsTab
            preview={defaults}
            loading={defaultsLoading}
            error={defaultsError}
            lastResult={lastResult}
            processing={processing}
            onRefreshPreview={refresh}
            onRequestProcess={requestDefaultProcessing}
            readOnly={!isAdminMockMode()}
          />
        )}
        {tab === "refunds" && !isAdminMockMode() && (
          <DepositRefundsTab
            sessions={sessions}
            refreshTick={tick}
            onRefund={(row) => confirm({
              title: `Refund deposit for bidder #${row.bidderId}?`,
              description: `Session #${row.sessionId}. This records the eligible deposit as refunded.`,
              confirmLabel: "Refund deposit",
              showReason: true,
              execute: async ({ reason }) => {
                await refundSessionDeposit(row.sessionId, row.bidderId, reason);
                return `Deposit for bidder #${row.bidderId} refunded.`;
              },
            })}
          />
        )}
        {tab === "users" && (
          <UsersVerificationTab
            users={users}
            listLoading={usersLoading}
            listError={usersError}
            refreshTick={tick}
            onLookupUser={fetchUserById}
            onVerificationDecision={decideVerification}
            onStatusChange={changeUserStatus}
            onCreateSeller={isAdminMockMode() ? undefined : handleCreateSeller}
          />
        )}
        {tab === "audit" && (
          <AuditLogsPage />
        )}
      </div>

      <ConfirmActionModal
        key={spec?.nonce}
        open={Boolean(spec)}
        title={spec?.title}
        description={spec?.description}
        confirmLabel={spec?.confirmLabel ?? "Confirm"}
        tone={spec?.tone ?? "danger"}
        requireReason={Boolean(spec?.requireReason)}
        showReason={Boolean(spec?.showReason)}
        showEndTime={Boolean(spec?.showEndTime)}
        endTimeRequired={Boolean(spec?.endTimeRequired)}
        submitting={busy}
        error={actionError}
        onCancel={cancel}
        onConfirm={run}
      />
    </div>
  );
}

export default AdminDashboardPage;
