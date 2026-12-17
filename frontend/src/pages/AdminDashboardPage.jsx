import { useNavigate } from 'react-router-dom';

import AdminSidebar from '../components/admin/AdminSidebar.jsx';
import AdminSessionsTab from '../components/admin/AdminSessionsTab.jsx';

import '../styles/admin.css';

export function AdminDashboardPage() {
  const navigate = useNavigate();

  function handleSectionChange(section) {
    if (section === 'audit') {
      navigate('/admin/audit-logs');
    }
  }

  return (
    <div className="admin-workspace">
      <AdminSidebar
        activeSection="sessions"
        availableSections={['sessions', 'audit']}
        onSectionChange={handleSectionChange}
      />

      <section
        className="admin-content"
        aria-label="Auction session management"
      >
        <AdminSessionsTab />
      </section>
    </div>
  );
}