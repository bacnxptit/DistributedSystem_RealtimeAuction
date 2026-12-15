import React, { useState } from 'react';
import { nodeColor } from '../utils/format';

interface NodeStatusBadgeProps {
  connectedNode: string | null;
  lastApiNode: string | null;
  isConnected: boolean;
  userId: string;
  onUserIdChange: (newUserId: string) => void;
  onQuickCreate60s: () => Promise<void>;
  onOpenCreateModal: () => void;
  isCreatingQuick: boolean;
}

export const NodeStatusBadge: React.FC<NodeStatusBadgeProps> = ({
  connectedNode,
  lastApiNode,
  isConnected,
  userId,
  onUserIdChange,
  onQuickCreate60s,
  onOpenCreateModal,
  isCreatingQuick,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(userId);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const v = draft.trim();
    if (v) {
      onUserIdChange(v);
      setEditing(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-2 text-[13px]">
      <div className="flex items-center gap-1.5 text-stone-600">
        <span>Người dùng:</span>
        {editing ? (
          <form onSubmit={save} className="flex items-center gap-1">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={40}
              autoFocus
              className="w-32 border border-stone-400 bg-white px-1.5 py-0.5 text-stone-900 focus:outline-none focus:border-stone-900"
            />
            <button type="submit" className="underline text-stone-900">
              lưu
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="text-stone-500 underline"
            >
              hủy
            </button>
          </form>
        ) : (
          <>
            <strong className="text-stone-900">{userId}</strong>
            <button
              type="button"
              onClick={() => {
                setDraft(userId);
                setEditing(true);
              }}
              className="text-stone-500 underline hover:text-stone-900"
            >
              đổi
            </button>
          </>
        )}
      </div>

      <div className="flex items-center gap-1.5 text-stone-600" title="Node đang giữ kết nối WebSocket">
        <span
          className={`inline-block h-2 w-2 rounded-full ${
            isConnected ? 'bg-green-600' : 'bg-red-600'
          }`}
        />
        <span>WebSocket:</span>
        {isConnected ? (
          <span className={`font-mono font-semibold ${nodeColor(connectedNode)}`}>
            {connectedNode || '...'}
          </span>
        ) : (
          <span className="text-red-700">đang kết nối lại</span>
        )}
      </div>

      {lastApiNode && (
        <div className="hidden lg:flex items-center gap-1.5 text-stone-500" title="Node xử lý request REST gần nhất">
          <span>API gần nhất:</span>
          <span className={`font-mono ${nodeColor(lastApiNode)}`}>{lastApiNode}</span>
        </div>
      )}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onQuickCreate60s}
          disabled={isCreatingQuick}
          className="border border-stone-900 bg-white px-3 py-1 text-stone-900 hover:bg-stone-100 disabled:opacity-50"
        >
          {isCreatingQuick ? 'Đang tạo…' : 'Tạo phiên 60 giây'}
        </button>
        <button
          type="button"
          onClick={onOpenCreateModal}
          className="border border-stone-900 bg-stone-900 px-3 py-1 text-white hover:bg-stone-700"
        >
          Tạo phiên mới
        </button>
      </div>
    </div>
  );
};
