import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import {
  Home,
  Bell,
  PhoneCall,
  AlertTriangle,
  FileText,
  Activity,
  BarChart3,
  BrainCircuit,
  BookOpen,
  GitBranch,
  Settings,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronDown,
  LogOut,
  Plus,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from './BrandLogo';
import { GlobalSearchModal } from './GlobalSearchModal';

const PRIMARY_NAV = [
  { label: 'Home', to: '/', icon: Home },
  { label: 'Alerts', to: '/alerts', icon: Bell },
  { label: 'On-Call', to: '/on-call', icon: PhoneCall },
  { label: 'Incidents', to: '/incidents', icon: AlertTriangle },
  { label: 'Post-Incident', to: '/post-incident', icon: FileText },
];

const SECONDARY_NAV = [
  { label: 'Status Pages', to: '/status-pages', icon: Activity },
  { label: 'Metrics', to: '/metrics', icon: BarChart3 },
  { label: 'AI & Agents', to: '/ai-agents', icon: BrainCircuit },
  { label: 'Catalogs', to: '/catalogs', icon: BookOpen },
  { label: 'Workflows', to: '/workflows', icon: GitBranch },
  { label: 'Settings', to: '/settings', icon: Settings },
];

export const DashboardLayout: React.FC = () => {
  const { user, workspace, workspaces, role, logout, switchWorkspace, createWorkspace } = useAuth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const isActive = (to: string) => {
    if (to === '/') return location.pathname === '/';
    return location.pathname === to || location.pathname.startsWith(`${to}/`);
  };

  const initials = (user?.name || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    await createWorkspace(newWsName.trim(), user?.timezone || 'UTC');
    setNewWsName('');
    setWsMenuOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-white text-[#100f12]">
      {/* Light Grey Rootly-Inspired Sidebar */}
      <aside
        aria-label="Workspace navigation"
        className={`sticky top-0 flex h-screen shrink-0 flex-col border-r border-gray-200 bg-[#f7f7f9] transition-all duration-200 ${
          collapsed ? 'w-[68px]' : 'w-[248px]'
        }`}
      >
        {/* Top Brand + Collapse */}
        <div className="flex h-14 items-center justify-between border-b border-gray-200/80 px-3">
          {!collapsed && (
            <Link to="/" className="truncate">
              <BrandLogo />
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-200/60 hover:text-gray-900"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        {/* Workspace Selector */}
        {!collapsed && (
          <div className="relative px-3 pt-3">
            <button
              type="button"
              onClick={() => setWsMenuOpen(!wsMenuOpen)}
              className="flex w-full items-center justify-between rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-left text-xs font-medium text-gray-900 shadow-sm hover:border-[#d9cffa]"
            >
              <div className="truncate">
                <div className="truncate font-semibold">{workspace?.name || 'Workspace'}</div>
                <div className="text-[10px] text-gray-500 capitalize">{role}</div>
              </div>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-400" />
            </button>

            {wsMenuOpen && (
              <div className="absolute left-3 right-3 top-full z-30 mt-1 rounded-xl border border-gray-200 bg-white p-2 shadow-lg">
                <div className="mb-1 px-2 text-[10px] font-semibold uppercase text-gray-400">Switch Workspace</div>
                <div className="max-h-36 overflow-y-auto space-y-0.5">
                  {workspaces.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => {
                        switchWorkspace(w.id);
                        setWsMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs ${
                        w.id === workspace?.id ? 'bg-[#ebe5ff] font-semibold text-[#4a3e8a]' : 'text-gray-700 hover:bg-gray-100'
                      }`}
                    >
                      <span className="truncate">{w.name}</span>
                      <span className="text-[10px] uppercase text-gray-400">{w.role}</span>
                    </button>
                  ))}
                </div>
                <form onSubmit={handleCreateWorkspace} className="mt-2 flex gap-1 border-t border-gray-100 pt-2">
                  <input
                    type="text"
                    value={newWsName}
                    onChange={(e) => setNewWsName(e.target.value)}
                    placeholder="New workspace..."
                    className="w-full rounded border border-gray-200 px-2 py-1 text-xs"
                  />
                  <button
                    type="submit"
                    aria-label="Create workspace"
                    className="rounded bg-[#6d55bd] px-2 py-1 text-white hover:bg-[#4a3e8a]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {/* Global Search (Ctrl+K) */}
        <div className="px-3 pt-2.5">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex w-full items-center justify-between rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-500 hover:border-[#d9cffa]"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="h-3.5 w-3.5 shrink-0" />
              {!collapsed && <span>Search</span>}
            </span>
            {!collapsed && (
              <kbd className="rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 font-mono text-[10px] text-gray-500">
                Ctrl+K
              </kbd>
            )}
          </button>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Main sections" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
          <ul className="space-y-0.5">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.to);
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? item.label : undefined}
                    className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
                      active
                        ? 'bg-[#ebe5ff] text-[#4a3e8a]'
                        : 'text-gray-600 hover:bg-gray-200/50 hover:text-gray-900'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#6d55bd]' : 'text-gray-500'}`} />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>

          <div className="border-t border-gray-200 pt-3">
            <ul className="space-y-0.5">
              {SECONDARY_NAV.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.to);
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      aria-current={active ? 'page' : undefined}
                      title={collapsed ? item.label : undefined}
                      className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
                        active
                          ? 'bg-[#ebe5ff] text-[#4a3e8a]'
                          : 'text-gray-600 hover:bg-gray-200/50 hover:text-gray-900'
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#6d55bd]' : 'text-gray-500'}`} />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </nav>

        {/* RecallOps AI Agent Quick Access Card (Replacing Rootly Slack Promo) */}
        {!collapsed && (
          <div className="mx-3 mb-3 rounded-xl border border-[#d9cffa] bg-[#f7f5ff] p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#4a3e8a]">
              <Sparkles className="h-3.5 w-3.5 text-[#6d55bd]" />
              RecallOps AI Agent
            </div>
            <p className="mt-1 text-[11px] leading-snug text-gray-600">
              Query Vectorize Hindsight memories &amp; investigate active incidents.
            </p>
            <Link
              to="/ai-agents"
              className="mt-2 inline-block text-[11px] font-semibold text-[#6d55bd] hover:underline"
            >
              Open AI &amp; Hindsight →
            </Link>
          </div>
        )}

        {/* Authenticated User Footer */}
        <div className="border-t border-gray-200 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                style={{ backgroundColor: user?.avatar_color || '#6d55bd' }}
              >
                {initials}
              </span>
              {!collapsed && (
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-gray-900">{user?.name}</div>
                  <div className="truncate text-[10px] text-gray-500">{user?.email}</div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={logout}
              title="Sign out"
              aria-label="Sign out"
              className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-200/70 hover:text-gray-700"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main id="main" className="min-w-0 flex-1 bg-white">
        <Outlet />
      </main>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
};
