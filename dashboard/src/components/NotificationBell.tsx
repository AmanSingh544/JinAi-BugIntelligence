import { useEffect, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, CheckCheck, X } from 'lucide-react';
import { api } from '../api';
import type { UserNotification } from '../api';
import { useEventSource } from '../hooks/useEventSource';
import { cn, formatRelativeTime } from '../lib/utils';
import { JinniLoader } from './JinniLoader';

const SEVERITY_COLORS: Record<string, string> = {
  critical: 'bg-red-400',
  high: 'bg-orange-400',
  medium: 'bg-amber-400',
  low: 'bg-green-400',
};

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const fetchNotifications = async () => {
    setLoading(true);
    try {
      const res = await api.notifications.list({ limit: 20 });
      setNotifications(res.items);
      setUnreadCount(res.unreadCount);
    } catch { /* silent */ }
    finally { setLoading(false); }
  };

  const fetchUnreadCount = async () => {
    try {
      const res = await api.notifications.unreadCount();
      setUnreadCount(res.unreadCount);
    } catch { /* silent */ }
  };

  const handleSse = useCallback((msg: { event: string }) => {
    if (msg.event === 'notification:new') void fetchUnreadCount();
  }, []);
  useEventSource(handleSse);

  useEffect(() => {
    void fetchUnreadCount();
    const interval = setInterval(() => void fetchUnreadCount(), 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (open) void fetchNotifications();
  }, [open]);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const markAsRead = async (id: string) => {
    await api.notifications.markAsRead(id);
    setNotifications((prev) => prev.map((n) => n.id === id ? { ...n, read_at: new Date().toISOString() } : n));
    setUnreadCount((c) => Math.max(0, c - 1));
  };

  const markAllAsRead = async () => {
    await api.notifications.markAllAsRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, read_at: new Date().toISOString() })));
    setUnreadCount(0);
  };

  return (
    <div ref={panelRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'relative w-10 h-10 sm:w-6 sm:h-6 flex items-center justify-center rounded-md transition-colors duration-150',
          open ? 'bg-th-surface-2 text-th-2' : 'text-th-3 hover:text-th-2 hover:bg-th-surface-2'
        )}
        title="Notifications"
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-expanded={open}
      >
        <motion.span
          key={unreadCount}
          initial={false}
          animate={unreadCount > 0 ? { rotate: [0, -14, 12, -8, 5, 0] } : { rotate: 0 }}
          transition={{ duration: 0.6, ease: 'easeOut' }}
          className="flex origin-top"
        >
          <Bell size={13} className="w-[18px] h-[18px] sm:w-[13px] sm:h-[13px]" />
        </motion.span>
        <AnimatePresence>
          {unreadCount > 0 && (
            <motion.span
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0 }}
              className="absolute top-1 right-1 sm:-top-1 sm:-right-1 w-3.5 h-3.5 bg-red-500 text-white text-[8px] font-bold rounded-full flex items-center justify-center leading-none"
            >
              {unreadCount > 9 ? '9+' : unreadCount}
            </motion.span>
          )}
        </AnimatePresence>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -4 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            style={{ transformOrigin: 'top right' }}
            className="fixed left-2 right-2 top-[60px] sm:absolute sm:left-auto sm:top-10 sm:right-0 sm:w-80 bg-th-surface border border-th rounded-xl shadow-2xl z-50 overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-th">
              <span className="text-xs font-semibold text-th-2">Notifications</span>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    onClick={() => void markAllAsRead()}
                    className="flex items-center gap-1 text-[11px] text-th-accent-3 hover:text-th transition-colors duration-150"
                  >
                    <CheckCheck size={11} /> All read
                  </button>
                )}
                <button onClick={() => setOpen(false)} aria-label="Close notifications" className="text-th-3 hover:text-th-2 transition-colors duration-150">
                  <X size={13} />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="max-h-[min(70dvh,28rem)] sm:max-h-72 overflow-y-auto">
              {loading ? (
                <div className="px-4 py-6 flex justify-center"><JinniLoader variant="ring" size={40} label="Loading notifications" /></div>
              ) : notifications.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <Bell size={16} className="text-th-3 mx-auto mb-2" />
                  <p className="text-xs text-th-3">No notifications</p>
                </div>
              ) : (
                notifications.map((n, i) => (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: n.read_at ? 0.5 : 1, y: 0 }}
                    transition={{ delay: Math.min(i, 8) * 0.03, duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                    key={n.id}
                    onClick={() => !n.read_at && void markAsRead(n.id)}
                    className={cn(
                      'px-4 py-3 border-b border-th-sub last:border-0 transition-colors duration-150',
                      !n.read_at && 'bg-th-surface-2/30 cursor-pointer hover:bg-th-surface-2/50',
                    )}
                  >
                    <div className="flex items-start gap-2">
                      {n.severity && (
                        <div className={cn('w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0', SEVERITY_COLORS[n.severity] ?? 'bg-th-3')} />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-th truncate">{n.title}</span>
                          <span className="text-[10px] text-th-3 whitespace-nowrap flex-shrink-0">
                            {formatRelativeTime(n.created_at)}
                          </span>
                        </div>
                        {n.body && <p className="text-[11px] text-th-3 mt-0.5 line-clamp-2">{n.body}</p>}
                        <p className="text-[10px] text-th-3 mt-0.5">
                          {n.project?.name}
                          {n.bug?.summary ? ` · ${n.bug.summary.slice(0, 40)}` : ''}
                        </p>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
