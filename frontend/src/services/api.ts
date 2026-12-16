import axios from 'axios';
import { Auction, Bid, BidUpdatedEvent } from '../types';
import { generateBidId } from '../utils/format';

export const apiClient = axios.create({
  baseURL: '/api',
  timeout: 10000,
});

export interface AuctionsResponse {
  auctions: Auction[];
  serverTime: number;
  handledByNode: string;
}

export interface AuctionDetailResponse {
  auction: Auction;
  bids: Bid[];
  nodeStats?: Record<string, number>;
  serverTime: number;
  handledByNode: string;
}

export interface CreateAuctionPayload {
  title: string;
  description?: string;
  startPrice: number;
  minIncrement: number;
  durationSeconds: number;
  autoStart?: boolean;
}

export interface CreateAuctionResponse {
  auction: Auction;
  serverTime: number;
  handledByNode: string;
}

export interface PlaceBidResponse {
  status: string;
  bid: BidUpdatedEvent;
  serverTime: number;
  handledByNode: string;
}

export interface ClusterStatusResponse {
  appNodes: string[];
  appNodeCount: number;
  workers: string[];
  workerCount: number;
  serverTime: number;
  handledByNode: string;
}

export async function fetchClusterStatus(): Promise<ClusterStatusResponse> {
  const { data } = await apiClient.get<ClusterStatusResponse>('/cluster/status');
  return data;
}

export async function fetchAuctions(): Promise<AuctionsResponse> {
  const { data } = await apiClient.get<AuctionsResponse>('/auctions');
  return data;
}

export async function fetchAuctionDetail(
  auctionId: string
): Promise<AuctionDetailResponse> {
  const { data } = await apiClient.get<AuctionDetailResponse>(
    `/auctions/${auctionId}`
  );
  return data;
}

export async function createAuction(
  payload: CreateAuctionPayload
): Promise<CreateAuctionResponse> {
  const { data } = await apiClient.post<CreateAuctionResponse>(
    '/auctions',
    payload
  );
  return data;
}

export async function startAuctionApi(
  auctionId: string,
  durationSeconds?: number
): Promise<CreateAuctionResponse> {
  const { data } = await apiClient.post<CreateAuctionResponse>(
    `/auctions/${auctionId}/start`,
    durationSeconds !== undefined ? { durationSeconds } : {}
  );
  return data;
}

export async function updateAuctionDurationApi(
  auctionId: string,
  durationSeconds: number
): Promise<CreateAuctionResponse> {
  const { data } = await apiClient.patch<CreateAuctionResponse>(
    `/auctions/${auctionId}/duration`,
    { durationSeconds }
  );
  return data;
}

export async function placeBidApi(
  auctionId: string,
  userId: string,
  amount: number
): Promise<PlaceBidResponse> {
  const { data } = await apiClient.post<PlaceBidResponse>(
    `/auctions/${auctionId}/bids`,
    {
      userId,
      amount,
      bidId: generateBidId(),
    }
  );
  return data;
}
