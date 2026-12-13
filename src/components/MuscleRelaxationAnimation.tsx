interface MuscleRelaxationAnimationProps {
  setIndex: number;
  stepIdx: number;
  running: boolean;
  timerSec: number;
}

export function MuscleRelaxationAnimation({
  setIndex,
  stepIdx,
  running,
  timerSec,
}: MuscleRelaxationAnimationProps) {
  // Determine animated sub-phase during 15s timer (alternating hold/active vs release every ~5s, or idle gentle breathing)
  const isHoldPhase = running
    ? timerSec > 10 || (timerSec <= 5 && timerSec > 0)
    : false;
  const isReleasePhase = running && timerSec <= 10 && timerSec > 5;

  // Posture flags
  const isFists = setIndex === 0 && stepIdx === 0;
  const isShrug = setIndex === 0 && stepIdx === 1;
  const isBrow = setIndex === 0 && stepIdx === 2;
  const isChestBreath = setIndex === 0 && stepIdx === 3;
  const isTiltRight = setIndex === 1 && stepIdx === 0;
  const isTiltLeft = setIndex === 1 && stepIdx === 1;
  const isShoulderRoll = setIndex === 1 && stepIdx === 2;
  const isBellyBreath = setIndex === 1 && stepIdx === 3;

  const phaseBadgeText = !running
    ? '▶ กด “จับเวลา 15 วิ” เพื่อทำตามภาพเคลื่อนไหว'
    : isReleasePhase
      ? '🟢 ผ่อนคลายออกช้า ๆ หายใจออกยาว...'
      : isChestBreath || isBellyBreath
        ? isHoldPhase
          ? '🔵 หายใจเข้าลึก ๆ ช้า ๆ...'
          : '🟢 หายใจออกผ่อนคลาย...'
        : isShoulderRoll
          ? '🔄 หมุนหัวไหล่ไปด้านหลังช้า ๆ...'
          : '🟠 ทำท่าค้างไว้เบา ๆ ไม่ต้องเกร็งแรง...';

  const headTransform = isTiltRight
    ? isHoldPhase
      ? 'rotate(16deg) translate(6px, 2px)'
      : 'rotate(5deg)'
    : isTiltLeft
      ? isHoldPhase
        ? 'rotate(-16deg) translate(-6px, 2px)'
        : 'rotate(-5deg)'
      : 'rotate(0deg)';

  const shoulderYOffset = isShrug
    ? isHoldPhase
      ? '-12px'
      : '2px'
    : isShoulderRoll
      ? isHoldPhase
        ? '-7px'
        : '3px'
      : '0px';

  const handLiftY = isFists ? (isHoldPhase ? '-16px' : '-6px') : '0px';
  const chestScale = (isChestBreath || isBellyBreath) && isHoldPhase ? 1.07 : 1;

  return (
    <div className="mx-auto max-w-sm rounded-3xl bg-white/95 border border-emerald-200 p-4 shadow-sm space-y-2.5">
      <div className="flex items-center justify-center">
        <span
          className={`text-xs font-display font-bold px-3 py-1 rounded-full border transition-colors ${
            !running
              ? 'bg-slate-50 text-ink-muted border-slate-200'
              : isReleasePhase
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-amber-50 text-amber-900 border-amber-200'
          }`}
        >
          {phaseBadgeText}
        </span>
      </div>

      <div className="relative flex items-center justify-center bg-gradient-to-b from-[#EAF8FF] via-[#F2FBF7] to-[#FFF8EE] rounded-2xl border border-emerald-100 py-3 px-2 overflow-hidden">
        <svg
          viewBox="0 0 240 190"
          className="w-56 h-44 select-none"
          role="img"
          aria-label="ภาพเคลื่อนไหวสาธิตการคลายกล้ามเนื้อ"
        >
          {/* Soft calm halo behind character */}
          <circle
            cx="120"
            cy="95"
            r={running && isHoldPhase ? 74 : 66}
            fill="#D8F3EC"
            opacity="0.55"
            className="transition-all duration-700 ease-in-out"
          />

          {/* Breathing / Belly Expansion Waves */}
          {(isChestBreath || isBellyBreath) && (
            <>
              <circle
                cx="120"
                cy={isBellyBreath ? 142 : 122}
                r={isHoldPhase ? 36 : 22}
                fill="none"
                stroke="#60B5FF"
                strokeWidth="2.5"
                strokeDasharray="5 4"
                opacity={running ? 0.7 : 0.35}
                className="transition-all duration-700 ease-in-out"
              />
              <circle
                cx="120"
                cy={isBellyBreath ? 142 : 122}
                r={isHoldPhase ? 46 : 28}
                fill="none"
                stroke="#5CC9A7"
                strokeWidth="2"
                opacity={running ? 0.45 : 0.2}
                className="transition-all duration-700 ease-in-out"
              />
            </>
          )}

          {/* Shoulders & Torso */}
          <g
            style={{
              transform: `translateY(${shoulderYOffset}) scale(${chestScale})`,
              transformOrigin: '120px 130px',
            }}
            className="transition-transform duration-700 ease-in-out"
          >
            {/* Torso / Scrubs pastel top */}
            <path
              d="M72 175 C72 132 88 118 120 118 C152 118 168 132 168 175 Z"
              fill="#8AD0F8"
              stroke="#5BA8DB"
              strokeWidth="2.5"
            />
            {/* Collar */}
            <path
              d="M104 119 L120 135 L136 119"
              fill="#FFFFFF"
              stroke="#5BA8DB"
              strokeWidth="2"
              strokeLinejoin="round"
            />

            {/* Shoulder Shrug Arrows */}
            {isShrug && (
              <g className="transition-opacity duration-500">
                <path
                  d={isHoldPhase ? 'M65 130 L65 104 M60 110 L65 104 L70 110' : 'M65 104 L65 130 M60 124 L65 130 L70 124'}
                  stroke={isHoldPhase ? '#F59E0B' : '#10B981'}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
                <path
                  d={isHoldPhase ? 'M175 130 L175 104 M170 110 L175 104 L180 110' : 'M175 104 L175 130 M170 124 L175 130 L180 124'}
                  stroke={isHoldPhase ? '#F59E0B' : '#10B981'}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </g>
            )}

            {/* Shoulder Roll Circular Arrows */}
            {isShoulderRoll && (
              <g>
                <path
                  d="M54 128 A 14 14 0 1 1 68 142"
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <polygon points="68,142 62,137 64,146" fill="#0284C7" />
                <path
                  d="M186 128 A 14 14 0 1 0 172 142"
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <polygon points="172,142 178,137 176,146" fill="#0284C7" />
              </g>
            )}

            {/* Hands for Fists (Set 0 Step 0) or Belly Breathing (Set 1 Step 3) */}
            {isFists && (
              <g
                style={{ transform: `translateY(${handLiftY})` }}
                className="transition-transform duration-700 ease-in-out"
              >
                {/* Left & Right arms raising */}
                <path
                  d="M78 144 Q58 138 56 120"
                  fill="none"
                  stroke="#FFE2C8"
                  strokeWidth="12"
                  strokeLinecap="round"
                />
                <path
                  d="M162 144 Q182 138 184 120"
                  fill="none"
                  stroke="#FFE2C8"
                  strokeWidth="12"
                  strokeLinecap="round"
                />
                {isHoldPhase ? (
                  <>
                    {/* Clenched fists with gentle glow */}
                    <circle cx="56" cy="116" r="12" fill="#FDE0C6" stroke="#F59E0B" strokeWidth="2.5" />
                    <path d="M50 116 L62 116" stroke="#D97706" strokeWidth="2" strokeLinecap="round" />
                    <circle cx="184" cy="116" r="12" fill="#FDE0C6" stroke="#F59E0B" strokeWidth="2.5" />
                    <path d="M178 116 L190 116" stroke="#D97706" strokeWidth="2" strokeLinecap="round" />
                  </>
                ) : (
                  <>
                    {/* Open relaxed palms with fingers */}
                    <circle cx="56" cy="116" r="12" fill="#FFE7D1" stroke="#10B981" strokeWidth="2" />
                    <path d="M47 107 L44 98 M53 104 L52 95 M59 104 L60 95 M65 107 L68 99" stroke="#FFE7D1" strokeWidth="3.5" strokeLinecap="round" />
                    <circle cx="184" cy="116" r="12" fill="#FFE7D1" stroke="#10B981" strokeWidth="2" />
                    <path d="M175 107 L172 99 M181 104 L180 95 M187 104 L188 95 M193 107 L196 98" stroke="#FFE7D1" strokeWidth="3.5" strokeLinecap="round" />
                  </>
                )}
              </g>
            )}

            {isBellyBreath && (
              <g>
                {/* Arms resting on abdomen */}
                <path d="M78 138 Q88 158 109 156" fill="none" stroke="#FFE2C8" strokeWidth="10" strokeLinecap="round" />
                <path d="M162 138 Q152 158 131 156" fill="none" stroke="#FFE2C8" strokeWidth="10" strokeLinecap="round" />
                <ellipse
                  cx="120"
                  cy="154"
                  rx={isHoldPhase ? 22 : 16}
                  ry={isHoldPhase ? 12 : 9}
                  fill="#B7F0DC"
                  stroke="#10B981"
                  strokeWidth="2"
                  className="transition-all duration-700 ease-in-out"
                />
              </g>
            )}
          </g>

          {/* Neck */}
          <rect x="111" y="102" width="18" height="22" rx="8" fill="#FCD9BD" />

          {/* Head & Face (tilts for neck stretch steps) */}
          <g
            style={{
              transform: headTransform,
              transformOrigin: '120px 104px',
            }}
            className="transition-transform duration-700 ease-in-out"
          >
            {/* Hair back */}
            <circle cx="120" cy="64" r="37" fill="#4A3F55" />
            {/* Nurse Cap */}
            <path d="M98 34 L104 20 L136 20 L142 34 Z" fill="#FFFFFF" stroke="#BAE6FD" strokeWidth="2" />
            <path d="M117 24 V31 M113.5 27.5 H120.5" stroke="#FF7AA2" strokeWidth="2.5" strokeLinecap="round" />

            {/* Face */}
            <circle cx="120" cy="69" r="31" fill="#FFE6D0" />
            {/* Bangs */}
            <path
              d="M90 62 Q104 42 120 48 Q136 42 150 62 Q136 49 120 53 Q104 49 90 62 Z"
              fill="#4A3F55"
            />
            {/* Cheeks */}
            <circle cx="101" cy="77" r="5" fill="#FFABC4" opacity="0.55" />
            <circle cx="139" cy="77" r="5" fill="#FFABC4" opacity="0.55" />

            {/* Eyebrows (furrow in Set 0 Step 2) */}
            {isBrow && isHoldPhase ? (
              <>
                <path d="M101 60 L114 65" stroke="#4A3F55" strokeWidth="2.8" strokeLinecap="round" />
                <path d="M139 60 L126 65" stroke="#4A3F55" strokeWidth="2.8" strokeLinecap="round" />
                <path d="M118 56 V62 M122 56 V62" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" />
              </>
            ) : (
              <>
                <path d="M101 60 Q107 57 113 60" stroke="#4A3F55" strokeWidth="2.3" strokeLinecap="round" fill="none" />
                <path d="M127 60 Q133 57 139 60" stroke="#4A3F55" strokeWidth="2.3" strokeLinecap="round" fill="none" />
              </>
            )}

            {/* Eyes */}
            {running && isReleasePhase ? (
              <>
                <path d="M102 68 Q107 72 112 68" stroke="#334155" strokeWidth="2.3" strokeLinecap="round" fill="none" />
                <path d="M128 68 Q133 72 138 68" stroke="#334155" strokeWidth="2.3" strokeLinecap="round" fill="none" />
              </>
            ) : (
              <>
                <circle cx="107" cy="69" r="3.4" fill="#334155" />
                <circle cx="133" cy="69" r="3.4" fill="#334155" />
              </>
            )}

            {/* Gentle smile */}
            <path
              d={isBrow && isHoldPhase ? 'M113 83 H127' : 'M112 81 Q120 88 128 81'}
              stroke="#E1708F"
              strokeWidth="2.4"
              strokeLinecap="round"
              fill="none"
            />
          </g>

          {/* Neck tilt curved motion guide */}
          {isTiltRight && (
            <path
              d="M148 38 Q170 48 168 72"
              fill="none"
              stroke="#0EA5E9"
              strokeWidth="2.5"
              strokeDasharray="4 3"
              strokeLinecap="round"
            />
          )}
          {isTiltLeft && (
            <path
              d="M92 38 Q70 48 72 72"
              fill="none"
              stroke="#0EA5E9"
              strokeWidth="2.5"
              strokeDasharray="4 3"
              strokeLinecap="round"
            />
          )}
        </svg>
      </div>
    </div>
  );
}
