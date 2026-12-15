import React from 'react';
import { Auction } from '../types';
import { formatCountdown, formatPrice } from '../utils/format';
import { parseLicensePlate } from '../utils/plate';
import { LicensePlate } from './LicensePlate';

interface AuctionRowProps {
  auction: Auction;
  nowMs: number;
  currentUserId: string;
  onSelect: (auctionId: string) => void;
}

/** One row in the license plate table. */
export const AuctionCard: React.FC<AuctionRowProps> = ({
  auction,
  nowMs,
  currentUserId,
  onSelect,
}) => {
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
    <tr
      onClick={() => onSelect(auction.id)}
      className={`cursor-pointer border-b border-stone-200 hover:bg-stone-50 ${
        isClosed ? 'text-stone-500' : ''
      }`}
    >
      <td className="py-2.5 pl-4 pr-3 whitespace-nowrap">
        <LicensePlate title={auction.title} size="sm" />
      </td>
      <td className="py-2.5 px-3 text-stone-700 whitespace-nowrap">
        <div>{parsed.province}</div>
        <div className="text-xs text-stone-500">{parsed.tag}</div>
      </td>
      <td className="py-2.5 px-3 text-right num font-semibold text-stone-900 whitespace-nowrap">
        {formatPrice(auction.currentPrice)}
      </td>
      <td className="py-2.5 px-3 text-right num">{auction.bidCount}</td>
      <td className="py-2.5 px-3 whitespace-nowrap">
        {leader ? (
          <span className={isMe ? 'font-semibold text-stone-900' : ''}>
            {leader}
            {isMe ? ' (bạn)' : ''}
          </span>
        ) : (
          <span className="text-stone-400">—</span>
        )}
      </td>
      <td
        className={`py-2.5 px-3 text-right font-mono num whitespace-nowrap ${
          isPending ? 'text-amber-700' : endingSoon ? 'text-red-700 font-semibold' : ''
        }`}
      >
        {isClosed
          ? '—'
          : isPending
            ? formatCountdown(auction.durationSeconds * 1000)
            : remainingMs > 0
              ? formatCountdown(remainingMs)
              : 'đang chốt'}
      </td>
      <td className="py-2.5 pl-3 pr-4 whitespace-nowrap">
        {isClosed ? (
          <span className="text-stone-500">Đã kết thúc</span>
        ) : isPending ? (
          <span className="text-amber-700">Chờ bắt đầu</span>
        ) : endingSoon ? (
          <span className="text-red-700">Sắp hết giờ</span>
        ) : (
          <span className="text-green-800">Đang mở</span>
        )}
      </td>
    </tr>
  );
};
