// src/App.tsx
// Main application with routing

import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { LoginPage } from './components/auth/LoginPage';
import { ForgotPasswordPage } from './components/auth/ForgotPasswordPage';
import { PasswordChangeForm } from './components/auth/PasswordChangeForm';
import { Dashboard } from './components/layout/Dashboard';
import { ForbiddenPage } from './components/layout/ForbiddenPage';
import { RoleBasedRoute } from './components/layout/RoleBasedRoute';
import { CompletionPage } from './components/completion/CompletionPage';
import { CompletionScannerPage } from './components/completion/CompletionScannerPage';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { UserManagementPage } from './components/admin/UserManagementPage';
import { SMTPConfigPage } from './components/admin/SMTPConfigPage';
import { EmailAutomationSettingsPage } from './components/admin/EmailAutomationSettingsPage';
import { PortalConfigPage } from './components/admin/PortalConfigPage';
import { AdminPasswordChange } from './components/admin/AdminPasswordChange';
import { MaterialImportPage } from './components/admin/MaterialImportPage';
import { BOMBuilderPage } from './components/admin/BOMBuilderPage';
import { PermissionsMatrixPage } from './components/admin/PermissionsMatrixPage';
import { FunctionGroupsPage } from './components/admin/FunctionGroupsPage';
import { SymfoniaIntegrationPage } from './components/admin/SymfoniaIntegrationPage';
import { SymfoniaSyncPage } from './components/admin/SymfoniaSyncPage';
import { SerialPatternSettings } from './components/admin/SerialPatternSettings';
import { HoneypotDashboardPage } from './components/admin/HoneypotDashboardPage';
import { PermissionDebugTool } from './components/admin/PermissionDebugTool';
import { SessionsManagementPage } from './components/admin/SessionsManagementPage';
import { FormBuilderPage } from './components/admin/FormBuilderPage';
import { FormBrandingLibraryPage } from './components/admin/FormBrandingLibraryPage';
import { SubsystemsPage } from './components/modules/SubsystemsPage';
import { TasksPage } from './components/modules/TasksPage';
import { PrefabricationPage } from './components/modules/PrefabricationPage';
import { NetworkPage } from './components/modules/NetworkPage';
import { BOMPage } from './components/modules/BOMPage';
import { DevicesPage } from './components/modules/DevicesPage';
import { DeviceDetailPage } from './components/devices/DeviceDetailPage';
import { UsersPage } from './components/modules/UsersPage';
import { ReportsPage } from './components/modules/ReportsPage';
import { DocumentsPage } from './components/modules/DocumentsPage';
import { PhotosPage } from './components/modules/PhotosPage';
import { NotificationsPage } from './components/modules/NotificationsPage';
import { RealizationPage } from './components/modules/RealizationPage';
import { RealizationOrderPage } from './components/realization/RealizationOrderPage';
import { RealizationSettingsPage } from './components/realization/RealizationSettingsPage';
import { LateExtraDaysPage } from './components/realization/LateExtraDaysPage';
import { SettingsPage } from './components/modules/SettingsPage';
import { ContractListPage } from './components/contracts/ContractListPage';
import { ContractDetailPage } from './components/contracts/ContractDetailPage';
import { AssetListPage } from './components/assets/AssetListPage';
import { AssetDetailPage } from './components/assets/AssetDetailPage';
import { AssetStatusHistoryPage } from './components/assets/AssetStatusHistoryPage';
import { WarehouseStockPage } from './components/modules/WarehouseStockPage';
import { BrigadesPage } from './components/brigades/BrigadesPage';
import { TasksMapPage } from './components/map/TasksMapPage';
import { CarsPage } from './components/cars/CarsPage';
import { useAuth } from './hooks/useAuth';
import { useTokenExpirationWarning } from './hooks/useTokenExpirationWarning';
import { usePermissionRefresh } from './hooks/usePermissionRefresh';
import { TokenExpirationModal } from './components/common/TokenExpirationModal';
import { TokenTimerWidget } from './components/common/TokenTimerWidget';
import { ConnectionStatusBanner } from './components/common/ConnectionStatusBanner';
import { initConnectionMonitor } from './services/connectionMonitor';
import { ThemeProvider } from './contexts/ThemeContext';
import { getSafeRedirectPath } from './utils/authRedirect';
import { useGroverUniverse } from './hooks/useGroverUniverse';
import { useGroverSpeech } from './hooks/useGroverSpeech';
import { GroverModal } from './components/grover/GroverModal';
import { AdminModal } from './components/grover/AdminModal';
import { PawOverlay } from './components/grover/PawOverlay';
import { AportBall } from './components/grover/AportBall';
import './styles/grover-anim.css';
import './styles/grover-theme.css';
import './styles/husky-theme.css';

// Protected Route Component
const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, requirePasswordChange } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (requirePasswordChange) {
    return <Navigate to="/change-password" replace />;
  }

  return <>{children}</>;
};

// Auth Route Component (redirect if already logged in)
const AuthRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, requirePasswordChange } = useAuth();
  const location = useLocation();
  const redirectTo = getSafeRedirectPath(location.state);

  if (isAuthenticated && !requirePasswordChange) {
    return <Navigate to={redirectTo} replace />;
  }

  return <>{children}</>;
};

function App() {
  const { isAuthenticated, logout } = useAuth();
  const {
    showWarning,
    secondsRemaining,
    refreshToken,
    isRefreshing,
    refreshError
  } = useTokenExpirationWarning();
  usePermissionRefresh();
  useGroverSpeech();
  const {
    activeModal,
    closeModal,
    paws,
    pawsActive,
    showBall,
    handleBallClick,
  } = useGroverUniverse();

  useEffect(() => {
    // Initialize connection monitor on app startup
    initConnectionMonitor();
  }, []);

  return (
    <ThemeProvider>
    <BrowserRouter>
      {/* Connection status banner */}
      <ConnectionStatusBanner />
      {/* ✅ DODAJ: Zegarek widoczny tylko dla zalogowanych użytkowników */}
      {isAuthenticated && <TokenTimerWidget />}
      
      {/* Modal ostrzeżenia o wygaśnięciu tokenu */}
      {showWarning && (
        <TokenExpirationModal
          secondsRemaining={secondsRemaining}
          onRefresh={refreshToken}
          onLogout={logout}
          isRefreshing={isRefreshing}
          error={refreshError}
        />
      )}
      
      {/* Grover Universe Easter Eggs */}
      {activeModal === 'grover' && <GroverModal onClose={closeModal} />}
      {activeModal === 'admin' && <AdminModal onClose={closeModal} />}
      <PawOverlay paws={paws} active={pawsActive} />
      {showBall && <AportBall onClick={handleBallClick} />}

      <Routes>
        {/* Public Routes */}
        <Route
          path="/login"
          element={
            <AuthRoute>
              <LoginPage />
            </AuthRoute>
          }
        />
        
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />

        {/* Force Password Change Route */}
        <Route path="/change-password" element={<PasswordChangeForm />} />

        {/* Protected Routes */}
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />

        {/* Module Routes */}
        <Route
          path="/contracts"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'contracts', action: 'read' }}>
                <ContractListPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/contracts/:id"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'contracts', action: 'read' }}>
                <ContractDetailPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/subsystems"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'subsystems', action: 'read' }}>
                <SubsystemsPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/tasks"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'tasks', action: 'read' }}>
                <TasksPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/prefabrication"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'prefabrication', action: 'read' }}>
                <PrefabricationPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/network"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'network', action: 'read' }}>
                <NetworkPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/bom"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'bom', action: 'read' }}>
                <BOMPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/devices"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'devices', action: 'read' }}>
                <DevicesPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/devices/:id"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'devices', action: 'read' }}>
                <DeviceDetailPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/assets"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'assets', action: 'read' }}>
                <AssetListPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/assets/:id"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'assets', action: 'read' }}>
                <AssetDetailPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/assets/:id/history"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'assets', action: 'read' }}>
                <AssetStatusHistoryPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/users"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'users', action: 'read' }}>
                <UsersPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/reports"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'reports', action: 'read' }}>
                <ReportsPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/documents"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'documents', action: 'read' }}>
                <DocumentsPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/photos"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'photos', action: 'read' }}>
                <PhotosPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/realization"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'realization', action: 'read' }}>
                <RealizationPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/realization/orders/:id"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'realization', action: 'read' }}>
                <RealizationOrderPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/realization/late-extra-days"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'realization', action: 'lateReport' }}>
                <LateExtraDaysPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/realization/settings"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'realization', action: 'read' }}>
                <RealizationSettingsPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/notifications"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'notifications', action: 'receiveAlerts' }}>
                <NotificationsPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'settings', action: 'read' }}>
                <SettingsPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />

        {/* Warehouse Stock Routes */}
        <Route
          path="/warehouse-stock"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'warehouse_stock', action: 'read' }}>
                <WarehouseStockPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />

        {/* Brigade Routes */}
        <Route
          path="/brigades"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'brigades', action: 'read' }}>
                <BrigadesPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />

        {/* Cars Routes */}
        <Route
          path="/cars"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'cars', action: 'read' }}>
                <CarsPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />

        {/* Completion Routes */}
        <Route
          path="/completion"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'completion', action: 'read' }}>
                <CompletionPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/completion/:id/scanner"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'completion', action: 'scan' }}>
                <CompletionScannerPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />

        {/* Map Route */}
        <Route
          path="/map"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'tasks', action: 'read' }}>
                <TasksMapPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />

        <Route path="/forbidden" element={<ForbiddenPage />} />

        {/* Admin Routes - AdminDashboard filters cards internally */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute>
              <AdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <UserManagementPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/smtp"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <SMTPConfigPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/email-automation"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <EmailAutomationSettingsPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/portal"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <PortalConfigPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/password"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <AdminPasswordChange />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/bom"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'bom', action: 'read' }}>
                <BOMBuilderPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/bom/import"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'bom', action: 'create' }}>
                <MaterialImportPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/forms/branding"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'forms', action: 'update' }}>
                <FormBrandingLibraryPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/forms"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'forms', action: 'read' }}>
                <FormBuilderPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/permissions"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <PermissionsMatrixPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/function-groups"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <FunctionGroupsPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/function-groups/permissions"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <PermissionsMatrixPage variant="functionGroups" />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/integracjaS"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <SymfoniaIntegrationPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/symfonia-sync"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <SymfoniaSyncPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/serial-patterns"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <SerialPatternSettings />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/honeypot"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <HoneypotDashboardPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/sessions"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <SessionsManagementPage />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/debug-permissions"
          element={
            <ProtectedRoute>
              <RoleBasedRoute requiredPermission={{ module: 'all', action: 'access' }}>
                <PermissionDebugTool />
              </RoleBasedRoute>
            </ProtectedRoute>
          }
        />

        {/* Default redirect */}
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
