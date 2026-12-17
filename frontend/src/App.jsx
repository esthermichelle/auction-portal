import { Navigate, Route, Routes } from 'react-router-dom';

import { Layout } from './components/Layout.jsx';
import { LoadingState } from './components/LoadingState.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import { homePathForRole, useAuth } from './context/AuthContext.jsx';

import { AuditLogsPage } from './pages/AuditLogsPage.jsx';
import { AdminDashboardPage } from './pages/AdminDashboardPage.jsx';
import { BidderDashboardPage } from './pages/BidderDashboardPage.jsx';
import { SellerDashboardPage } from './pages/SellerDashboardPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { RegisterPage } from './pages/RegisterPage.jsx';
import { UnauthorizedPage } from './pages/UnauthorizedPage.jsx';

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

function HomeRedirect() {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return <LoadingState label="Restoring your session…" />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return (
    <Navigate
      to={homePathForRole(user?.userRole)}
      replace
    />
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/unauthorized" element={<UnauthorizedPage />} />
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/bidder" element={<BidderDashboard />} />
      <Route path="/seller" element={<SellerDashboard />} />
      <Route path="/admin/*" element={<AdminDashboard />} />
      <Route path="/admin/audit-logs" element={<AdminAuditLogs />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
