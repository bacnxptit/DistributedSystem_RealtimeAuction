export type AuctionStatus = 'PENDING' | 'ACTIVE' | 'CLOSED';

export interface AuctionDTO {
  id: string;
  title: string;
  description: string;
  startPrice: number;
  minIncrement: number;
  currentPrice: number;
  highestBidderId: string | null;
  winnerId: string | null;
  bidCount: number;
  status: AuctionStatus;
  durationSeconds: number;
  endTime: number | null; // epoch ms when ACTIVE/CLOSED, null when PENDING
  createdAt: number; // epoch ms
}

export interface BidDTO {
  id: string;
  auctionId: string;
  userId: string;
  amount: number;
  handledByNode: string;
  createdAt: number; // epoch ms
}

export interface BidEventPayload {
  bidId: string;
  auctionId: string;
  userId: string;
  amount: number;
  currentPrice: number;
  highestBidderId: string;
  bidCount: number;
  version: number;
  endTime: number;
  extended: boolean;
  timestamp: number;
  handledByNode: string;
  nodeStats?: Record<string, number>;
}

export interface AuctionClosedPayload {
  auctionId: string;
  winnerId: string | null;
  finalPrice: number;
  bidCount: number;
  closedByWorker: string;
  closedAt: number;
}
