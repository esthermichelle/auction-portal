import { Navigate, Route, Routes } from 'react-router-dom';

import { Layout } from './components/Layout.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';

import { AuditLogsPage } from './pages/AuditLogsPage.jsx';
import { AdminDashboardPage } from './pages/AdminDashboardPage.jsx';
import { BidderDashboardPage } from './pages/BidderDashboardPage.jsx';
import { SellerDashboardPage } from './pages/SellerDashboardPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { RegisterPage } from './pages/RegisterPage.jsx';
import { UnauthorizedPage } from './pages/UnauthorizedPage.jsx';
import { PublicAuctionsPage } from './pages/PublicAuctionsPage.jsx';
import { SessionDetailPage } from './pages/SessionDetailPage.jsx';
import { ListingDetailPage } from './pages/ListingDetailPage.jsx';
import { AccountPage } from './pages/AccountPage.jsx';
import { AdminReferenceDataPage } from './pages/AdminReferenceDataPage.jsx';
import { AdminUsersPage } from './pages/AdminUsersPage.jsx';
import { AdminSessionsPage } from './pages/AdminSessionsPage.jsx';
import { AdminSessionDetailPage } from './pages/AdminSessionDetailPage.jsx';

function AdminDashboard() {
  return (
    <ProtectedRoute allowedRoles={['ADMIN']}>
      <Layout>
        <AdminDashboardPage />
      </Layout>
    </ProtectedRoute>
  );
}

function BidderDashboard() {
  return (
    <ProtectedRoute allowedRoles={['BIDDER']}>
      <Layout>
        <BidderDashboardPage />
      </Layout>
    </ProtectedRoute>
  );
}

function SellerDashboard() {
  return (
    <ProtectedRoute allowedRoles={['SELLER']}>
      <Layout>
        <SellerDashboardPage />
      </Layout>
    </ProtectedRoute>
  );
}

function AdminAuditLogs() {
  return (
    <ProtectedRoute allowedRoles={['ADMIN']}>
      <Layout>
        <AuditLogsPage />
      </Layout>
    </ProtectedRoute>
  );
}

function AdminReferenceData() {
  return (
    <ProtectedRoute allowedRoles={['ADMIN']}>
      <Layout><AdminReferenceDataPage /></Layout>
    </ProtectedRoute>
  );
}

function AdminUsers() {
  return (
    <ProtectedRoute allowedRoles={['ADMIN']}>
      <Layout><AdminUsersPage /></Layout>
    </ProtectedRoute>
  );
}

function AdminSessions() {
  return (
    <ProtectedRoute allowedRoles={['ADMIN']}>
      <Layout><AdminSessionsPage /></Layout>
    </ProtectedRoute>
  );
}

function AdminSessionDetail() {
  return (
    <ProtectedRoute allowedRoles={['ADMIN']}>
      <Layout><AdminSessionDetailPage /></Layout>
    </ProtectedRoute>
  );
}

function Account() {
  return (
    <ProtectedRoute allowedRoles={['ADMIN', 'SELLER', 'BIDDER']}>
      <Layout>
        <AccountPage />
      </Layout>
    </ProtectedRoute>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/unauthorized" element={<UnauthorizedPage />} />
      <Route path="/" element={<Layout><PublicAuctionsPage /></Layout>} />
      <Route path="/auctions" element={<Layout><PublicAuctionsPage /></Layout>} />
      <Route path="/auctions/:sessionId" element={<Layout><SessionDetailPage /></Layout>} />
      <Route path="/listings/:listingId" element={<Layout><ListingDetailPage /></Layout>} />
      <Route path="/account" element={<Account />} />
      <Route path="/admin/reference-data" element={<AdminReferenceData />} />
      <Route path="/admin/users" element={<AdminUsers />} />
      <Route path="/admin/sessions" element={<AdminSessions />} />
      <Route path="/admin/sessions/:sessionId" element={<AdminSessionDetail />} />
      <Route path="/bidder" element={<BidderDashboard />} />
      <Route path="/seller" element={<SellerDashboard />} />
      <Route path="/admin/audit-logs" element={<AdminAuditLogs />} />
      <Route path="/admin" element={<AdminDashboard />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
