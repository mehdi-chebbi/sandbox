import { Monitor } from 'lucide-react';

export default function Footer() {
  return (
    <footer className="mt-auto border-t border-gray-200 bg-white px-4 py-4">
      <div className="mx-auto flex max-w-7xl items-center justify-between text-xs text-gray-400">
        <div className="flex items-center gap-1.5">
          <Monitor className="h-3.5 w-3.5" />
          <span>OSS Sandbox</span>
        </div>
        <span>Launch Linux desktops in your browser</span>
      </div>
    </footer>
  );
}
