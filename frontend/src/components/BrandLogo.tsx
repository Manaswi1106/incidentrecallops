import React from 'react';

interface BrandLogoProps {
  light?: boolean;
  className?: string;
}

/**
 * Original RecallOps AI geometric mark (layered memory rings + lightning spark)
 * paired with crisp wordmark. No proprietary third-party logos.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({ light = false, className = '' }) => {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width="28"
        height="28"
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="1.5"
          y="1.5"
          width="25"
          height="25"
          rx="7.5"
          fill={light ? 'rgba(255,255,255,0.16)' : '#6d55bd'}
          stroke={light ? 'rgba(255,255,255,0.4)' : '#4a3e8a'}
          strokeWidth="1.2"
        />
        <path
          d="M8.5 14C8.5 10.9624 10.9624 8.5 14 8.5C16.28 8.5 18.236 9.887 19.07 11.86"
          stroke={light ? '#ffffff' : '#ffffff'}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M19.5 14C19.5 17.0376 17.0376 19.5 14 19.5C11.72 19.5 9.764 18.113 8.93 16.14"
          stroke={light ? '#ffc387' : '#ffc387'}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="14" cy="14" r="2.2" fill="#ffffff" />
      </svg>
      <span
        className={`text-[1.125rem] font-semibold tracking-tight ${
          light ? 'text-white' : 'text-[#100f12]'
        }`}
      >
        RecallOps <span className={light ? 'text-[#d9cffa]' : 'text-[#6d55bd]'}>AI</span>
      </span>
    </span>
  );
};
