import React, { useEffect, useState } from 'react';
import { Settings as SettingsIcon, CheckCircle2, AlertCircle, Shield, RefreshCw, Server } from 'lucide-react';
import { api, apiUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';

interface ProviderLiveStatus {
  provider: string;
  connected: boolean;
  status: string;
  source: string;
  error: string;
  endpoint?: string;
  model?: string;
  api_key_masked?: string;
  org_slug?: string;
  project_slug?: string;
  auth_token_masked?: string;
  webhook_endpoint?: string;
  ingest_token_masked?: string;
  ingest_endpoint?: string;
  account_sid_masked?: string;
  from_number_masked?: string;
  public_backend_url?: string;
}

interface SettingsPayload {
  workspace: { id: number; name: string; timezone: string; settings: Record<string, unknown> };
  config_authority?: string;
  live_status: {
    hindsight: ProviderLiveStatus;
    groq: ProviderLiveStatus;
    sentry: ProviderLiveStatus;
    otel: ProviderLiveStatus;
    twilio?: ProviderLiveStatus;
  };
  integrations: Record<string, { provider: string; enabled: boolean; status: string; source?: string; last_error: string; config: Record<string, unknown> }>;
  severities: Array<{ id: number; code: string; label: string; description: string; color: string; ack_sla_minutes: number }>;
  audit_logs: Array<{ id: number; actor: string; action: string; resource_type: string; resource_id: string; detail: string; created_at: string }>;
}

export const SettingsPage: React.FC = () => {
  const { user, workspace, role, refreshMe } = useAuth();
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [profileName, setProfileName] = useState(user?.name || '');
  const [profileTz, setProfileTz] = useState(user?.timezone || 'UTC');
  const [profilePhone, setProfilePhone] = useState(user?.mobile_number || '');
  const [phoneConsent, setPhoneConsent] = useState(Boolean(user?.phone_consent));
  const [phoneEnabled, setPhoneEnabled] = useState(Boolean(user?.phone_notifications_enabled));
  const [availability, setAvailability] = useState(user?.availability_status || 'available');
  const [wsName, setWsName] = useState(workspace?.name || '');
  const [wsTz, setWsTz] = useState(workspace?.timezone || 'UTC');
  const [msg, setMsg] = useState<string | null>(null);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);

  const load = async () => {
    const res = await api.get<SettingsPayload>('/settings');
    setData(res);
    setWsName(res.workspace.name);
    setWsTz(res.workspace.timezone);
  };

  useEffect(() => {
    load().catch(() => {});
  }, [workspace?.id]);

  const testConnection = async (provider: string) => {
    setMsg(null);
    setTestingProvider(provider);
    try {
      const res = await api.post<ProviderLiveStatus>(`/settings/integrations/${provider}/test`, {});
      setMsg(
        `${provider}: ${res.status} (source: ${res.source})${res.error ? ` — ${res.error}` : ''}`
      );
      await load();
    } catch (err) {
      setMsg(`${provider}: test failed — ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setTestingProvider(null);
    }
  };

  const renderStatusBadge = (st?: ProviderLiveStatus) => {
    const connected = Boolean(st?.connected);
    const label = st?.status || 'not_connected';
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium ${
          connected ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
        }`}
      >
        {connected ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
        {label}
      </span>
    );
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1200px] mx-auto space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <SettingsIcon className="h-5 w-5 text-[#6d55bd]" /> Settings
        </h1>
        <p className="text-xs text-gray-500">
          Manage your profile, workspace, severities, integration secrets (masked on backend), and audit logs.
        </p>
      </div>

      {msg && (
        <div className="rounded-lg border border-[#d9cffa] bg-[#f7f5ff] px-4 py-2.5 text-xs text-[#4a3e8a] flex justify-between">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg(null)} className="underline">Dismiss</button>
        </div>
      )}

      {/* User Profile & Workspace */}
      <div className="grid gap-6 md:grid-cols-2">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setMsg(null);
            try {
              await api.put('/auth/profile', {
                name: profileName,
                timezone: profileTz,
                mobile_number: profilePhone,
                phone_consent: phoneConsent,
                phone_notifications_enabled: phoneEnabled,
                availability_status: availability,
              });
              await refreshMe();
              setMsg('Profile & responder phone preferences updated.');
            } catch (err) {
              setMsg(err instanceof Error ? err.message : 'Failed to update profile');
            }
          }}
          className="rounded-xl border border-gray-200 bg-white p-5 space-y-3 text-xs"
        >
          <h2 className="text-sm font-semibold text-gray-900">User Profile &amp; On-Call Phone</h2>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-gray-600 font-medium">Name</label>
              <input type="text" value={profileName} onChange={(e) => setProfileName(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-1.5" />
            </div>
            <div>
              <label className="text-gray-600 font-medium">Time Zone</label>
              <input type="text" value={profileTz} onChange={(e) => setProfileTz(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-1.5" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-gray-600 font-medium">Mobile (E.164)</label>
              <input type="tel" value={profilePhone} onChange={(e) => setProfilePhone(e.target.value)} placeholder="+14155551234" className="mt-1 w-full rounded-lg border px-3 py-1.5 font-mono" />
            </div>
            <div>
              <label className="text-gray-600 font-medium">Availability</label>
              <select value={availability} onChange={(e) => setAvailability(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-1.5 bg-white">
                <option value="available">Available</option>
                <option value="busy">Busy</option>
                <option value="offline">Offline</option>
              </select>
            </div>
          </div>
          <div className="flex flex-wrap gap-4 pt-1">
            <label className="inline-flex items-center gap-1.5 text-gray-700">
              <input type="checkbox" checked={phoneConsent} onChange={(e) => { setPhoneConsent(e.target.checked); if (!e.target.checked) setPhoneEnabled(false); }} />
              I consent to automated on-call voice calls
            </label>
            <label className="inline-flex items-center gap-1.5 text-gray-700">
              <input type="checkbox" checked={phoneEnabled} disabled={!phoneConsent} onChange={(e) => setPhoneEnabled(e.target.checked)} />
              Enable phone paging
            </label>
          </div>
          <button type="submit" className="rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">Save Profile</button>
        </form>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.put('/settings/workspace', { name: wsName, timezone: wsTz, settings: data?.workspace.settings || {} });
            await refreshMe();
            setMsg('Workspace updated.');
          }}
          className="rounded-xl border border-gray-200 bg-white p-5 space-y-3 text-xs"
        >
          <h2 className="text-sm font-semibold text-gray-900">Workspace Settings ({role})</h2>
          <div>
            <label className="text-gray-600 font-medium">Workspace Name</label>
            <input type="text" value={wsName} onChange={(e) => setWsName(e.target.value)} disabled={role !== 'admin'} className="mt-1 w-full rounded-lg border px-3 py-1.5 disabled:bg-gray-50" />
          </div>
          <div>
            <label className="text-gray-600 font-medium">Default Time Zone</label>
            <input type="text" value={wsTz} onChange={(e) => setWsTz(e.target.value)} disabled={role !== 'admin'} className="mt-1 w-full rounded-lg border px-3 py-1.5 disabled:bg-gray-50" />
          </div>
          {role === 'admin' && <button type="submit" className="rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">Save Workspace</button>}
        </form>
      </div>

      {/* Core Integrations Configuration (Read-Only Backend-Managed) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
              <Server className="h-4 w-4 text-[#6d55bd]" />
              Backend-Managed API Integrations
            </h2>
            <p className="text-xs text-gray-500">
              Authoritative configuration is loaded from backend environment variables / <code className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[11px]">backend/.env</code> on the server. Secrets never leave the backend.
            </p>
          </div>
          <button
            type="button"
            onClick={() => load().catch(() => {})}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Status
          </button>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          {/* Vectorize Hindsight */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 flex flex-col justify-between gap-4 text-xs">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-gray-900">Vectorize Hindsight</h3>
                {renderStatusBadge(data?.live_status.hindsight)}
              </div>
              <div className="space-y-1.5 rounded-lg border border-gray-100 bg-gray-50 p-3 text-gray-700">
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Config Source</span>
                  <span className="font-mono font-medium">{data?.live_status.hindsight.source || 'not_configured'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Endpoint</span>
                  <span className="font-mono truncate">{data?.live_status.hindsight.endpoint || 'Not set'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">API Key</span>
                  <span className="font-mono">{data?.live_status.hindsight.api_key_masked || 'Not set'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Memory Bank Scope</span>
                  <span className="font-mono">ws-{workspace?.id}-app-&lt;slug&gt;</span>
                </div>
              </div>
              {data?.live_status.hindsight.error && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
                  {data.live_status.hindsight.error}
                </p>
              )}
            </div>
            <div>
              <button
                type="button"
                disabled={testingProvider === 'hindsight'}
                onClick={() => testConnection('hindsight')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white hover:bg-[#5c45ad] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testingProvider === 'hindsight' ? 'animate-spin' : ''}`} />
                {testingProvider === 'hindsight' ? 'Testing...' : 'Test Connection'}
              </button>
            </div>
          </div>

          {/* Groq LLM */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 flex flex-col justify-between gap-4 text-xs">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-gray-900">Groq LLM</h3>
                {renderStatusBadge(data?.live_status.groq)}
              </div>
              <div className="space-y-1.5 rounded-lg border border-gray-100 bg-gray-50 p-3 text-gray-700">
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Config Source</span>
                  <span className="font-mono font-medium">{data?.live_status.groq.source || 'not_configured'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Effective Model</span>
                  <span className="font-mono font-semibold text-[#6d55bd]">{data?.live_status.groq.model || 'Not set'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">API Key</span>
                  <span className="font-mono">{data?.live_status.groq.api_key_masked || 'Not set'}</span>
                </div>
              </div>
              {data?.live_status.groq.error && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
                  {data.live_status.groq.error}
                </p>
              )}
            </div>
            <div>
              <button
                type="button"
                disabled={testingProvider === 'groq'}
                onClick={() => testConnection('groq')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white hover:bg-[#5c45ad] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testingProvider === 'groq' ? 'animate-spin' : ''}`} />
                {testingProvider === 'groq' ? 'Testing...' : 'Test Connection'}
              </button>
            </div>
          </div>

          {/* Sentry */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 flex flex-col justify-between gap-4 text-xs">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-gray-900">Sentry Error Monitoring</h3>
                {renderStatusBadge(data?.live_status.sentry)}
              </div>
              <div className="space-y-1.5 rounded-lg border border-gray-100 bg-gray-50 p-3 text-gray-700">
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Config Source</span>
                  <span className="font-mono font-medium">{data?.live_status.sentry.source || 'not_configured'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Organization / Project</span>
                  <span className="font-mono">
                    {data?.live_status.sentry.org_slug || '—'} / {data?.live_status.sentry.project_slug || '—'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Auth Token</span>
                  <span className="font-mono">{data?.live_status.sentry.auth_token_masked || 'Not set'}</span>
                </div>
              </div>
              <div className="rounded-lg border bg-gray-50 px-3 py-2 font-mono text-[11px] text-gray-700 break-all">
                Webhook: POST {apiUrl(`/integrations/sentry/webhook/${workspace?.id}`)}
              </div>
              {data?.live_status.sentry.error && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  {data.live_status.sentry.error}
                </p>
              )}
            </div>
            <div>
              <button
                type="button"
                disabled={testingProvider === 'sentry'}
                onClick={() => testConnection('sentry')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-4 py-1.5 font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testingProvider === 'sentry' ? 'animate-spin' : ''}`} />
                {testingProvider === 'sentry' ? 'Testing...' : 'Test Connection'}
              </button>
            </div>
          </div>

          {/* OpenTelemetry */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 flex flex-col justify-between gap-4 text-xs">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-gray-900">OpenTelemetry (OTLP/JSON)</h3>
                {renderStatusBadge(data?.live_status.otel)}
              </div>
              <div className="space-y-1.5 rounded-lg border border-gray-100 bg-gray-50 p-3 text-gray-700">
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Config Source</span>
                  <span className="font-mono font-medium">{data?.live_status.otel.source || 'not_configured'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Ingest Token</span>
                  <span className="font-mono">{data?.live_status.otel.ingest_token_masked || 'Not set'}</span>
                </div>
              </div>
              <div className="rounded-lg border bg-gray-50 px-3 py-2 font-mono text-[11px] text-gray-700 break-all">
                OTel Ingest URL: POST {apiUrl(`/integrations/otel/ingest/${workspace?.id}`)}
              </div>
              {data?.live_status.otel.error && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  {data.live_status.otel.error}
                </p>
              )}
            </div>
            <div>
              <button
                type="button"
                disabled={testingProvider === 'otel'}
                onClick={() => testConnection('otel')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-4 py-1.5 font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testingProvider === 'otel' ? 'animate-spin' : ''}`} />
                {testingProvider === 'otel' ? 'Testing...' : 'Test Connection'}
              </button>
            </div>
          </div>
          {/* Twilio Voice */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 flex flex-col justify-between gap-4 text-xs md:col-span-2">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-gray-900">Twilio Voice (On-Call Phone Calling)</h3>
                {renderStatusBadge(data?.live_status.twilio)}
              </div>
              <div className="grid gap-3 sm:grid-cols-2 rounded-lg border border-gray-100 bg-gray-50 p-3 text-gray-700">
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Config Source</span>
                  <span className="font-mono font-medium">{data?.live_status.twilio?.source || 'not_configured'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Account SID</span>
                  <span className="font-mono">{data?.live_status.twilio?.account_sid_masked || 'Not set'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">From Number</span>
                  <span className="font-mono">{data?.live_status.twilio?.from_number_masked || 'Not set'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">Public Callback URL</span>
                  <span className="font-mono truncate">{data?.live_status.twilio?.public_backend_url || 'Not set'}</span>
                </div>
              </div>
              {data?.live_status.twilio?.error && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  {data.live_status.twilio.error}
                </p>
              )}
            </div>
            <div>
              <button
                type="button"
                disabled={testingProvider === 'twilio'}
                onClick={() => testConnection('twilio')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-4 py-1.5 font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testingProvider === 'twilio' ? 'animate-spin' : ''}`} />
                {testingProvider === 'twilio' ? 'Testing...' : 'Test Connection'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Audit Logs */}
      <section className="rounded-xl border border-gray-200 bg-white p-5 space-y-3">
        <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
          <Shield className="h-4 w-4 text-[#6d55bd]" /> Security Audit Log
        </h2>
        <div className="max-h-60 overflow-y-auto divide-y divide-gray-100 text-xs">
          {(data?.audit_logs || []).map((a) => (
            <div key={a.id} className="py-2 flex justify-between gap-4">
              <span><strong className="text-gray-900">{a.actor}</strong> · <span className="font-mono text-[#6d55bd]">{a.action}</span> {a.detail && `— ${a.detail}`}</span>
              <span className="font-mono text-gray-400 shrink-0">{new Date(a.created_at).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
