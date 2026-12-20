import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import { AuthProvider } from './context/AuthProvider';
import ChangePasswordPage from './pages/ChangePasswordPage';
import CheckpointManagementPage from './pages/CheckpointManagementPage';
import CheckpointTerminalPage from './pages/CheckpointTerminalPage';
import ComputersPage from './pages/ComputersPage';
import DashboardPage from './pages/DashboardPage';
import LoginPage from './pages/LoginPage';
import ReconciliationPage from './pages/ReconciliationPage';
import StaffManagementPage from './pages/StaffManagementPage';
import StudentImportPage from './pages/StudentImportPage';
import StudentsPage from './pages/StudentsPage';

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/checkpoint" element={<CheckpointTerminalPage />} />

          <Route
            path="/dashboard"
            element={
              <ProtectedRoute title="Overview" badge="All checkpoints · Today">
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/staff"
            element={
              <ProtectedRoute permission="staff.manage" title="Staff accounts">
                <StaffManagementPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/checkpoints"
            element={
              <ProtectedRoute
                permission="checkpoints.manage"
                title="Checkpoints"
              >
                <CheckpointManagementPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/students"
            element={
              <ProtectedRoute
                permission={['students.view', 'students.manage']}
                title="Students & staff owners"
              >
                <StudentsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/reconciliation"
            element={
              <ProtectedRoute
                permission="students.manage"
                title="Record reconciliation"
              >
                <ReconciliationPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/computers"
            element={
              <ProtectedRoute
                permission={['computers.manage', 'computers.exit_return']}
                title="Computers & verification"
              >
                <ComputersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/imports"
            element={
              <ProtectedRoute
                permission={['students.import', 'students.import_assigned']}
                title="Student data import"
              >
                <StudentImportPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/account/password"
            element={
              <ProtectedRoute title="Account security">
                <ChangePasswordPage />
              </ProtectedRoute>
            }
          />

          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
