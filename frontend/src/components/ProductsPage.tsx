import React, { useMemo, useState } from 'react';
import { Auction } from '../types';
import { formatCountdown, formatPrice } from '../utils/format';
import { parseLicensePlate } from '../utils/plate';
import { LicensePlate } from './LicensePlate';

interface ProductsPageProps {
  title?: string;
  subtitle?: string;
  auctions: Auction[];
  nowMs: number;
  currentUserId: string;
  loading: boolean;
  defaultStatus?: 'ALL' | 'PENDING' | 'ACTIVE' | 'CLOSED';
  hideStatusTabs?: boolean;
  emptyText?: string;
  onSelect: (auctionId: string) => void;
  onRefresh: () => void;
  onOpenCreate: () => void;
}

type StatusFilter = 'ALL' | 'PENDING' | 'ACTIVE' | 'CLOSED';
type SortOption = 'NEWEST' | 'ENDING_SOON' | 'PRICE_DESC' | 'MOST_BIDS';

export const ProductsPage: React.FC<ProductsPageProps> = ({
  title = 'Kho biển số ô tô đấu giá',
  subtitle,
  auctions,
  nowMs,
  currentUserId,
  loading,
  defaultStatus = 'ALL',
  hideStatusTabs = false,
  emptyText = 'Chưa có biển số nào trong danh mục này.',
  onSelect,
  onRefresh,
  onOpenCreate,
}) => {
  const [search, setSearch] = useState('');
  const [provinceFilter, setProvinceFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(defaultStatus);
  const [sortBy, setSortBy] = useState<SortOption>('NEWEST');

  const activeCount = auctions.filter((a) => a.status === 'ACTIVE').length;
  const pendingCount = auctions.filter((a) => a.status === 'PENDING').length;
  const closedCount = auctions.filter((a) => a.status === 'CLOSED').length;

  const provinces = useMemo(() => {
    const set = new Set<string>();
    for (const a of auctions) {
      const p = parseLicensePlate(a.title);
      if (p.province && p.province !== 'Khác') {
        set.add(p.province);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [auctions]);

  const effectiveStatus = hideStatusTabs ? defaultStatus : statusFilter;

  const visibleAuctions = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = auctions.filter((a) => {
      if (effectiveStatus === 'PENDING' && a.status !== 'PENDING') return false;
      if (effectiveStatus === 'ACTIVE' && a.status !== 'ACTIVE') return false;
      if (effectiveStatus === 'CLOSED' && a.status !== 'CLOSED') return false;
      const parsed = parseLicensePlate(a.title);
      if (provinceFilter !== 'ALL' && parsed.province !== provinceFilter) return false;
      if (q) {
        const hay = `${a.title} ${parsed.province} ${parsed.tag} ${a.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const statusOrder = (s: Auction['status']) =>
      s === 'ACTIVE' ? 0 : s === 'PENDING' ? 1 : 2;

    return [...filtered].sort((a, b) => {
      if (sortBy === 'ENDING_SOON') {
        if (a.status !== b.status) return statusOrder(a.status) - statusOrder(b.status);
        return (a.endTime ?? Number.MAX_SAFE_INTEGER) - (b.endTime ?? Number.MAX_SAFE_INTEGER);
      }
      if (sortBy === 'PRICE_DESC') return b.currentPrice - a.currentPrice;
      if (sortBy === 'MOST_BIDS') return b.bidCount - a.bidCount;
      if (a.status !== b.status) return statusOrder(a.status) - statusOrder(b.status);
      return b.createdAt - a.createdAt;
    });
  }, [auctions, search, provinceFilter, effectiveStatus, sortBy]);

  return (
    <section className="space-y-4">
      <div className="border border-stone-300 bg-white px-5 py-4 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1 className="serif text-2xl font-semibold text-stone-900">{title}</h1>
            <p className="mt-0.5 text-stone-500">
              {subtitle ||
                `${activeCount} đang mở · ${pendingCount} chờ bắt đầu · ${closedCount} đã kết thúc`}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="text-stone-500 underline hover:text-stone-900"
          >
            Tải lại
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {!hideStatusTabs &&
              (
                [
                  { key: 'ALL', label: `Tất cả (${auctions.length})` },
                  { key: 'ACTIVE', label: `Đang mở (${activeCount})` },
                  { key: 'PENDING', label: `Chờ bắt đầu (${pendingCount})` },
                  { key: 'CLOSED', label: `Đã kết thúc (${closedCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`border px-3 py-1 text-[13px] ${
                    statusFilter === tab.key
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300 bg-white text-stone-700 hover:border-stone-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}

            <select
              value={provinceFilter}
              onChange={(e) => setProvinceFilter(e.target.value)}
              className="border border-stone-300 bg-white px-2.5 py-1 text-[13px] text-stone-800 focus:border-stone-900 focus:outline-none"
            >
              <option value="ALL">Tất cả tỉnh/thành</option>
              {provinces.map((prov) => (
                <option key={prov} value={prov}>
                  {prov}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm biển số (vd: 30K, 888)…"
              className="w-52 border border-stone-300 bg-white px-2.5 py-1 text-[13px] text-stone-900 focus:border-stone-900 focus:outline-none"
            />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="border border-stone-300 bg-white px-2.5 py-1 text-[13px] text-stone-800 focus:border-stone-900 focus:outline-none"
            >
              <option value="NEWEST">Mới nhất</option>
              <option value="ENDING_SOON">Sắp kết thúc</option>
              <option value="PRICE_DESC">Giá cao nhất</option>
              <option value="MOST_BIDS">Nhiều lượt trả nhất</option>
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="border border-stone-300 bg-white px-5 py-12 text-center text-stone-400">
          Đang tải danh sách biển số…
        </div>
      ) : visibleAuctions.length === 0 ? (
        <div className="border border-stone-300 bg-white px-5 py-12 text-center text-stone-500">
          {emptyText}{' '}
          <button
            type="button"
            onClick={onOpenCreate}
            className="underline text-stone-900"
          >
            Đăng ký biển số mới
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleAuctions.map((auction) => {
            const isPending = auction.status === 'PENDING';
            const isClosed = auction.status === 'CLOSED';
            const isActive = auction.status === 'ACTIVE';
            const remainingMs =
              isActive && auction.endTime ? Math.max(0, auction.endTime - nowMs) : 0;
            const endingSoon = isActive && remainingMs > 0 && remainingMs <= 10000;
            const leader = isClosed ? auction.winnerId : auction.highestBidderId;
            const isMe = leader !== null && leader === currentUserId;
            const parsed = parseLicensePlate(auction.title);

            return (
              <article
                key={auction.id}
                className={`border border-stone-300 bg-white flex flex-col justify-between ${
                  isClosed ? 'opacity-85' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between border-b border-stone-200 px-4 py-2 text-xs">
                    <span className="flex items-center gap-2">
                      {isClosed ? (
                        <span className="text-stone-500">Đã kết thúc</span>
                      ) : isPending ? (
                        <span className="text-amber-700 font-medium">Chờ bắt đầu</span>
                      ) : endingSoon ? (
                        <span className="font-semibold text-red-700">Sắp hết giờ</span>
                      ) : (
                        <span className="text-green-800 font-medium">Đang đấu giá</span>
                      )}
                      <span className="text-stone-300">·</span>
                      <span className="text-stone-600">{parsed.province}</span>
                    </span>
                    <span
                      className={`font-mono num ${
                        isClosed
                          ? 'text-stone-400'
                          : isPending
                            ? 'text-amber-700'
                            : endingSoon
                              ? 'font-semibold text-red-700'
                              : 'text-stone-800'
                      }`}
                      title={isPending ? 'Thời lượng đã cài đặt (chưa chạy)' : undefined}
                    >
                      {isClosed
                        ? '00:00'
                        : isPending
                          ? formatCountdown(auction.durationSeconds * 1000)
                          : remainingMs > 0
                            ? formatCountdown(remainingMs)
                            : 'đang chốt…'}
                    </span>
                  </div>

                  {/* Plate display area */}
                  <div className="px-4 py-5 bg-stone-50/60 border-b border-stone-200 flex flex-col items-center text-center gap-2">
                    <LicensePlate title={auction.title} size="md" />
                    <div className="text-xs text-stone-500">
                      <span className="font-medium text-stone-700">{parsed.tag}</span>
                      {auction.description ? ` — ${auction.description}` : ''}
                    </div>
                  </div>

                  <div className="px-4 py-3">
                    <div className="text-xs text-stone-500">
                      {isClosed ? 'Giá trúng đấu giá' : 'Giá hiện tại'}
                    </div>
                    <div className="num mt-0.5 text-xl font-semibold text-stone-900">
                      {formatPrice(auction.currentPrice)}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-xs text-stone-500">
                      <span className="num">Khởi điểm: {formatPrice(auction.startPrice)}</span>
                      <span className="num">Bước giá: +{formatPrice(auction.minIncrement)}</span>
                    </div>
                  </div>
                </div>

                <div className="border-t border-stone-200 px-4 py-3 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 text-stone-600">
                    <div className="truncate">
                      {isClosed ? 'Người trúng: ' : 'Đang dẫn đầu: '}
                      {leader ? (
                        <strong className="text-stone-900">
                          {leader}
                          {isMe ? ' (bạn)' : ''}
                        </strong>
                      ) : (
                        <span className="text-stone-400">chưa có</span>
                      )}
                    </div>
                    <div className="num text-stone-500">{auction.bidCount} lượt trả giá</div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelect(auction.id)}
                    className={`shrink-0 border px-3 py-1.5 text-[13px] ${
                      isClosed
                        ? 'border-stone-300 bg-white text-stone-700 hover:border-stone-900'
                        : isPending
                          ? 'border-amber-700 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          : 'border-stone-900 bg-stone-900 text-white hover:bg-stone-700'
                    }`}
                  >
                    {isClosed ? 'Xem kết quả' : isPending ? 'Mở phòng' : 'Vào phòng'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
