'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Users,
  Server,
  Layers,
  Activity,
  Loader2,
  ShieldX,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { getMe, getAdminUsers, getAdminInstances, getAdminStats } from '@/lib/api';
import { clearToken } from '@/lib/auth';
import type { User, AdminUser, AdminInstance, AdminStats } from '@/lib/api';

export default function AdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [instances, setInstances] = useState<AdminInstance[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);

  const fetchAll = useCallback(async () => {
    try {
      const [me, s, u, i] = await Promise.all([
        getMe(),
        getAdminStats(),
        getAdminUsers(),
        getAdminInstances(),
      ]);
      if (me.role !== 'admin') {
        setAccessDenied(true);
        setLoading(false);
        return;
      }
      setUser(me);
      setStats(s);
      setUsers(u);
      setInstances(i);
    } catch (err) {
      // If 403, it's not admin
      if (err instanceof Error && err.message === 'Forbidden') {
        setAccessDenied(true);
      } else {
        clearToken();
        router.replace('/login');
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  // Poll stats every 15 seconds
  useEffect(() => {
    if (accessDenied || !user) return;
    const interval = setInterval(async () => {
      try {
        const [s, u, i] = await Promise.all([
          getAdminStats(),
          getAdminUsers(),
          getAdminInstances(),
        ]);
        setStats(s);
        setUsers(u);
        setInstances(i);
      } catch {
        // silent
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [accessDenied, user]);

  // ── Loading ──────────────────────────────────────────────────────────────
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

  // ── Access Denied ────────────────────────────────────────────────────────
  if (accessDenied) {
    return (
      <div className="flex min-h-screen flex-col">
        <Navbar
          user={user ? { email: user.email, role: user.role } : null}
        />
        <div className="flex flex-1 flex-col items-center justify-center gap-4 py-20">
          <ShieldX className="h-16 w-16 text-red-400" />
          <h1 className="text-2xl font-bold text-gray-900">Access Denied</h1>
          <p className="text-gray-500">You do not have admin privileges.</p>
        </div>
      </div>
    );
  }

  const fmtMemory = (bytes: number) => {
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(1)} MB`;
  };

  const fmtDate = (d: string) => {
    try {
      return new Date(d).toLocaleString();
    } catch {
      return d;
    }
  };

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar
        user={user ? { email: user.email, role: user.role } : null}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">
        <h1 className="mb-8 text-3xl font-bold text-gray-900">Admin Dashboard</h1>

        {/* ── Stats Cards ─────────────────────────────────────────────────── */}
        {stats && (
          <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              icon={<Users className="h-6 w-6" />}
              label="Total Users"
              value={stats.totalUsers}
              color="text-primary"
              bg="bg-primary/10"
            />
            <StatCard
              icon={<Server className="h-6 w-6" />}
              label="Active Instances"
              value={stats.activeInstances}
              color="text-green-600"
              bg="bg-green-50"
            />
            <StatCard
              icon={<Layers className="h-6 w-6" />}
              label="Total Instances"
              value={stats.totalInstancesCreated}
              color="text-secondary-dark"
              bg="bg-secondary/10"
            />
            <StatCard
              icon={<Activity className="h-6 w-6" />}
              label="System Resources"
              value={`${stats.totalCpuPercent.toFixed(1)}% CPU`}
              subtitle={`Memory: ${fmtMemory(stats.totalMemoryUsage)}`}
              color="text-purple-600"
              bg="bg-purple-50"
              isText
            />
          </div>
        )}

        {/* ── Users Table ─────────────────────────────────────────────────── */}
        <section className="mb-8">
          <h2 className="mb-4 text-xl font-semibold text-gray-900">Users</h2>
          <div className="overflow-x-auto overflow-y-auto max-h-96 rounded-lg border border-gray-200">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="px-4 py-3 text-left font-medium text-gray-500">ID</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Email</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Role</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Active Instance</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Created At</th>
                </tr>
              </thead>
              <tbody>
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                      No users found
                    </td>
                  </tr>
                ) : (
                  users.map((u, idx) => (
                    <tr
                      key={u.id}
                      className={`border-b border-gray-200 transition-colors hover:bg-gray-50 ${
                        idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'
                      }`}
                    >
                      <td className="px-4 py-3 font-mono text-xs">{u.id}</td>
                      <td className="px-4 py-3">{u.email}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            u.role === 'admin'
                              ? 'bg-primary/10 text-primary'
                              : 'bg-gray-100 text-gray-600'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className={`inline-block h-2 w-2 rounded-full ${
                              u.hasActiveInstance ? 'bg-green-500' : 'bg-gray-300'
                            }`}
                          />
                          {u.hasActiveInstance ? 'Yes' : 'No'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-500">{fmtDate(u.createdAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* ── Instances Table ─────────────────────────────────────────────── */}
        <section>
          <h2 className="mb-4 text-xl font-semibold text-gray-900">Instances</h2>
          <div className="overflow-x-auto overflow-y-auto max-h-96 rounded-lg border border-gray-200">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="px-4 py-3 text-left font-medium text-gray-500">ID</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">User</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Container</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Host</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Port</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Status</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">CPU %</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Memory</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Created</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500">Destroyed</th>
                </tr>
              </thead>
              <tbody>
                {instances.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-8 text-center text-gray-500">
                      No instances found
                    </td>
                  </tr>
                ) : (
                  instances.map((inst, idx) => (
                    <tr
                      key={inst.id}
                      className={`border-b border-gray-200 transition-colors hover:bg-gray-50 ${
                        idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'
                      }`}
                    >
                      <td className="px-4 py-3 font-mono text-xs">{inst.id}</td>
                      <td className="px-4 py-3">{inst.userEmail}</td>
                      <td className="px-4 py-3 font-mono text-xs">
                        {inst.containerId.length > 12
                          ? inst.containerId.slice(0, 12) + '...'
                          : inst.containerId}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">
                        {inst.host || '—'}
                      </td>
                      <td className="px-4 py-3 font-mono">{inst.port}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            inst.status === 'running'
                              ? 'bg-green-50 text-green-700'
                              : 'bg-red-50 text-red-600'
                          }`}
                        >
                          {inst.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">{inst.cpuPercent.toFixed(1)}%</td>
                      <td className="px-4 py-3">{fmtMemory(inst.memoryUsage)}</td>
                      <td className="px-4 py-3 text-xs text-gray-500">{fmtDate(inst.createdAt)}</td>
                      <td className="px-4 py-3 text-xs text-gray-500">
                        {inst.destroyedAt ? fmtDate(inst.destroyedAt) : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

// ── Stat card sub-component ─────────────────────────────────────────────────

function StatCard({
  icon,
  label,
  value,
  color,
  bg,
  subtitle,
  isText = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | string;
  color: string;
  bg: string;
  subtitle?: string;
  isText?: boolean;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-sm font-medium text-gray-500">{label}</span>
        <div className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${bg} ${color}`}>
          {icon}
        </div>
      </div>
      {isText ? (
        <p className="text-2xl font-bold text-gray-900">{value}</p>
      ) : (
        <p className="text-2xl font-bold text-gray-900">{value as number}</p>
      )}
      {subtitle && <p className="mt-1 text-xs text-gray-500">{subtitle}</p>}
    </div>
  );
}
