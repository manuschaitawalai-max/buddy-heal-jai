import React from 'react';

export function HeaderNurseCloudSvg({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <path
        d="M22 14 L42 14 L45 22 L19 22 Z"
        fill="#FFFFFF"
        stroke="#60B5FF"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M32 15.5 V20.5 M29.5 18 H34.5" stroke="#FF8FB1" strokeWidth="2.2" strokeLinecap="round" />
      <path
        d="M18 46 C11 46 8 40 11 34 C10 27 16 22 23 23 C26 19 38 19 41 23 C48 22 54 27 53 34 C56 40 53 46 46 46 Z"
        fill="#FFFFFF"
        stroke="#60B5FF"
        strokeWidth="2.2"
      />
      <circle cx="26" cy="34" r="2.2" fill="#353244" />
      <circle cx="38" cy="34" r="2.2" fill="#353244" />
      <circle cx="21.5" cy="37.5" r="2.6" fill="#FFB6C9" opacity="0.75" />
      <circle cx="42.5" cy="37.5" r="2.6" fill="#FFB6C9" opacity="0.75" />
      <path d="M29 37 Q32 40.5 35 37" fill="none" stroke="#353244" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function HeroNurseCloudSvg({
  expression = 'happy',
  className = 'w-40 h-40 sm:w-48 sm:h-48',
}: {
  expression?: 'happy' | 'cheerful' | 'hug';
  className?: string;
}) {
  return (
    <svg viewBox="0 0 200 200" className={className} aria-hidden="true">
      <circle cx="100" cy="108" r="74" fill="#E0F4FF" opacity="0.55" />
      <path
        d="M36 66 C36 60 44 60 44 66 C44 60 52 60 52 66 C52 73 44 78 44 78 C44 78 36 73 36 66 Z"
        fill="#FF8FB1"
        opacity="0.85"
      />
      <path
        d="M152 54 C152 49 158 49 158 54 C158 49 164 49 164 54 C164 60 158 64 158 64 C158 64 152 60 152 54 Z"
        fill="#5CC9A7"
        opacity="0.85"
      />
      <path
        d="M68 48 L132 48 L140 70 L60 70 Z"
        fill="#FFFFFF"
        stroke="#60B5FF"
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      <rect x="96" y="53" width="8" height="13" rx="2" fill="#FF8FB1" />
      <rect x="93.5" y="55.5" width="13" height="8" rx="2" fill="#FF8FB1" />
      <path
        d="M52 146 C32 146 24 128 33 111 C28 91 45 73 66 75 C76 62 124 62 134 75 C155 73 172 91 167 111 C176 128 168 146 148 146 Z"
        fill="#FFFFFF"
        stroke="#60B5FF"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path d="M44 118 Q30 112 35 102" fill="none" stroke="#60B5FF" strokeWidth="4" strokeLinecap="round" />
      <path d="M156 118 Q170 112 165 102" fill="none" stroke="#60B5FF" strokeWidth="4" strokeLinecap="round" />

      {expression === 'cheerful' ? (
        <g>
          <path d="M73 108 Q80 100 87 108" fill="none" stroke="#353244" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M113 108 Q120 100 127 108" fill="none" stroke="#353244" strokeWidth="3.5" strokeLinecap="round" />
          <ellipse cx="65" cy="117" rx="9" ry="5.5" fill="#FF8FB1" opacity="0.75" />
          <ellipse cx="135" cy="117" rx="9" ry="5.5" fill="#FF8FB1" opacity="0.75" />
          <path d="M88 115 Q100 130 112 115 Z" fill="#FF8FB1" />
          <path d="M90 115 Q100 129 110 115" fill="none" stroke="#353244" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      ) : expression === 'hug' ? (
        <g>
          <path d="M74 107 Q80 102 86 107" fill="none" stroke="#353244" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M114 107 Q120 102 126 107" fill="none" stroke="#353244" strokeWidth="3.5" strokeLinecap="round" />
          <ellipse cx="66" cy="117" rx="9" ry="5.5" fill="#FF8FB1" opacity="0.75" />
          <ellipse cx="134" cy="117" rx="9" ry="5.5" fill="#FF8FB1" opacity="0.75" />
          <path d="M91 117 Q100 125 109 117" fill="none" stroke="#353244" strokeWidth="3.5" strokeLinecap="round" />
          <path
            d="M100 82 C100 76 108 76 108 82 C108 76 116 76 116 82 C116 89 108 94 108 94 C108 94 100 89 100 82 Z"
            fill="#FF8FB1"
          />
        </g>
      ) : (
        <g>
          <circle cx="80" cy="108" r="6" fill="#353244" />
          <circle cx="82" cy="106" r="2" fill="#FFFFFF" />
          <circle cx="120" cy="108" r="6" fill="#353244" />
          <circle cx="122" cy="106" r="2" fill="#FFFFFF" />
          <ellipse cx="66" cy="118" rx="8" ry="5" fill="#FF8FB1" opacity="0.55" />
          <ellipse cx="134" cy="118" rx="8" ry="5" fill="#FF8FB1" opacity="0.55" />
          <path d="M90 116 Q100 127 110 116" fill="none" stroke="#353244" strokeWidth="4" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}
