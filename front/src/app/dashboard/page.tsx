'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Monitor,
  Play,
  Trash2,
  Globe,
  Cpu,
  Loader2,
  AlertCircle,
  Download,
  Package,
  Rocket,
  Maximize,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import { getMe, getMyInstance, createInstance, destroyInstance, subscribePullProgress } from '@/lib/api';
import { clearToken } from '@/lib/auth';
import type { User, Instance, PullStatus } from '@/lib/api';

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [instance, setInstance] = useState<Instance | null>(null);
  const [loading, setLoading] = useState(true);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState('');
  const [showDestroyConfirm, setShowDestroyConfirm] = useState(false);
  const [destroying, setDestroying] = useState(false);
  const [pullStatus, setPullStatus] = useState<PullStatus | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sseCleanupRef = useRef<(() => void) | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const handleFullscreen = () => {
    if (!iframeRef.current) return;
    if (iframeRef.current.requestFullscreen) {
      iframeRef.current.requestFullscreen();
    }
  };

  const fetchInstance = useCallback(async () => {
    try {
      const data = await getMyInstance();
      setInstance(data);
    } catch {
      setInstance(null);
    }
  }, []);

  const fetchAll = useCallback(async () => {
    try {
      const [me, inst] = await Promise.all([getMe(), getMyInstance().catch(() => null)]);
      setUser(me);
      setInstance(inst);
    } catch {
      clearToken();
      router.replace('/login');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  // Poll when instance is running
  useEffect(() => {
    if (instance?.status === 'running') {
      pollRef.current = setInterval(fetchInstance, 10000);
    }
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [instance?.status, fetchInstance]);

  // Cleanup SSE on unmount
  useEffect(() => {
    return () => {
      if (sseCleanupRef.current) sseCleanupRef.current();
    };
  }, []);

  const handleLaunch = async () => {
    setLaunching(true);
    setError('');
    setPullStatus(null);

    // Connect to SSE for pull progress
    const cleanup = subscribePullProgress((status) => {
      setPullStatus(status);
    });
    sseCleanupRef.current = cleanup;

    try {
      const data = await createInstance();
      setInstance(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create instance');
    } finally {
      cleanup();
      sseCleanupRef.current = null;
      setLaunching(false);
      setPullStatus(null);
    }
  };

  const handleDestroy = async () => {
    if (!instance) return;
    setDestroying(true);
    setError('');
    try {
      await destroyInstance(instance.id);
      setInstance(null);
      setShowDestroyConfirm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to destroy instance');
    } finally {
      setDestroying(false);
    }
  };

  // ── Loading state ────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex min-h-screen flex-col">
        <Navbar user={null} />
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  const vncUrl = instance
    ? `https://localhost:${instance.port}/`
    : '';

  // Determine the launch phase for the UI
  const pullState = pullStatus?.state;
  const pullPct = pullStatus?.percentage ?? 0;
  const pullMsg = pullStatus?.message ?? '';
  const showProgressBar = launching && pullState && pullState !== 'idle' && pullState !== 'done';

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar user={user ? { email: user.email, role: user.role } : null} />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        {/* Error banner */}
        {error && (
          <div className="mb-6 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
            <button onClick={() => setError('')} className="ml-auto text-red-400 hover:text-red-600">
              &times;
            </button>
          </div>
        )}

        {/* ── No instance: hero / launch section ─────────────────────────── */}
        {!instance && !launching && (
          <div className="flex flex-col items-center py-16 text-center">
            <h1 className="mb-4 text-4xl font-bold text-[#1a1a2e] sm:text-5xl">
              Launch Your Linux Desktop
            </h1>
            <p className="mb-12 max-w-xl text-lg text-[#4a4a68]">
              Get a full XFCE desktop environment with 2 CPUs and 2GB RAM
            </p>

            <div className="mb-12 grid w-full max-w-3xl grid-cols-1 gap-6 sm:grid-cols-3">
              <FeatureCard
                icon={<Monitor className="h-6 w-6" />}
                title="Ubuntu XFCE"
                description="Modern desktop environment"
                color="text-primary"
                bg="bg-primary/10"
              />
              <FeatureCard
                icon={<Cpu className="h-6 w-6" />}
                title="2 CPUs / 2GB RAM"
                description="Enough for browsing, coding, and more"
                color="text-primary"
                bg="bg-primary/10"
              />
              <FeatureCard
                icon={<Globe className="h-6 w-6" />}
                title="Browser Access"
                description="Full desktop accessible right in your browser"
                color="text-primary"
                bg="bg-primary/10"
              />
            </div>

            <button
              onClick={handleLaunch}
              className="inline-flex items-center gap-2 rounded-xl bg-secondary px-8 py-4 text-lg font-semibold text-gray-900 transition-all duration-200 hover:bg-secondary-dark hover:shadow-lg"
            >
              <Play className="h-5 w-5" />
              Launch Instance
            </button>
            <p className="mt-4 text-sm text-[#4a4a68]">
              You can only have one instance at a time
            </p>
          </div>
        )}

        {/* ── Launching state WITH progress bar ──────────────────────────── */}
        {launching && showProgressBar && (
          <div className="mx-auto flex max-w-lg flex-col items-center justify-center py-24">
            <div className="mb-8 w-full rounded-2xl border border-[#e2e8f0] bg-white p-8 shadow-sm">
              {/* Icon + title */}
              <div className="mb-6 flex flex-col items-center text-center">
                {pullState === 'pulling' && (
                  <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10">
                    <Download className="h-8 w-8 animate-pulse text-primary" />
                  </div>
                )}
                {pullState === 'checking' && (
                  <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-secondary/10">
                    <Package className="h-8 w-8 animate-pulse text-secondary-dark" />
                  </div>
                )}
                {pullState === 'creating' && (
                  <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-green-50">
                    <Rocket className="h-8 w-8 animate-pulse text-green-600" />
                  </div>
                )}
                {pullState === 'error' && (
                  <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50">
                    <AlertCircle className="h-8 w-8 text-red-500" />
                  </div>
                )}

                <h2 className="mb-1 text-xl font-semibold text-[#1a1a2e]">
                  {pullState === 'pulling' && 'Downloading Linux Desktop...'}
                  {pullState === 'checking' && 'Checking for cached image...'}
                  {pullState === 'creating' && 'Starting your desktop...'}
                  {pullState === 'error' && 'Something went wrong'}
                </h2>
                <p className="text-sm text-[#4a4a68]">
                  {pullMsg || 'Please wait...'}
                </p>
              </div>

              {/* Progress bar */}
              {(pullState === 'pulling' || pullState === 'creating') && (
                <div className="mb-4">
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <span className="text-[#4a4a68]">
                      {pullState === 'pulling' ? 'Downloading' : 'Launching'}
                    </span>
                    <span className="font-mono font-medium text-primary">
                      {pullPct}%
                    </span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full bg-gray-100">
                    <div
                      className="h-full rounded-full transition-all duration-500 ease-out"
                      style={{
                        width: `${Math.max(pullPct, 2)}%`,
                        backgroundColor:
                          pullState === 'creating'
                            ? '#22c55e'
                            : pullPct > 80
                              ? '#22c55e'
                              : '#3183d4',
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Layer info */}
              {pullState === 'pulling' && pullStatus && pullStatus.layers.length > 0 && (
                <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg bg-gray-50 px-3 py-2">
                  {pullStatus.layers
                    .filter((l) => l.status === 'Downloading' || l.status === 'Pulling fs layer')
                    .slice(-4)
                    .map((layer) => (
                      <div key={layer.id} className="flex items-center gap-2 text-xs text-[#4a4a68]">
                        {layer.status === 'Downloading' ? (
                          <Loader2 className="h-3 w-3 animate-spin text-primary" />
                        ) : (
                          <div className="h-3 w-3 rounded-full border-2 border-gray-300" />
                        )}
                        <span className="truncate font-mono">{layer.id}</span>
                        {layer.progress && (
                          <span className="ml-auto shrink-0">{layer.progress}</span>
                        )}
                      </div>
                    ))}
                </div>
              )}
            </div>

            {/* First launch note */}
            {pullState === 'pulling' && pullPct < 10 && (
              <p className="text-xs text-[#4a4a68]">
                First-time download — the desktop image is ~1.5 GB
              </p>
            )}
          </div>
        )}

        {/* ── Launching state WITHOUT progress (fallback spinner) ─────────── */}
        {launching && !showProgressBar && (
          <div className="flex flex-col items-center justify-center py-32">
            <Loader2 className="mb-4 h-12 w-12 animate-spin text-primary" />
            <h2 className="mb-2 text-xl font-semibold text-[#1a1a2e]">Launching your instance...</h2>
            <p className="text-[#4a4a68]">This may take a moment. Your desktop will appear shortly.</p>
          </div>
        )}

        {/* ── Instance running ──────────────────────────────────────────── */}
        {instance && instance.status === 'running' && (
          <div className="flex flex-col gap-4">
            {/* Status bar */}
            <div className="flex flex-wrap items-center gap-4 rounded-lg border border-[#e2e8f0] bg-gray-50 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-green-500" />
                <span className="text-sm font-medium text-green-700">Instance Running</span>
              </div>

              <div className="hidden text-sm text-[#4a4a68] sm:block">
                Container: <span className="font-mono text-xs">{instance.containerId}</span>
              </div>
              <div className="hidden text-sm text-[#4a4a68] sm:block">
                Port: <span className="font-mono">{instance.port}</span>
              </div>

              <button
                onClick={() => setShowDestroyConfirm(true)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-red-500 px-3 py-1.5 text-sm font-medium text-white transition-all duration-200 hover:bg-red-600"
              >
                <Trash2 className="h-4 w-4" />
                Destroy Instance
              </button>
            </div>

            {/* VNC viewer */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-[#1a1a2e]">Desktop Environment</h2>
                <button
                  onClick={handleFullscreen}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 py-1.5 text-sm font-medium text-[#4a4a68] transition-all duration-200 hover:bg-gray-50 hover:text-[#1a1a2e]"
                >
                  <Maximize className="h-4 w-4" />
                  Fullscreen
                </button>
              </div>
              <iframe
                ref={iframeRef}
                src={vncUrl}
                className="w-full rounded-lg border border-[#e2e8f0]"
                style={{ height: 'calc(100vh - 260px)' }}
                allowFullScreen
              />
              <p className="mt-2 text-xs text-[#4a4a68]">
                VNC Password: <span className="font-mono font-medium">sandbox</span>
              </p>
            </div>
          </div>
        )}

        {/* ── Instance destroyed ────────────────────────────────────────── */}
        {instance && instance.status === 'destroyed' && (
          <div className="flex flex-col items-center py-16 text-center">
            <h2 className="mb-2 text-2xl font-bold text-[#1a1a2e]">Instance Destroyed</h2>
            <p className="mb-8 text-[#4a4a68]">Your instance has been terminated. You can launch a new one.</p>
            <button
              onClick={handleLaunch}
              className="inline-flex items-center gap-2 rounded-xl bg-secondary px-8 py-4 text-lg font-semibold text-gray-900 transition-all duration-200 hover:bg-secondary-dark hover:shadow-lg"
            >
              <Play className="h-5 w-5" />
              Launch New Instance
            </button>
          </div>
        )}

        {/* ── Destroy confirmation modal ────────────────────────────────── */}
        {showDestroyConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
            <div className="mx-4 w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
              <h3 className="mb-2 text-lg font-semibold text-[#1a1a2e]">
                Destroy Instance?
              </h3>
              <p className="mb-6 text-sm text-[#4a4a68]">
                Are you sure? This will permanently delete your instance and all data.
              </p>
              <div className="flex justify-end gap-3">
                <button
                  onClick={() => setShowDestroyConfirm(false)}
                  className="rounded-lg border border-[#e2e8f0] px-4 py-2 text-sm font-medium text-[#4a4a68] transition-all duration-200 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDestroy}
                  disabled={destroying}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-500 px-4 py-2 text-sm font-medium text-white transition-all duration-200 hover:bg-red-600 disabled:opacity-60"
                >
                  {destroying ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  {destroying ? 'Destroying...' : 'Destroy'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

// ── Feature card sub-component ──────────────────────────────────────────────

function FeatureCard({
  icon,
  title,
  description,
  color,
  bg,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  color: string;
  bg: string;
}) {
  return (
    <div className="rounded-xl border border-[#e2e8f0] bg-white p-6 shadow-sm transition-all duration-200 hover:shadow-md">
      <div className={`mb-4 inline-flex h-12 w-12 items-center justify-center rounded-xl ${bg} ${color}`}>
        {icon}
      </div>
      <h3 className="mb-1 font-semibold text-[#1a1a2e]">{title}</h3>
      <p className="text-sm text-[#4a4a68]">{description}</p>
    </div>
  );
}
