import { Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import { FarmerDashboardPage } from './pages/FarmerDashboardPage.jsx';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { MyBookingsPage } from './pages/MyBookingsPage.jsx';
import { OwnerDashboardPage } from './pages/OwnerDashboardPage.jsx';
import { PaymentsPage } from './pages/PaymentsPage.jsx';
import { RegisterPage } from './pages/RegisterPage.jsx';
import { ResetPasswordPage } from './pages/ResetPasswordPage.jsx';
import { SearchStoragePage } from './pages/SearchStoragePage.jsx';
import { TransporterDashboardPage } from './pages/TransporterDashboardPage.jsx';
import { TrucksPage } from './pages/TrucksPage.jsx';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/search-storage" element={<SearchStoragePage />} />
      <Route path="/trucks" element={<TrucksPage />} />

      <Route
        path="/farmer/dashboard"
        element={
          <ProtectedRoute allowedRoles={['Farmer']}>
            <FarmerDashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/farmer/bookings"
        element={
          <ProtectedRoute allowedRoles={['Farmer']}>
            <MyBookingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/farmer/payments"
        element={
          <ProtectedRoute allowedRoles={['Farmer']}>
            <PaymentsPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/owner/dashboard"
        element={
          <ProtectedRoute allowedRoles={['Owner']}>
            <OwnerDashboardPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/transporter/dashboard"
        element={
          <ProtectedRoute allowedRoles={['Transporter']}>
            <TransporterDashboardPage />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <ErrorBoundary>
          <AppRoutes />
        </ErrorBoundary>
      </AuthProvider>
    </ToastProvider>
  );
}
