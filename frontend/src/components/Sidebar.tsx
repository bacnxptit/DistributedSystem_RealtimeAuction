import React, { useState } from 'react';
import {
  Car,
  Radio,
  Trophy,
  UserCheck,
  Plus,
  Timer,
  Server,
} from 'lucide-react';
import { nodeColor } from '../utils/format';

export type SidebarTab = 'catalog' | 'live' | 'results' | 'mine' | 'monitor';

interface SidebarProps {
  activeTab: SidebarTab;
  inBidRoom: boolean;
  onSelectTab: (tab: SidebarTab) => void;
  counts: {
    total: number;
    active: number;
    closed: number;
    mine: number;
  };
  userId: string;
  onUserIdChange: (newUserId: string) => void;
  connectedNode: string | null;
  lastApiNode: string | null;
  isConnected: boolean;
  activeAppNodes: string[];
  activeWorkers: string[];
  onOpenCreateModal: () => void;
  onQuickCreate60s: () => Promise<void>;
  isCreatingQuick: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  inBidRoom,
  onSelectTab,
  counts,
  userId,
  onUserIdChange,
  connectedNode,
  lastApiNode,
  isConnected,
  activeAppNodes,
  activeWorkers,
  onOpenCreateModal,
  onQuickCreate60s,
  isCreatingQuick,
}) => {
  const [editingUser, setEditingUser] = useState(false);
  const [draftUser, setDraftUser] = useState(userId);

  const saveUser = (e: React.FormEvent) => {
    e.preventDefault();
    const v = draftUser.trim();
    if (v) {
      onUserIdChange(v);
      setEditingUser(false);
    }
  };

  const navItems: {
    id: SidebarTab;
    label: string;
    count?: number;
    icon: React.ReactNode;
    accent?: 'green';
  }[] = [
    {
      id: 'catalog',
      label: 'Kho biển số ô tô',
      count: counts.total,
      icon: <Car className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'live',
      label: 'Phòng đang đấu giá',
      count: counts.active,
      icon: <Radio className="h-4 w-4 shrink-0" />,
      accent: 'green',
    },
    {
      id: 'results',
      label: 'Kết quả đấu giá',
      count: counts.closed,
      icon: <Trophy className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'mine',
      label: 'Biển số của tôi',
      count: counts.mine,
      icon: <UserCheck className="h-4 w-4 shrink-0" />,
    },
  ];

  return (
    <aside className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-stone-300 bg-white flex flex-col justify-between md:min-h-screen md:sticky md:top-0 md:max-h-screen">
      <div className="overflow-y-auto">
        {/* Brand */}
        <button
          type="button"
          onClick={() => onSelectTab('catalog')}
          className="w-full text-left border-b border-stone-200 px-5 py-4 hover:bg-stone-50"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center border-2 border-stone-900 bg-white font-mono text-[11px] font-extrabold text-stone-900">
              VN
            </span>
            <div>
              <div className="serif text-base font-bold text-stone-900 leading-tight">
                Đấu giá Biển số Ô tô
              </div>
              <div className="text-[11px] text-stone-500">
                Hệ thống đấu giá trực tuyến
              </div>
            </div>
          </div>
        </button>

        {/* Main Categories */}
        <div className="px-3 py-4">
          <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
            Danh mục chức năng
          </div>
          <nav className="space-y-0.5">
            {navItems.map((item) => {
              const active = !inBidRoom && activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-[13px] transition ${
                    active
                      ? 'bg-stone-900 text-white font-medium'
                      : 'text-stone-700 hover:bg-stone-100 hover:text-stone-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.count !== undefined && (
                    <span
                      className={`num text-xs px-1.5 py-0.5 ${
                        active
                          ? 'bg-stone-700 text-stone-100'
                          : item.accent === 'green' && item.count > 0
                            ? 'bg-green-100 text-green-800 font-semibold'
                            : 'bg-stone-100 text-stone-600'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Quick Actions */}
          <div className="mt-5 px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
            Tạo phiên đấu giá
          </div>
          <div className="space-y-1.5 px-1">
            <button
              type="button"
              onClick={onOpenCreateModal}
              className="w-full flex items-center gap-2 border border-stone-900 bg-stone-900 px-3 py-2 text-[13px] text-white hover:bg-stone-700"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Đăng ký biển số mới</span>
            </button>
            <button
              type="button"
              onClick={onQuickCreate60s}
              disabled={isCreatingQuick}
              className="w-full flex items-center gap-2 border border-stone-300 bg-white px-3 py-2 text-[13px] text-stone-800 hover:border-stone-900 disabled:opacity-50"
            >
              <Timer className="h-4 w-4 shrink-0 text-stone-600" />
              <span>{isCreatingQuick ? 'Đang tạo…' : 'Mở nhanh biển 60 giây'}</span>
            </button>
          </div>

          {/* System Monitor */}
          <div className="mt-5 px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
            Hệ thống phân tán
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('monitor')}
            className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-[13px] transition ${
              !inBidRoom && activeTab === 'monitor'
                ? 'bg-stone-900 text-white font-medium'
                : 'text-stone-700 hover:bg-stone-100 hover:text-stone-900'
            }`}
          >
            <Server className="h-4 w-4 shrink-0" />
            <span>Giám sát cụm Node</span>
          </button>
        </div>
      </div>

      {/* Bottom User & Node Status */}
      <div className="border-t border-stone-200 bg-stone-50 px-4 py-3 space-y-2.5 text-xs">
        <div>
          <div className="text-[11px] text-stone-500 mb-1">Tài khoản đấu giá</div>
          {editingUser ? (
            <form onSubmit={saveUser} className="flex items-center gap-1">
              <input
                value={draftUser}
                onChange={(e) => setDraftUser(e.target.value)}
                maxLength={40}
                autoFocus
                className="min-w-0 flex-1 border border-stone-400 bg-white px-2 py-1 text-stone-900 focus:border-stone-900 focus:outline-none"
              />
              <button type="submit" className="underline text-stone-900 px-1">
                lưu
              </button>
              <button
                type="button"
                onClick={() => setEditingUser(false)}
                className="underline text-stone-500"
              >
                hủy
              </button>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <strong className="truncate text-stone-900 text-[13px]">{userId}</strong>
              <button
                type="button"
                onClick={() => {
                  setDraftUser(userId);
                  setEditingUser(true);
                }}
                className="text-stone-500 underline hover:text-stone-900 shrink-0"
              >
                đổi tên
              </button>
            </div>
          )}
        </div>

        <div className="border-t border-stone-200 pt-2 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-stone-600">
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  isConnected ? 'bg-green-600' : 'bg-red-600'
                }`}
              />
              WebSocket
            </span>
            {isConnected ? (
              <span className={`font-mono font-semibold ${nodeColor(connectedNode)}`}>
                {connectedNode || '...'}
              </span>
            ) : (
              <span className="text-red-700">mất kết nối</span>
            )}
          </div>
          {lastApiNode && (
            <div className="flex items-center justify-between text-stone-500">
              <span>API gần nhất</span>
              <span className={`font-mono ${nodeColor(lastApiNode)}`}>{lastApiNode}</span>
            </div>
          )}

          {/* Live App Nodes & Workers Heartbeat Counter */}
          <div className="border-t border-stone-200 pt-2 space-y-1.5">
            <div className="flex items-center justify-between text-stone-700">
              <span className="font-medium">App Nodes đang chạy</span>
              <span className="num font-mono font-bold text-green-800 bg-green-100 px-1.5 py-0.5">
                {activeAppNodes.length}
              </span>
            </div>
            {activeAppNodes.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {activeAppNodes.map((n) => (
                  <span
                    key={n}
                    className={`inline-flex items-center gap-1 border border-stone-200 bg-white px-1.5 py-0.5 font-mono text-[10.5px] ${nodeColor(n)}`}
                  >
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-green-600" />
                    {n}
                  </span>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between text-stone-600 pt-0.5">
              <span>Workers đang chạy</span>
              <span className="num font-mono font-semibold text-stone-800">
                {activeWorkers.length}
              </span>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};
