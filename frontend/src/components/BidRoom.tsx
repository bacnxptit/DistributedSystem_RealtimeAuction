import React, { useEffect, useRef, useState } from 'react';
import { Auction, Bid } from '../types';
import {
  formatClock,
  formatCountdown,
  formatPrice,
  nodeColor,
} from '../utils/format';
import { parseLicensePlate } from '../utils/plate';
import { LicensePlate } from './LicensePlate';

interface BidRoomProps {
  auction: Auction;
  bids: Bid[];
  nowMs: number;
  currentUserId: string;
  backLabel?: string;
  onBack: () => void;
  onPlaceBid: (amount: number) => Promise<{ ok: boolean; message?: string; node?: string }>;
  onStartAuction: (durationSeconds: number) => Promise<{ ok: boolean; message?: string }>;
  onUpdateDuration: (durationSeconds: number) => Promise<{ ok: boolean; message?: string }>;
}

const DURATION_PRESETS = [
  { label: '15 giây', seconds: 15 },
  { label: '30 giây', seconds: 30 },
  { label: '1 phút', seconds: 60 },
  { label: '2 phút', seconds: 120 },
  { label: '5 phút', seconds: 300 },
];

const roundVnd = (n: number) => Math.round(n);

export const BidRoom: React.FC<BidRoomProps> = ({
  auction,
  bids,
  nowMs,
  currentUserId,
  backLabel = 'Quay lại',
  onBack,
  onPlaceBid,
  onStartAuction,
  onUpdateDuration,
}) => {
  const minValidBid = roundVnd(auction.currentPrice + auction.minIncrement);
  const [amount, setAmount] = useState<string>(minValidBid.toString());
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [flashKey, setFlashKey] = useState(0);
  const prevPrice = useRef(auction.currentPrice);
  const amountTouched = useRef(false);

  // Room timer configuration state
  const [durationDraft, setDurationDraft] = useState<string>(
    String(auction.durationSeconds || 60)
  );
  const [editingActiveTimer, setEditingActiveTimer] = useState(false);
  const [timerBusy, setTimerBusy] = useState(false);
  const [timerMsg, setTimerMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setDurationDraft(String(auction.durationSeconds || 60));
  }, [auction.id, auction.durationSeconds]);

  useEffect(() => {
    if (auction.currentPrice !== prevPrice.current) {
      prevPrice.current = auction.currentPrice;
      setFlashKey((k) => k + 1);
    }
    setAmount((prev) => {
      const typed = Number(prev);
      if (amountTouched.current && Number.isFinite(typed) && typed >= minValidBid) {
        return prev;
      }
      amountTouched.current = false;
      return minValidBid.toString();
    });
  }, [auction.currentPrice, minValidBid]);

  const isPending = auction.status === 'PENDING';
  const isClosed = auction.status === 'CLOSED';
  const isActive = auction.status === 'ACTIVE';
  const remainingMs =
    isActive && auction.endTime ? Math.max(0, auction.endTime - nowMs) : 0;
  const endingSoon = isActive && remainingMs > 0 && remainingMs <= 10000;
  const isLeading =
    auction.highestBidderId !== null && auction.highestBidderId === currentUserId;
  const canBid = isActive && remainingMs > 0 && !submitting;

  const submit = async (value: number) => {
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await onPlaceBid(value);
      setFeedback(
        res.ok
          ? { ok: true, text: `Đã đặt ${formatPrice(value)} — xử lý bởi ${res.node}.` }
          : { ok: false, text: res.message || 'Không đặt được giá.' }
      );
      if (res.ok) amountTouched.current = false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveDuration = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const sec = Math.round(Number(durationDraft));
    if (!Number.isFinite(sec) || sec < 5) {
      setTimerMsg({ ok: false, text: 'Thời gian tối thiểu là 5 giây.' });
      return;
    }
    setTimerMsg(null);
    setTimerBusy(true);
    try {
      const res = await onUpdateDuration(sec);
      setTimerMsg(
        res.ok
          ? {
              ok: true,
              text: isActive
                ? `Đã cập nhật thời gian còn lại thành ${formatCountdown(sec * 1000)}.`
                : `Đã lưu thời lượng phiên: ${formatCountdown(sec * 1000)}.`,
            }
          : { ok: false, text: res.message || 'Không thể lưu thời gian.' }
      );
      if (res.ok && isActive) setEditingActiveTimer(false);
    } finally {
      setTimerBusy(false);
    }
  };

  const handleStart = async () => {
    const sec = Math.round(Number(durationDraft));
    if (!Number.isFinite(sec) || sec < 5) {
      setTimerMsg({ ok: false, text: 'Thời gian tối thiểu là 5 giây.' });
      return;
    }
    setTimerMsg(null);
    setTimerBusy(true);
    try {
      const res = await onStartAuction(sec);
      if (!res.ok) {
        setTimerMsg({ ok: false, text: res.message || 'Không thể bắt đầu phiên.' });
      }
    } finally {
      setTimerBusy(false);
    }
  };

  const steps = Array.from(
    new Set([
      auction.minIncrement,
      auction.minIncrement * 2,
      auction.minIncrement * 5,
      auction.minIncrement * 10,
    ])
  );

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="text-stone-600 underline hover:text-stone-900"
      >
        ← {backLabel}
      </button>

      {isClosed && (
        <div className="border border-stone-300 bg-white px-5 py-4">
          <p className="serif text-lg">
            Phiên đã kết thúc.{' '}
            {auction.winnerId ? (
              <>
                Người trúng đấu giá: <strong>{auction.winnerId}</strong> với giá{' '}
                <strong className="num">{formatPrice(auction.currentPrice)}</strong>.
              </>
            ) : (
              'Không có ai đặt giá.'
            )}
          </p>
          <p className="mt-1 text-stone-500">
            Tổng {auction.bidCount} lượt đặt giá
            {auction.closedByWorker && (
              <>
                {' '}· chốt bởi{' '}
                <span className={`font-mono ${nodeColor(auction.closedByWorker)}`}>
                  {auction.closedByWorker}
                </span>
              </>
            )}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Auction info + timer controls + bid form */}
        <section className="lg:col-span-7 border border-stone-300 bg-white">
          <div className="border-b border-stone-200 px-5 py-5 flex flex-wrap items-center justify-between gap-4 bg-stone-50/50">
            <div className="space-y-2">
              <LicensePlate title={auction.title} size="lg" />
              <div className="text-xs text-stone-600">
                <strong className="text-stone-900">{parseLicensePlate(auction.title).province}</strong>
                {' · '}
                <span>{parseLicensePlate(auction.title).tag}</span>
                {auction.description && ` · ${auction.description}`}
              </div>
              <p className="font-mono text-[11px] text-stone-400">Mã phiên: {auction.id}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 border-b border-stone-200">
            <div key={flashKey} className="price-changed border-r border-stone-200 px-5 py-4">
              <div className="text-stone-500">
                {isClosed ? 'Giá trúng đấu giá' : 'Giá hiện tại'}
              </div>
              <div className="num mt-1 text-2xl sm:text-3xl font-semibold text-stone-900">
                {formatPrice(auction.currentPrice)}
              </div>
            </div>
            <div className="px-5 py-4">
              <div className="flex items-center justify-between gap-2 text-stone-500">
                <span>
                  {isPending
                    ? 'Thời lượng cài đặt'
                    : isClosed
                      ? 'Đã kết thúc'
                      : 'Thời gian còn lại'}
                </span>
                {isActive && remainingMs > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDurationDraft(String(Math.max(5, Math.ceil(remainingMs / 1000))));
                      setEditingActiveTimer((v) => !v);
                      setTimerMsg(null);
                    }}
                    className="text-xs underline text-stone-600 hover:text-stone-900"
                  >
                    {editingActiveTimer ? 'đóng' : 'chỉnh giờ'}
                  </button>
                )}
              </div>
              <div
                className={`num mt-1 font-mono text-2xl sm:text-3xl font-semibold ${
                  isClosed
                    ? 'text-stone-400'
                    : isPending
                      ? 'text-amber-700'
                      : endingSoon
                        ? 'text-red-700'
                        : 'text-stone-900'
                }`}
              >
                {isPending
                  ? formatCountdown(auction.durationSeconds * 1000)
                  : isClosed
                    ? '00:00'
                    : remainingMs > 0
                      ? formatCountdown(remainingMs)
                      : 'đang chốt…'}
              </div>
              {isPending && (
                <div className="mt-0.5 text-xs text-amber-700">Chưa bắt đầu đếm ngược</div>
              )}
            </div>
          </div>

          {/* Inline timer adjustment when room is ACTIVE */}
          {isActive && editingActiveTimer && (
            <form
              onSubmit={handleSaveDuration}
              className="border-b border-stone-200 bg-stone-50 px-5 py-3 space-y-2"
            >
              <div className="text-xs font-medium text-stone-700">
                Chỉnh lại thời gian còn lại của phòng (giây):
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min="5"
                  max="604800"
                  value={durationDraft}
                  onChange={(e) => setDurationDraft(e.target.value)}
                  className="num w-28 border border-stone-300 bg-white px-2.5 py-1 text-stone-900 focus:border-stone-900 focus:outline-none"
                />
                {DURATION_PRESETS.map((p) => (
                  <button
                    key={p.seconds}
                    type="button"
                    onClick={() => setDurationDraft(String(p.seconds))}
                    className="border border-stone-300 bg-white px-2 py-1 text-xs hover:border-stone-900"
                  >
                    {p.label}
                  </button>
                ))}
                <button
                  type="submit"
                  disabled={timerBusy}
                  className="border border-stone-900 bg-stone-900 px-3 py-1 text-xs text-white hover:bg-stone-700 disabled:opacity-50"
                >
                  {timerBusy ? 'Đang lưu…' : 'Áp dụng'}
                </button>
              </div>
              {timerMsg && (
                <p className={`text-xs ${timerMsg.ok ? 'text-green-800' : 'text-red-700'}`}>
                  {timerMsg.text}
                </p>
              )}
            </form>
          )}

          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 border-b border-stone-200 px-5 py-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-stone-500">Người dẫn đầu</dt>
              <dd className="mt-0.5 font-medium truncate">
                {auction.highestBidderId ? (
                  <>
                    {auction.highestBidderId}
                    {isLeading && <span className="text-stone-500"> (bạn)</span>}
                  </>
                ) : (
                  <span className="text-stone-400">chưa có</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Bước giá</dt>
              <dd className="num mt-0.5">{formatPrice(auction.minIncrement)}</dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Giá khởi điểm</dt>
              <dd className="num mt-0.5">{formatPrice(auction.startPrice)}</dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Số lượt</dt>
              <dd className="num mt-0.5">{auction.bidCount}</dd>
            </div>
          </dl>

          {/* PENDING Room Control Panel: Edit Duration + Start Auction */}
          {isPending ? (
            <div className="px-5 py-5 space-y-4 bg-amber-50/40">
              <div>
                <h2 className="font-semibold text-stone-900">
                  Cài đặt thời gian & Bắt đầu phiên đấu giá
                </h2>
                <p className="mt-0.5 text-xs text-stone-600">
                  Phiên hiện chưa mở trả giá. Bạn có thể chỉnh thời gian đấu giá cho phòng này, sau đó nhấn <strong>Bắt đầu đấu giá</strong> để chạy đồng hồ.
                </p>
              </div>

              <div className="space-y-2">
                <label className="block text-xs text-stone-600">
                  Thời gian đấu giá (giây)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min="5"
                    max="604800"
                    value={durationDraft}
                    onChange={(e) => setDurationDraft(e.target.value)}
                    className="num w-32 border border-stone-400 bg-white px-3 py-1.5 text-base font-medium text-stone-900 focus:border-stone-900 focus:outline-none"
                  />
                  {DURATION_PRESETS.map((p) => (
                    <button
                      key={p.seconds}
                      type="button"
                      onClick={() => setDurationDraft(String(p.seconds))}
                      className={`border px-2.5 py-1.5 text-xs ${
                        Number(durationDraft) === p.seconds
                          ? 'border-stone-900 bg-stone-900 text-white'
                          : 'border-stone-300 bg-white text-stone-700 hover:border-stone-900'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={timerBusy}
                  onClick={() => void handleStart()}
                  className="border border-green-800 bg-green-800 px-5 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
                >
                  {timerBusy ? 'Đang mở phiên…' : 'Bắt đầu đấu giá ngay'}
                </button>
                <button
                  type="button"
                  disabled={timerBusy}
                  onClick={() => void handleSaveDuration()}
                  className="border border-stone-400 bg-white px-4 py-2 text-sm text-stone-800 hover:border-stone-900 disabled:opacity-50"
                >
                  Lưu thời gian
                </button>
              </div>

              {timerMsg && (
                <p className={`text-xs ${timerMsg.ok ? 'text-green-800' : 'text-red-700'}`}>
                  {timerMsg.text}
                </p>
              )}
            </div>
          ) : isActive ? (
            <div className="px-5 py-4 space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = Number(amount);
                  if (Number.isFinite(v) && v > 0) void submit(v);
                }}
                className="flex items-end gap-2"
              >
                <label className="flex-1">
                  <span className="mb-1 block text-stone-600">
                    Số tiền (tối thiểu <span className="num">{formatPrice(minValidBid)}</span>)
                  </span>
                  <input
                    type="number"
                    step="1000"
                    min={minValidBid}
                    value={amount}
                    onChange={(e) => {
                      amountTouched.current = true;
                      setAmount(e.target.value);
                    }}
                    disabled={!canBid}
                    className="num w-full border border-stone-300 bg-white px-3 py-2 text-lg focus:outline-none focus:border-stone-900 disabled:bg-stone-50"
                  />
                </label>
                <button
                  type="submit"
                  disabled={!canBid}
                  className="border border-stone-900 bg-stone-900 px-6 py-2 text-lg text-white hover:bg-stone-700 disabled:opacity-40"
                >
                  {submitting ? 'Đang gửi…' : 'Đặt giá'}
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-stone-500">Đặt nhanh:</span>
                {steps.map((d) => {
                  const v = roundVnd(auction.currentPrice + d);
                  return (
                    <button
                      key={d}
                      type="button"
                      disabled={!canBid}
                      onClick={() => submit(v)}
                      className="num border border-stone-300 bg-white px-2.5 py-1 hover:border-stone-900 disabled:opacity-40"
                      title={`Đặt ${formatPrice(v)}`}
                    >
                      +{formatPrice(d)} <span className="text-stone-500">({formatPrice(v)})</span>
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-stone-500">
                Đặt với tên <strong className="text-stone-700">{currentUserId}</strong>. Bạn có thể
                đặt nhiều lần, kể cả khi đang dẫn đầu.
              </p>

              {feedback && (
                <p className={feedback.ok ? 'text-green-800' : 'text-red-700'}>{feedback.text}</p>
              )}
            </div>
          ) : (
            <p className="px-5 py-4 text-stone-500">Phiên đã đóng, không nhận thêm lượt đặt giá.</p>
          )}
        </section>

        {/* Bid history */}
        <section className="lg:col-span-5 border border-stone-300 bg-white flex flex-col max-h-[620px]">
          <div className="flex items-baseline justify-between border-b border-stone-200 px-4 py-3">
            <h2 className="font-semibold">Lịch sử đặt giá</h2>
            <span className="text-xs text-stone-500">{bids.length} lượt gần nhất</span>
          </div>
          <div className="flex-1 overflow-y-auto">
            {bids.length === 0 ? (
              <p className="px-4 py-10 text-center text-stone-400">
                {isPending ? 'Phiên chưa bắt đầu.' : 'Chưa có lượt đặt giá nào.'}
              </p>
            ) : (
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-stone-50 text-left text-xs text-stone-500">
                  <tr>
                    <th className="py-2 pl-4 pr-2 font-normal">Giờ</th>
                    <th className="py-2 px-2 font-normal">Người đặt</th>
                    <th className="py-2 px-2 text-right font-normal">Số tiền</th>
                    <th className="py-2 pl-2 pr-4 font-normal">Node</th>
                  </tr>
                </thead>
                <tbody>
                  {bids.map((bid, idx) => {
                    const mine = bid.userId === currentUserId;
                    return (
                      <tr
                        key={bid.id}
                        className={`border-t border-stone-100 ${idx === 0 ? 'row-new' : ''}`}
                      >
                        <td className="num py-1.5 pl-4 pr-2 font-mono text-stone-500">
                          {formatClock(bid.createdAt)}
                        </td>
                        <td className={`py-1.5 px-2 ${mine ? 'font-semibold' : ''}`}>
                          {bid.userId}
                          {mine && <span className="font-normal text-stone-500"> (bạn)</span>}
                        </td>
                        <td
                          className={`num py-1.5 px-2 text-right ${
                            idx === 0 ? 'font-semibold text-stone-900' : 'text-stone-700'
                          }`}
                        >
                          {formatPrice(bid.amount)}
                        </td>
                        <td className={`py-1.5 pl-2 pr-4 font-mono text-xs ${nodeColor(bid.handledByNode)}`}>
                          [{bid.handledByNode}]
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
