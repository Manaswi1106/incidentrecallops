import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, clearStoredAuth, getStoredToken, setStoredAuth } from '../api/client';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  avatar_color: string;
  timezone: string;
  notification_prefs: Record<string, boolean>;
  mobile_number?: string;
  phone_notifications_enabled?: boolean;
  phone_consent?: boolean;
  availability_status?: string;
}

export interface AuthWorkspace {
  id: number;
  name: string;
  slug: string;
  timezone: string;
  settings: Record<string, unknown>;
}

export interface WorkspaceOption {
  id: number;
  name: string;
  slug: string;
  role: string;
}

interface AuthResponse {
  user: AuthUser;
  workspace: AuthWorkspace;
  role: string;
  workspaces: WorkspaceOption[];
  access_token?: string;
}

interface AuthContextValue {
  loading: boolean;
  user: AuthUser | null;
  workspace: AuthWorkspace | null;
  role: string;
  workspaces: WorkspaceOption[];
  login: (email: string, password: string) => Promise<void>;
  signup: (data: { name: string; email: string; password: string; workspace_name: string; timezone: string }) => Promise<void>;
  logout: () => Promise<void>;
  switchWorkspace: (workspaceId: number) => Promise<void>;
  createWorkspace: (name: string, timezone: string) => Promise<void>;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [workspace, setWorkspace] = useState<AuthWorkspace | null>(null);
  const [role, setRole] = useState('viewer');
  const [workspaces, setWorkspaces] = useState<WorkspaceOption[]>([]);

  const applyPayload = (data: AuthResponse) => {
    setUser(data.user);
    setWorkspace(data.workspace);
    setRole(data.role);
    setWorkspaces(data.workspaces);
    if (data.access_token) {
      setStoredAuth(data.access_token, data.workspace.id);
    }
  };

  const refreshMe = async () => {
    if (!getStoredToken()) {
      setUser(null);
      setWorkspace(null);
      setLoading(false);
      return;
    }
    try {
      const data = await api.get<AuthResponse>('/auth/me');
      applyPayload(data);
    } catch {
      clearStoredAuth();
      setUser(null);
      setWorkspace(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshMe();
    const onUnauth = () => {
      setUser(null);
      setWorkspace(null);
    };
    window.addEventListener('recallops:unauthorized', onUnauth);
    return () => window.removeEventListener('recallops:unauthorized', onUnauth);
  }, []);

  const login = async (email: string, password: string) => {
    const data = await api.post<AuthResponse>('/auth/login', { email, password });
    applyPayload(data);
  };

  const signup = async (body: { name: string; email: string; password: string; workspace_name: string; timezone: string }) => {
    const data = await api.post<AuthResponse>('/auth/signup', body);
    applyPayload(data);
  };

  const logout = async () => {
    await api.post('/auth/logout').catch(() => {});
    clearStoredAuth();
    setUser(null);
    setWorkspace(null);
    setWorkspaces([]);
  };

  const switchWorkspace = async (workspaceId: number) => {
    const data = await api.post<AuthResponse>(`/auth/workspaces/${workspaceId}/switch`);
    applyPayload(data);
  };

  const createWorkspace = async (name: string, timezone: string) => {
    const data = await api.post<AuthResponse>('/auth/workspaces', { name, timezone });
    applyPayload(data);
  };

  return (
    <AuthContext.Provider
      value={{ loading, user, workspace, role, workspaces, login, signup, logout, switchWorkspace, createWorkspace, refreshMe }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
