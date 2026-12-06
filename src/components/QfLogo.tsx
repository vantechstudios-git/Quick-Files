import React, { useId } from 'react';

interface QfLogoProps {
  size?: number;
  useDynamicAccent?: boolean;
  className?: string;
}

export const QfLogo: React.FC<QfLogoProps> = ({
  size = 24,
  useDynamicAccent = true,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const strokeColor = useDynamicAccent ? 'var(--qf-accent-primary, #a855f7)' : '#a1a1aa';
  const textLight = useDynamicAccent
    ? 'color-mix(in srgb, var(--qf-accent-primary, #a855f7) 32%, #ffffff)'
    : '#f4f4f5';
  const textMain = useDynamicAccent ? 'var(--qf-accent-primary, #a855f7)' : '#a1a1aa';

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      style={{ width: size, height: size }}
      aria-label="Quick Files Logo"
    >
      <svg
        viewBox="0 0 256 256"
        className="w-full h-full"
        style={{
          filter: useDynamicAccent
            ? 'drop-shadow(0 0 4px color-mix(in srgb, var(--qf-accent-primary, #9333ea) 45%, transparent))'
            : 'drop-shadow(0 1px 3px rgba(0,0,0,0.4))',
        }}
        fill="none"
      >
        <defs>
          <linearGradient id={`qf-bg-${uid}`} x1="24" y1="38" x2="232" y2="220" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#140f22" />
            <stop offset="55%" stopColor="#0b0912" />
            <stop offset="100%" stopColor="#06050a" />
          </linearGradient>
          <linearGradient id={`qf-txt-${uid}`} x1="128" y1="100" x2="128" y2="184" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={textLight} />
            <stop offset="100%" stopColor={textMain} />
          </linearGradient>
        </defs>

        <path
          d="M18 64C18 49.6406 29.6406 38 44 38H92C98.9 38 105.5 40.7 110.4 45.6L123.6 58.8C125.9 61.1 129 62.4 132.2 62.4H212C226.359 62.4 238 74.0406 238 88.4V194C238 208.359 226.359 220 212 220H44C29.6406 220 18 208.359 18 194V64Z"
          fill={`url(#qf-bg-${uid})`}
          stroke={strokeColor}
          strokeWidth="12"
          strokeLinejoin="round"
        />

        <path
          d="M28 84H228"
          stroke={strokeColor}
          strokeOpacity="0.28"
          strokeWidth="4"
          strokeLinecap="round"
        />

        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M90 106C70.1177 106 54 122.118 54 142C54 161.882 70.1177 178 90 178C97.8 178 105 175.5 110.9 171.3L118.4 178.8C121.6 182 126.8 182 130 178.8C133.2 175.6 133.2 170.4 130 167.2L122.3 159.5C124.7 154.2 126 148.3 126 142C126 122.118 109.882 106 90 106ZM90 122.5C100.77 122.5 109.5 131.23 109.5 142C109.5 152.77 100.77 161.5 90 161.5C79.2304 161.5 70.5 152.77 70.5 142C70.5 131.23 79.2304 122.5 90 122.5Z"
          fill={`url(#qf-txt-${uid})`}
        />
        <rect x="145" y="106" width="17" height="72" rx="8.5" fill={`url(#qf-txt-${uid})`} />
        <rect x="145" y="106" width="53" height="16.5" rx="8.25" fill={`url(#qf-txt-${uid})`} />
        <rect x="145" y="134" width="43" height="15.5" rx="7.75" fill={`url(#qf-txt-${uid})`} />
      </svg>
    </div>
  );
};
