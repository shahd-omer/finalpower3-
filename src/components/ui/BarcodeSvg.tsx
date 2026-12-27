import React, { useMemo } from 'react';
import { encodeCode128B } from '@/src/lib/barcode';

export function BarcodeSvg({
  value,
  height = 40,
  showText = true,
  className = '',
}: {
  value: string;
  height?: number;
  showText?: boolean;
  className?: string;
}) {
  const { bars, totalWidth } = useMemo(() => encodeCode128B(value), [value]);
  return (
    <div className={`inline-flex flex-col items-center ${className}`}>
      <svg
        viewBox={`0 0 ${totalWidth} ${height}`}
        className="w-full max-w-[200px]"
        style={{ height }}
        preserveAspectRatio="none"
        role="img"
        aria-label={value}
      >
        <rect x={0} y={0} width={totalWidth} height={height} fill="#FFFFFF" />
        {bars.map((b, i) => (
          <rect key={i} x={b.x} y={0} width={b.width} height={height} fill="#000000" />
        ))}
      </svg>
      {showText && <span className="mt-0.5 font-mono text-[10px] tracking-wider text-[#16202A]">{value}</span>}
    </div>
  );
}
