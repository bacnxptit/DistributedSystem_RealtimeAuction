import React from 'react';
import { parseLicensePlate } from '../utils/plate';

interface LicensePlateProps {
  title: string;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Renders a realistic Vietnamese white car license plate (biển số xe ô tô nền trắng chữ đen).
 */
export const LicensePlate: React.FC<LicensePlateProps> = ({ title, size = 'md' }) => {
  const parsed = parseLicensePlate(title);

  if (!parsed.isPlate) {
    return (
      <span className="font-semibold text-stone-900">
        {title}
      </span>
    );
  }

  if (size === 'sm') {
    return (
      <span className="inline-flex items-center border-[1.5px] border-stone-900 bg-white px-2 py-0.5 font-mono text-[13px] font-bold tracking-wider text-stone-950 shadow-[inset_0_0_0_1px_#ffffff,inset_0_0_0_2px_#e7e5e4]">
        {parsed.prefix}-{parsed.numberPart}
      </span>
    );
  }

  if (size === 'lg') {
    return (
      <div className="inline-flex flex-col items-center justify-center rounded border-[3px] border-stone-950 bg-white px-6 py-3 shadow-sm ring-1 ring-stone-300">
        <div className="flex items-center gap-3 font-mono text-3xl sm:text-4xl font-extrabold tracking-[0.12em] text-stone-950 leading-none">
          <span>{parsed.prefix}</span>
          <span className="text-stone-400 font-normal">-</span>
          <span>{parsed.numberPart}</span>
        </div>
      </div>
    );
  }

  // md (card size)
  return (
    <div className="inline-flex items-center justify-center rounded-[3px] border-[2px] border-stone-950 bg-white px-4 py-2 shadow-sm">
      <span className="font-mono text-xl font-extrabold tracking-[0.1em] text-stone-950 leading-none">
        {parsed.prefix} - {parsed.numberPart}
      </span>
    </div>
  );
};
