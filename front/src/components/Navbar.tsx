'use client';

import Link from 'next/link';
import { Monitor, LogOut, Shield } from 'lucide-react';
import { clearToken } from '@/lib/auth';

interface NavbarUser {
  email: string;
  role: string;
}

interface NavbarProps {
  user: NavbarUser | null;
}

export default function Navbar({ user }: NavbarProps) {
  const handleLogout = () => {
    clearToken();
    window.location.href = '/login';
  };

  return (
    <header className="sticky top-0 z-50 h-16 border-b border-[#e2e8f0] bg-white shadow-sm">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between px-4">
        {/* Brand */}
        <Link href="/dashboard" className="flex items-center gap-2 transition-opacity hover:opacity-80">
          <Monitor className="h-6 w-6 text-primary" />
          <span className="text-lg font-bold text-primary">OSS Sandbox</span>
        </Link>

        {/* Right side */}
        <div className="flex items-center gap-4">
          {user ? (
            <>
              <span className="hidden text-sm text-[#4a4a68] sm:inline">
                {user.email}
              </span>
              {user.role === 'admin' && (
                <Link
                  href="/admin"
                  className="flex items-center gap-1 rounded-lg border border-primary/20 px-3 py-1.5 text-sm font-medium text-primary transition-all duration-200 hover:bg-primary/5"
                >
                  <Shield className="h-4 w-4" />
                  <span className="hidden sm:inline">Admin</span>
                </Link>
              )}
              <button
                onClick={handleLogout}
                className="flex items-center gap-1.5 rounded-lg border border-[#e2e8f0] px-3 py-1.5 text-sm font-medium text-[#4a4a68] transition-all duration-200 hover:border-red-300 hover:text-red-500"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-[#4a4a68] transition-all duration-200 hover:text-primary"
              >
                Login
              </Link>
              <Link
                href="/signup"
                className="rounded-lg bg-primary px-4 py-1.5 text-sm font-medium text-white transition-all duration-200 hover:bg-primary-dark"
              >
                Sign Up
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
