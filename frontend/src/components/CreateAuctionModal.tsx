import React, { useState } from 'react';
import { CreateAuctionPayload } from '../services/api';
import { parseLicensePlate } from '../utils/plate';
import { LicensePlate } from './LicensePlate';

interface CreateAuctionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (payload: CreateAuctionPayload) => Promise<void>;
}

const PRESETS = [
  { label: '30 giây', seconds: 30 },
  { label: '1 phút', seconds: 60 },
  { label: '5 phút', seconds: 300 },
  { label: '15 phút', seconds: 900 },
];

const QUICK_PLATES = ['30K-888.88', '51L-999.99', '43A-686.86', '15K-567.89', '65A-777.77'];

const inputClass =
  'w-full border border-stone-300 bg-white px-2.5 py-1.5 text-stone-900 focus:outline-none focus:border-stone-900';

export const CreateAuctionModal: React.FC<CreateAuctionModalProps> = ({
  isOpen,
  onClose,
  onCreate,
}) => {
  const [plateNumber, setPlateNumber] = useState('30K-888.88');
  const [description, setDescription] = useState('Biển số xe con không kinh doanh (nền trắng)');
  const [startPrice, setStartPrice] = useState('40000000');
  const [minIncrement, setMinIncrement] = useState('5000000');
  const [durationSeconds, setDurationSeconds] = useState('60');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const parsed = parseLicensePlate(plateNumber);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onCreate({
        title: parsed.isPlate ? parsed.formatted : plateNumber.trim().toUpperCase(),
        description: description.trim(),
        startPrice: Number(startPrice),
        minIncrement: Number(minIncrement),
        durationSeconds: Number(durationSeconds),
      });
      onClose();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message || 'Không tạo được phiên đấu giá biển số';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div className="w-full max-w-md border border-stone-300 bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3">
          <h2 className="serif text-lg font-semibold">Đăng ký biển số ô tô đấu giá</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-stone-500 hover:text-stone-900 text-xl leading-none"
            aria-label="Đóng"
          >
            ×
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4 px-5 py-4">
          {error && (
            <p className="border-l-2 border-red-700 bg-red-50 px-3 py-2 text-red-800">
              {error}
            </p>
          )}

          {/* Live Plate Preview */}
          <div className="border border-stone-200 bg-stone-50 py-3 px-4 flex flex-col items-center gap-1.5">
            <LicensePlate title={plateNumber || '30K-888.88'} size="md" />
            <div className="text-xs text-stone-500">
              {parsed.province} · <span className="text-stone-700 font-medium">{parsed.tag}</span>
            </div>
          </div>

          <div>
            <label className="block">
              <span className="mb-1 block text-stone-600">Biển số ô tô (vd: 30K-888.88)</span>
              <input
                required
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
                placeholder="30K-888.88"
                className={`${inputClass} font-mono uppercase`}
              />
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-stone-400">Gợi ý:</span>
              {QUICK_PLATES.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlateNumber(p)}
                  className="font-mono underline text-stone-600 hover:text-stone-900"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <label className="block">
            <span className="mb-1 block text-stone-600">Ghi chú loại xe / mô tả</span>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={inputClass}
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-stone-600">Giá khởi điểm (VND)</span>
              <input
                type="number"
                required
                min="0"
                step="1000000"
                value={startPrice}
                onChange={(e) => setStartPrice(e.target.value)}
                className={`${inputClass} num`}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-stone-600">Bước giá (VND)</span>
              <input
                type="number"
                required
                min="100000"
                step="100000"
                value={minIncrement}
                onChange={(e) => setMinIncrement(e.target.value)}
                className={`${inputClass} num`}
              />
            </label>
          </div>

          <div>
            <span className="mb-1 block text-stone-600">Thời lượng phiên (giây)</span>
            <div className="flex items-center gap-2">
              <input
                type="number"
                required
                min="5"
                max="604800"
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(e.target.value)}
                className={`${inputClass} num w-28`}
              />
              {PRESETS.map((p) => (
                <button
                  key={p.seconds}
                  type="button"
                  onClick={() => setDurationSeconds(String(p.seconds))}
                  className={`text-xs underline ${
                    Number(durationSeconds) === p.seconds
                      ? 'text-stone-900 font-semibold'
                      : 'text-stone-500 hover:text-stone-900'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-stone-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="border border-stone-300 px-4 py-1.5 hover:bg-stone-100"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="border border-stone-900 bg-stone-900 px-4 py-1.5 text-white hover:bg-stone-700 disabled:opacity-50"
            >
              {submitting ? 'Đang mở…' : 'Mở phiên đấu giá'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
