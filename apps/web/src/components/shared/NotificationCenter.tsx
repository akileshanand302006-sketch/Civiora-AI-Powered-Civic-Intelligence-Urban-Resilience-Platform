import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from '../../services/api';
import { getSocket } from '../../services/socketService';
import { SOCKET_EVENTS } from '@civicpulse/shared';
import { GlassSurface, GlassButton } from '../../design-system/components';

interface NotificationItem {
  id?: string;
  _id?: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export const NotificationCenter: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/notifications');
      const data = res.data?.data;
      if (data) {
        setItems(data.notifications || []);
        setUnreadCount(Number(data.unreadCount || 0));
      }
    } catch {
      // Silently ignore if notifications unavailable
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
    const s = getSocket();
    const handler = () => {
      void loadNotifications();
    };
    s.on(SOCKET_EVENTS.NOTIFICATION_NEW, handler);
    return () => {
      s.off(SOCKET_EVENTS.NOTIFICATION_NEW, handler);
    };
  }, [loadNotifications]);

  const markRead = async (id: string) => {
    try {
      await api.patch(`/notifications/${id}/read`);
      if (id === 'all') {
        setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
        setUnreadCount(0);
      } else {
        setItems((prev) =>
          prev.map((n) => ((n.id || n._id) === id ? { ...n, isRead: true } : n)),
        );
        setUnreadCount((c) => Math.max(0, c - 1));
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="position-relative">
      <GlassButton
        type="button"
        variant="secondary"
        size="sm"
        aria-label="Notification Center"
        className="position-relative text-light"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void loadNotifications();
        }}
      >
        <i className="bi bi-bell-fill" />
        {unreadCount > 0 && (
          <span
            className="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-danger"
            style={{ fontSize: '0.65rem' }}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </GlassButton>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="position-absolute end-0 mt-2 shadow-lg"
            style={{ width: 'min(360px, 90vw)', zIndex: 1090 }}
          >
            <GlassSurface
              tier="ultra"
              depth="3d"
              glow
              className="p-3"
              style={{ borderRadius: '20px', maxHeight: 440, overflowY: 'auto' }}
            >
              <div className="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom border-secondary border-opacity-25">
                <span className="fw-semibold small">
                  <i className="bi bi-bell me-2 text-info" />
                  Notifications ({unreadCount} unread)
                </span>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-link btn-sm text-info p-0 text-decoration-none"
                    onClick={() => void markRead('all')}
                  >
                    Mark all read
                  </button>
                )}
              </div>

              {loading ? (
                <div className="text-center py-4 small text-secondary">Loading notifications...</div>
              ) : items.length === 0 ? (
                <div className="text-center py-4 small text-secondary">
                  No notifications in your inbox yet.
                </div>
              ) : (
                <div className="d-flex flex-column gap-2">
                  {items.map((n) => {
                    const nid = n.id || n._id || '';
                    return (
                      <div
                        key={nid}
                        className="glass-soft p-2"
                        style={{
                          opacity: n.isRead ? 0.68 : 1,
                          borderColor: n.isRead ? undefined : 'rgba(125, 178, 255, 0.55)',
                        }}
                      >
                        <div className="d-flex justify-content-between align-items-start gap-2">
                          <strong className="small">{n.title}</strong>
                          {!n.isRead && (
                            <button
                              type="button"
                              className="btn btn-link btn-sm text-info p-0"
                              style={{ fontSize: '0.72rem' }}
                              onClick={() => void markRead(nid)}
                            >
                              Read
                            </button>
                          )}
                        </div>
                        <div className="small text-secondary">{n.message}</div>
                        <div className="text-muted mt-1" style={{ fontSize: '0.68rem' }}>
                          {new Date(n.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </GlassSurface>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
