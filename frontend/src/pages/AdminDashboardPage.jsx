import React from 'react';
import {
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
} from 'react-router-dom';
import AdminSidebar from '../components/admin/AdminSidebar.jsx';
import AdminOverview from '../components/admin/AdminOverview.jsx';
import AdminSessionsTab from '../components/admin/AdminSessionsTab.jsx';
import AdminUsersPage from './AdminUsersPage.jsx';
import AdminReferenceDataPage from './AdminReferenceDataPage.jsx';
import '../styles/admin.css';
import '../components/admin/adminGovernance.css';

function SessionRoute() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  return (
    <AdminSessionsTab
      routeSessionId={sessionId ?? null}
      onNavigate={(id) =>
        navigate(
          id === null
            ? '/admin/sessions'
            : `/admin/sessions/${encodeURIComponent(id)}`,
        )
      }
    />
  );
}

export function AdminDashboardPage() {
  return (
    <div className="admin-workspace">
      <AdminSidebar />
      <div className="admin-content">
        <Routes>
          <Route index element={<AdminOverview />} />
          <Route path="sessions/:sessionId?" element={<SessionRoute />} />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="reference-data" element={<AdminReferenceDataPage />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </div>
    </div>
  );
}
export default AdminDashboardPage;
