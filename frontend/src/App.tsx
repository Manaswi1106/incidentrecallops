import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DashboardLayout } from './components/DashboardLayout';
import { AuthPage } from './pages/AuthPage';
import { HomePage } from './pages/HomePage';
import { AlertsPage } from './pages/AlertsPage';
import { OnCallPage } from './pages/OnCallPage';
import { IncidentsPage } from './pages/IncidentsPage';
import { IncidentDetailPage } from './pages/IncidentDetailPage';
import { PostIncidentPage } from './pages/PostIncidentPage';
import { StatusPagesPage } from './pages/StatusPagesPage';
import { MetricsPage } from './pages/MetricsPage';
import { AiAgentsPage } from './pages/AiAgentsPage';
import { CatalogsPage } from './pages/CatalogsPage';
import { WorkflowsPage } from './pages/WorkflowsPage';
import { SettingsPage } from './pages/SettingsPage';
import { AgentsPage } from './pages/AgentsPage';

const AppRoutes: React.FC = () => {
  const { loading, user } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white text-xs text-gray-500">
        Loading RecallOps AI...
      </div>
    );
  }

  return (
    <Routes>
      {/* Optional public marketing overview from Rootly /agents */}
      <Route path="/agents-overview" element={<AgentsPage onOpenTriggerModal={() => {}} />} />

      {!user ? (
        <>
          <Route path="/login" element={<AuthPage />} />
          <Route path="*" element={<AuthPage />} />
        </>
      ) : (
        <Route element={<DashboardLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/alerts" element={<AlertsPage />} />
          <Route path="/on-call" element={<OnCallPage />} />
          <Route path="/incidents" element={<IncidentsPage />} />
          <Route path="/incidents/:id" element={<IncidentDetailPage />} />
          <Route path="/post-incident" element={<PostIncidentPage />} />
          <Route path="/status-pages" element={<StatusPagesPage />} />
          <Route path="/metrics" element={<MetricsPage />} />
          <Route path="/ai-agents" element={<AiAgentsPage />} />
          <Route path="/catalogs" element={<CatalogsPage />} />
          <Route path="/workflows" element={<WorkflowsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      )}
    </Routes>
  );
};

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
