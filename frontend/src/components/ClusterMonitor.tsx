import React, { useState } from 'react';
import { ClusterLogItem } from '../types';
import { formatClock, nodeColor } from '../utils/format';

interface ClusterMonitorProps {
  logs: ClusterLogItem[];
}

const typeLabel: Record<ClusterLogItem['type'], string> = {
  info: 'INFO ',
  bid: 'BID  ',
  sniping: 'EXT  ',
  closed: 'CLOSE',
  failover: 'WARN ',
};

export const ClusterMonitor: React.FC<ClusterMonitorProps> = ({ logs }) => {
  const [open, setOpen] = useState(true);

  return (
    <section className="border border-stone-300 bg-white">
      <div className="flex items-center justify-between border-b border-stone-200 px-4 py-2">
        <h3 className="font-semibold text-stone-800">Nhật ký hệ thống</h3>
        <div className="flex items-center gap-4 text-xs text-stone-500">
          <span className="hidden md:inline">
            Thử chạy <code className="bg-stone-100 px-1">docker stop app-node-1</code> để xem chuyển node
          </span>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="underline hover:text-stone-900"
          >
            {open ? 'thu gọn' : 'mở rộng'}
          </button>
        </div>
      </div>

      {open && (
        <div className="max-h-44 overflow-y-auto px-4 py-2 font-mono text-[12px] leading-relaxed">
          {logs.length === 0 ? (
            <div className="text-stone-400">Chưa có sự kiện.</div>
          ) : (
            logs.map((item) => (
              <div key={item.id} className="whitespace-pre-wrap text-stone-700">
                <span className="text-stone-400">{formatClock(item.time)}</span>{' '}
                <span
                  className={
                    item.type === 'failover'
                      ? 'text-red-700'
                      : item.type === 'sniping'
                        ? 'text-amber-700'
                        : 'text-stone-400'
                  }
                >
                  {typeLabel[item.type]}
                </span>{' '}
                {item.node && (
                  <span className={nodeColor(item.node)}>[{item.node}] </span>
                )}
                {item.message}
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
};
