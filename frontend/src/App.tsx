import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Auction,
  AuctionClosedEvent,
  AuctionListUpdatedEvent,
  Bid,
  BidUpdatedEvent,
  ClusterLogItem,
} from './types';
import {
  createAuction,
  CreateAuctionPayload,
  fetchAuctionDetail,
  fetchAuctions,
  fetchClusterStatus,
  placeBidApi,
  startAuctionApi,
  updateAuctionDurationApi,
} from './services/api';
import { socket } from './services/socket';
import { Sidebar, SidebarTab } from './components/Sidebar';
import { AuctionCard } from './components/AuctionCard';
import { BidRoom } from './components/BidRoom';
import { ProductsPage } from './components/ProductsPage';
import { CreateAuctionModal } from './components/CreateAuctionModal';
import { ClusterMonitor } from './components/ClusterMonitor';
import { formatPrice, nodeColor } from './utils/format';
import { randomDemoPlate } from './utils/plate';

function getInitialUserId(): string {
  const saved = localStorage.getItem('auction_user_id');
  if (saved && saved.trim()) return saved.trim();
  const generated = `khach-${Math.floor(1000 + Math.random() * 9000)}`;
  localStorage.setItem('auction_user_id', generated);
  return generated;
}

const TAB_BACK_LABELS: Record<SidebarTab, string> = {
  catalog: 'Quay lại kho biển số',
  live: 'Quay lại phòng đang đấu giá',
  results: 'Quay lại kết quả đấu giá',
  mine: 'Quay lại biển số của tôi',
  monitor: 'Quay lại giám sát cụm node',
};

export default function App() {
  const [userId, setUserId] = useState<string>(getInitialUserId);
  const [connectedNode, setConnectedNode] = useState<string | null>(null);
  const [lastApiNode, setLastApiNode] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState<boolean>(socket.connected);
  const [activeAppNodes, setActiveAppNodes] = useState<string[]>([]);
  const [activeWorkers, setActiveWorkers] = useState<string[]>([]);

  // Server clock offset = serverTime - Date.now()
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(Date.now());

  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [activeTab, setActiveTab] = useState<SidebarTab>('catalog');
  const [loadingList, setLoadingList] = useState<boolean>(true);

  const [selectedAuctionId, setSelectedAuctionId] = useState<string | null>(null);
  const [selectedBids, setSelectedBids] = useState<Bid[]>([]);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [isCreatingQuick, setIsCreatingQuick] = useState<boolean>(false);

  const [logs, setLogs] = useState<ClusterLogItem[]>([]);
  const prevNodeRef = useRef<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);

  useEffect(() => {
    selectedIdRef.current = selectedAuctionId;
  }, [selectedAuctionId]);

  const pushLog = useCallback(
    (type: ClusterLogItem['type'], message: string, node?: string) => {
      setLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          time: Date.now(),
          type,
          message,
          node,
        },
        ...prev.slice(0, 49),
      ]);
    },
    []
  );

  const syncServerClock = useCallback((serverTime?: number) => {
    if (typeof serverTime === 'number' && Number.isFinite(serverTime)) {
      setServerOffsetMs(serverTime - Date.now());
    }
  }, []);

  const loadAuctions = useCallback(async () => {
    try {
      const res = await fetchAuctions();
      setAuctions(res.auctions);
      syncServerClock(res.serverTime);
      setLastApiNode(res.handledByNode);
    } catch (err) {
      console.error('Failed to fetch auctions:', err);
    } finally {
      setLoadingList(false);
    }
  }, [syncServerClock]);

  const loadAuctionDetail = useCallback(
    async (auctionId: string) => {
      try {
        const res = await fetchAuctionDetail(auctionId);
        syncServerClock(res.serverTime);
        setLastApiNode(res.handledByNode);
        setSelectedBids(res.bids);
        setAuctions((prev) => {
          const exists = prev.some((a) => a.id === res.auction.id);
          if (!exists) return [res.auction, ...prev];
          return prev.map((a) =>
            a.id === res.auction.id
              ? { ...a, ...res.auction, closedByWorker: a.closedByWorker }
              : a
          );
        });
      } catch (err) {
        console.error('Failed to fetch auction detail:', err);
      }
    },
    [syncServerClock]
  );

  // Tick local clock synchronized to server time every 250ms
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 250);
    return () => clearInterval(timer);
  }, [serverOffsetMs]);

  useEffect(() => {
    void loadAuctions();
  }, [loadAuctions]);

  // Poll live cluster heartbeat status (active App Nodes & Workers) every 2.5s
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetchClusterStatus();
        if (!cancelled) {
          setActiveAppNodes(res.appNodes);
          setActiveWorkers(res.workers);
        }
      } catch {
        // ignore transient poll errors during failover
      }
    };
    void poll();
    const timer = setInterval(() => {
      void poll();
    }, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  // Socket.IO event wiring
  useEffect(() => {
    const onConnect = () => {
      setIsConnected(true);
      if (selectedIdRef.current) {
        socket.emit('join_auction', selectedIdRef.current);
        void loadAuctionDetail(selectedIdRef.current);
      }
    };

    const onDisconnect = (reason: string) => {
      setIsConnected(false);
      pushLog(
        'failover',
        `Mất kết nối WebSocket (${reason}), đang thử lại...`,
        prevNodeRef.current || undefined
      );
    };

    const onConnectedNode = (data: { nodeName: string; serverTime?: number }) => {
      syncServerClock(data.serverTime);
      const previous = prevNodeRef.current;
      prevNodeRef.current = data.nodeName;
      setConnectedNode(data.nodeName);
      setIsConnected(true);

      if (previous && previous !== data.nodeName) {
        pushLog(
          'failover',
          `Chuyển kết nối từ ${previous} sang ${data.nodeName}`,
          data.nodeName
        );
      } else {
        pushLog('info', `Đã kết nối tới ${data.nodeName}`, data.nodeName);
      }
    };

    const onAuctionCreated = (newAuction: Auction) => {
      setAuctions((prev) => {
        if (prev.some((a) => a.id === newAuction.id)) return prev;
        return [newAuction, ...prev];
      });
      pushLog('info', `Đăng ký biển số ${newAuction.title} (chờ bắt đầu)`);
    };

    const onAuctionUpdated = (updated: Auction) => {
      setAuctions((prev) => {
        const exists = prev.some((a) => a.id === updated.id);
        if (!exists) return [updated, ...prev];
        return prev.map((a) =>
          a.id === updated.id
            ? { ...a, ...updated, closedByWorker: a.closedByWorker }
            : a
        );
      });
      if (updated.status === 'ACTIVE') {
        pushLog(
          'info',
          `Phiên biển số ${updated.title} đã bắt đầu (${updated.durationSeconds}s)`
        );
      } else {
        pushLog(
          'info',
          `Cập nhật thời lượng biển số ${updated.title}: ${updated.durationSeconds}s`
        );
      }
    };

    const onListUpdated = (ev: AuctionListUpdatedEvent) => {
      setAuctions((prev) =>
        prev.map((a) =>
          a.id === ev.auctionId
            ? {
              ...a,
              currentPrice: Math.max(a.currentPrice, ev.currentPrice),
              highestBidderId: ev.highestBidderId,
              bidCount: Math.max(a.bidCount, ev.bidCount),
              endTime: Math.max(a.endTime ?? 0, ev.endTime),
            }
            : a
        )
      );
    };

    const onBidUpdated = (ev: BidUpdatedEvent) => {
      setAuctions((prev) =>
        prev.map((a) =>
          a.id === ev.auctionId
            ? {
              ...a,
              currentPrice: Math.max(a.currentPrice, ev.currentPrice),
              highestBidderId: ev.highestBidderId,
              bidCount: Math.max(a.bidCount, ev.bidCount),
              endTime: Math.max(a.endTime ?? 0, ev.endTime),
            }
            : a
        )
      );

      if (selectedIdRef.current === ev.auctionId) {
        setSelectedBids((prev) => {
          if (prev.some((b) => b.id === ev.bidId)) return prev;
          const nextBid: Bid = {
            id: ev.bidId,
            auctionId: ev.auctionId,
            userId: ev.userId,
            amount: ev.amount,
            handledByNode: ev.handledByNode,
            createdAt: ev.timestamp,
          };
          return [nextBid, ...prev].slice(0, 50);
        });
      }

      pushLog(
        'bid',
        `${ev.userId} đặt ${formatPrice(ev.amount)} (lượt #${ev.bidCount})`,
        ev.handledByNode
      );
    };

    const onAuctionClosed = (ev: AuctionClosedEvent) => {
      setAuctions((prev) =>
        prev.map((a) =>
          a.id === ev.auctionId
            ? {
              ...a,
              status: 'CLOSED',
              currentPrice: Math.max(a.currentPrice, ev.finalPrice),
              winnerId: ev.winnerId,
              highestBidderId: ev.winnerId || a.highestBidderId,
              bidCount: Math.max(a.bidCount, ev.bidCount),
              closedByWorker: ev.closedByWorker,
            }
            : a
        )
      );

      pushLog(
        'closed',
        `Phiên ${ev.auctionId.slice(0, 8)} kết thúc, trúng đấu giá: ${ev.winnerId || 'không có'} (${formatPrice(ev.finalPrice)})`,
        ev.closedByWorker
      );
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connected_node', onConnectedNode);
    socket.on('auction_created', onAuctionCreated);
    socket.on('auction_updated', onAuctionUpdated);
    socket.on('auction_list_updated', onListUpdated);
    socket.on('bid_updated', onBidUpdated);
    socket.on('auction_closed', onAuctionClosed);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connected_node', onConnectedNode);
      socket.off('auction_created', onAuctionCreated);
      socket.off('auction_updated', onAuctionUpdated);
      socket.off('auction_list_updated', onListUpdated);
      socket.off('bid_updated', onBidUpdated);
      socket.off('auction_closed', onAuctionClosed);
    };
  }, [loadAuctionDetail, pushLog, syncServerClock]);

  // Join / leave room when selectedAuctionId changes
  useEffect(() => {
    if (!selectedAuctionId) return;
    socket.emit('join_auction', selectedAuctionId);
    void loadAuctionDetail(selectedAuctionId);

    return () => {
      socket.emit('leave_auction', selectedAuctionId);
    };
  }, [selectedAuctionId, loadAuctionDetail]);

  const handleUserIdChange = (newId: string) => {
    setUserId(newId);
    localStorage.setItem('auction_user_id', newId);
  };

  const handleCreateAuction = async (payload: CreateAuctionPayload) => {
    const res = await createAuction(payload);
    syncServerClock(res.serverTime);
    setLastApiNode(res.handledByNode);
    setAuctions((prev) => {
      if (prev.some((a) => a.id === res.auction.id)) return prev;
      return [res.auction, ...prev];
    });
    setSelectedAuctionId(res.auction.id);
  };

  const handleQuickCreate60s = async () => {
    setIsCreatingQuick(true);
    try {
      const sample = randomDemoPlate();
      await handleCreateAuction({
        title: sample.plate,
        description: `Xe con không kinh doanh (${sample.province} · ${sample.tag})`,
        startPrice: 40000000,
        minIncrement: 5000000,
        durationSeconds: 60,
      });
    } catch (err) {
      console.error('Quick 60s creation failed:', err);
    } finally {
      setIsCreatingQuick(false);
    }
  };

  const handleStartAuction = async (
    durationSeconds: number
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!selectedAuctionId) return { ok: false, message: 'Chưa chọn phòng' };
    try {
      const res = await startAuctionApi(selectedAuctionId, durationSeconds);
      syncServerClock(res.serverTime);
      setLastApiNode(res.handledByNode);
      setAuctions((prev) =>
        prev.map((a) => (a.id === res.auction.id ? { ...a, ...res.auction } : a))
      );
      return { ok: true };
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message || 'Không thể bắt đầu phiên';
      return { ok: false, message: msg };
    }
  };

  const handleUpdateDuration = async (
    durationSeconds: number
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!selectedAuctionId) return { ok: false, message: 'Chưa chọn phòng' };
    try {
      const res = await updateAuctionDurationApi(selectedAuctionId, durationSeconds);
      syncServerClock(res.serverTime);
      setLastApiNode(res.handledByNode);
      setAuctions((prev) =>
        prev.map((a) => (a.id === res.auction.id ? { ...a, ...res.auction } : a))
      );
      return { ok: true };
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message || 'Không thể cập nhật thời gian';
      return { ok: false, message: msg };
    }
  };

  const handlePlaceBid = async (
    amount: number
  ): Promise<{ ok: boolean; message?: string; node?: string }> => {
    if (!selectedAuctionId) return { ok: false, message: 'Chưa chọn biển số' };
    try {
      const res = await placeBidApi(selectedAuctionId, userId, amount);
      syncServerClock(res.serverTime);
      setLastApiNode(res.handledByNode);
      return { ok: true, node: res.handledByNode };
    } catch (err: unknown) {
      const data = (
        err as {
          response?: {
            data?: { message?: string; handledByNode?: string; serverTime?: number };
          };
        }
      )?.response?.data;
      if (data?.handledByNode) setLastApiNode(data.handledByNode);
      if (data?.serverTime) syncServerClock(data.serverTime);
      return {
        ok: false,
        message: data?.message || 'Lỗi kết nối khi đặt giá',
      };
    }
  };

  const selectedAuction =
    auctions.find((a) => a.id === selectedAuctionId) || null;

  const activeCount = auctions.filter((a) => a.status === 'ACTIVE').length;
  const closedCount = auctions.filter((a) => a.status === 'CLOSED').length;
  const myAuctions = auctions.filter(
    (a) => a.highestBidderId === userId || a.winnerId === userId
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Left Sidebar Taskbar */}
      <Sidebar
        activeTab={activeTab}
        inBidRoom={Boolean(selectedAuction)}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setSelectedAuctionId(null);
        }}
        counts={{
          total: auctions.length,
          active: activeCount,
          closed: closedCount,
          mine: myAuctions.length,
        }}
        userId={userId}
        onUserIdChange={handleUserIdChange}
        connectedNode={connectedNode}
        lastApiNode={lastApiNode}
        isConnected={isConnected}
        activeAppNodes={activeAppNodes}
        activeWorkers={activeWorkers}
        onOpenCreateModal={() => setIsCreateModalOpen(true)}
        onQuickCreate60s={handleQuickCreate60s}
        isCreatingQuick={isCreatingQuick}
      />

      {/* Main Content Workspace */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 space-y-5">
        {selectedAuction ? (
          <>
            <BidRoom
              auction={selectedAuction}
              bids={selectedBids}
              nowMs={nowMs}
              currentUserId={userId}
              backLabel={TAB_BACK_LABELS[activeTab]}
              onBack={() => setSelectedAuctionId(null)}
              onPlaceBid={handlePlaceBid}
              onStartAuction={handleStartAuction}
              onUpdateDuration={handleUpdateDuration}
            />
            <ClusterMonitor logs={logs} />
          </>
        ) : activeTab === 'catalog' ? (
          <ProductsPage
            title="Kho biển số ô tô đấu giá"
            auctions={auctions}
            nowMs={nowMs}
            currentUserId={userId}
            loading={loadingList}
            defaultStatus="ALL"
            onSelect={(id) => setSelectedAuctionId(id)}
            onRefresh={() => void loadAuctions()}
            onOpenCreate={() => setIsCreateModalOpen(true)}
          />
        ) : activeTab === 'live' ? (
          <ProductsPage
            title="Phòng đang đấu giá trực tiếp"
            subtitle={`${activeCount} biển số đang mở nhận trả giá thời gian thực`}
            auctions={auctions}
            nowMs={nowMs}
            currentUserId={userId}
            loading={loadingList}
            defaultStatus="ACTIVE"
            hideStatusTabs
            emptyText="Hiện không có biển số nào đang mở đấu giá."
            onSelect={(id) => setSelectedAuctionId(id)}
            onRefresh={() => void loadAuctions()}
            onOpenCreate={() => setIsCreateModalOpen(true)}
          />
        ) : activeTab === 'results' ? (
          <ProductsPage
            title="Kết quả đấu giá biển số"
            subtitle={`${closedCount} phiên đấu giá đã kết thúc và xác định người trúng`}
            auctions={auctions}
            nowMs={nowMs}
            currentUserId={userId}
            loading={loadingList}
            defaultStatus="CLOSED"
            hideStatusTabs
            emptyText="Chưa có phiên đấu giá nào kết thúc."
            onSelect={(id) => setSelectedAuctionId(id)}
            onRefresh={() => void loadAuctions()}
            onOpenCreate={() => setIsCreateModalOpen(true)}
          />
        ) : activeTab === 'mine' ? (
          <ProductsPage
            title="Biển số của tôi"
            subtitle={`Các biển số mà tài khoản "${userId}" đang dẫn đầu hoặc đã trúng đấu giá`}
            auctions={myAuctions}
            nowMs={nowMs}
            currentUserId={userId}
            loading={loadingList}
            defaultStatus="ALL"
            emptyText={`Tài khoản "${userId}" chưa dẫn đầu hoặc trúng biển số nào.`}
            onSelect={(id) => setSelectedAuctionId(id)}
            onRefresh={() => void loadAuctions()}
            onOpenCreate={() => setIsCreateModalOpen(true)}
          />
        ) : (
          /* Cluster Monitor + Summary Table View */
          <div className="space-y-5">
            <section className="border border-stone-300 bg-white px-5 py-4">
              <h1 className="serif text-2xl font-semibold text-stone-900">
                Giám sát cụm hệ thống phân tán
              </h1>
              <p className="mt-0.5 text-stone-500">
                Theo dõi trạng thái kết nối đa node (Nginx · 3 App Nodes · 2 Workers · Redis · Kafka · PostgreSQL)
              </p>

              <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-stone-200 pt-4 sm:grid-cols-3 lg:grid-cols-6 text-sm">
                <div className="border border-stone-200 bg-stone-50 px-3 py-2.5">
                  <dt className="text-xs text-stone-500">App Nodes sống</dt>
                  <dd className="num mt-0.5 text-lg font-bold text-green-800">
                    {activeAppNodes.length}
                  </dd>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {activeAppNodes.map((n) => (
                      <span key={n} className={`font-mono text-[10px] ${nodeColor(n)}`}>
                        {n}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="border border-stone-200 bg-stone-50 px-3 py-2.5">
                  <dt className="text-xs text-stone-500">Workers sống</dt>
                  <dd className="num mt-0.5 text-lg font-bold text-stone-900">
                    {activeWorkers.length}
                  </dd>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {activeWorkers.map((w) => (
                      <span key={w} className={`font-mono text-[10px] ${nodeColor(w)}`}>
                        {w}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="border border-stone-200 bg-stone-50 px-3 py-2.5">
                  <dt className="text-xs text-stone-500">Node WebSocket</dt>
                  <dd className={`mt-0.5 font-mono font-semibold ${nodeColor(connectedNode)}`}>
                    {isConnected ? connectedNode || '...' : 'Đang kết nối lại'}
                  </dd>
                </div>
                <div className="border border-stone-200 bg-stone-50 px-3 py-2.5">
                  <dt className="text-xs text-stone-500">Node API gần nhất</dt>
                  <dd className={`mt-0.5 font-mono font-semibold ${nodeColor(lastApiNode)}`}>
                    {lastApiNode || '—'}
                  </dd>
                </div>
                <div className="border border-stone-200 bg-stone-50 px-3 py-2.5">
                  <dt className="text-xs text-stone-500">Biển đang đấu giá</dt>
                  <dd className="num mt-0.5 font-semibold text-green-800">{activeCount}</dd>
                </div>
                <div className="border border-stone-200 bg-stone-50 px-3 py-2.5">
                  <dt className="text-xs text-stone-500">Phiên đã chốt</dt>
                  <dd className="num mt-0.5 font-semibold text-stone-800">{closedCount}</dd>
                </div>
              </dl>
            </section>

            <ClusterMonitor logs={logs} />

            <section className="border border-stone-300 bg-white">
              <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
                <h2 className="font-semibold text-stone-900">
                  Bảng tổng hợp tất cả biển số ({auctions.length})
                </h2>
                <button
                  type="button"
                  onClick={() => void loadAuctions()}
                  className="text-stone-500 underline hover:text-stone-900 text-xs"
                >
                  Tải lại
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-stone-50 text-left text-xs text-stone-500">
                    <tr>
                      <th className="py-2 pl-4 pr-3 font-normal">Biển số</th>
                      <th className="py-2 px-3 font-normal">Tỉnh / Phân loại</th>
                      <th className="py-2 px-3 text-right font-normal">Giá hiện tại</th>
                      <th className="py-2 px-3 text-right font-normal">Lượt</th>
                      <th className="py-2 px-3 font-normal">Dẫn đầu / Trúng</th>
                      <th className="py-2 px-3 text-right font-normal">Còn lại</th>
                      <th className="py-2 pl-3 pr-4 font-normal">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auctions.map((auction) => (
                      <AuctionCard
                        key={auction.id}
                        auction={auction}
                        nowMs={nowMs}
                        currentUserId={userId}
                        onSelect={(id) => setSelectedAuctionId(id)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </main>

      <CreateAuctionModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onCreate={handleCreateAuction}
      />
    </div>
  );
}
