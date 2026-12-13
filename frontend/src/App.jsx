import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import { homePathForRole, useAuth } from './context/AuthContext.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { RegisterPage } from './pages/RegisterPage.jsx';
import { RoleHomePage } from './pages/RoleHomePage.jsx';

function RoleHome({ role }) {
  return (
    <ProtectedRoute role={role}>
      <Layout>
        <RoleHomePage role={role} />
      </Layout>
    </ProtectedRoute>
  );
}

function HomeRedirect() {
  const { isAuthenticated, user } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={homePathForRole(user?.role)} replace />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/bidder" element={<RoleHome role="BIDDER" />} />
      <Route path="/seller" element={<RoleHome role="SELLER" />} />
      <Route path="/admin" element={<RoleHome role="ADMIN" />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
