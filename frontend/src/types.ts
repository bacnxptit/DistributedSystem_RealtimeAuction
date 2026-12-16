export type AuctionStatus = 'PENDING' | 'ACTIVE' | 'CLOSED';

export interface Auction {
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
  endTime: number | null;
  createdAt: number;
  closedByWorker?: string;
}

export interface Bid {
  id: string;
  auctionId: string;
  userId: string;
  amount: number;
  handledByNode: string;
  createdAt: number;
}

export interface BidUpdatedEvent {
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

export interface AuctionListUpdatedEvent {
  auctionId: string;
  currentPrice: number;
  highestBidderId: string;
  bidCount: number;
  endTime: number;
  extended: boolean;
  handledByNode: string;
  timestamp: number;
}

export interface AuctionClosedEvent {
  auctionId: string;
  winnerId: string | null;
  finalPrice: number;
  bidCount: number;
  closedByWorker: string;
  closedAt: number;
}

export interface ClusterLogItem {
  id: string;
  time: number;
  type: 'info' | 'bid' | 'sniping' | 'closed' | 'failover';
  message: string;
  node?: string;
}
