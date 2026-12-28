import { useId } from "react";

export function MarginConstellations() {
  const rawId = useId();
  const safeId = rawId.replace(/:/g, "");
  const astrolabeId = `astrolabe-wash-${safeId}`;
  const nexusId = `nexus-wash-${safeId}`;

  return (
    <div data-sprite-slot="backdrop" className="entry-constellations" aria-hidden="true">
      <svg
        style={{ width: "100%", height: "100%", display: "block" }}
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={astrolabeId} cx="8%" cy="10%" r="42%">
            <stop offset="0%" stopColor="rgba(124,192,181,0.12)" />
            <stop offset="45%" stopColor="rgba(146,102,186,0.08)" />
            <stop offset="100%" stopColor="rgba(19,21,32,0)" />
          </radialGradient>
          <radialGradient id={nexusId} cx="92%" cy="84%" r="36%">
            <stop offset="0%" stopColor="rgba(201,107,124,0.11)" />
            <stop offset="55%" stopColor="rgba(96,134,206,0.05)" />
            <stop offset="100%" stopColor="rgba(19,21,32,0)" />
          </radialGradient>
        </defs>

        <rect width="1440" height="900" fill={`url(#${astrolabeId})`} />
        <rect width="1440" height="900" fill={`url(#${nexusId})`} />

        {/* Etched corner astrolabe arcs */}
        <circle cx="-10" cy="-20" r="290" fill="none" stroke="rgba(186,198,232,0.08)" strokeWidth="1" />
        <circle
          cx="-10"
          cy="-20"
          r="322"
          fill="none"
          stroke="rgba(124,192,181,0.065)"
          strokeWidth="0.9"
          strokeDasharray="3 9"
        />
        <circle cx="1460" cy="910" r="330" fill="none" stroke="rgba(201,107,124,0.08)" strokeWidth="1" />

        {/* Subtle margin constellations */}
        <g stroke="rgba(186,198,232,0.12)" strokeWidth="0.9" fill="none">
          <path d="M72 190 L165 132 L248 228 L190 356 L92 318 Z" />
          <path d="M165 132 L292 92" />
          <path d="M110 640 L198 590 L280 684 L178 760" />
          <path d="M1185 170 L1278 124 L1360 220 L1264 316 Z" />
          <path d="M1264 316 L1162 390" />
          <path d="M1170 660 L1256 594 L1358 648 L1312 752 L1190 742" />
        </g>

        {/* Delicate scarlet-nexus and aurora chords */}
        <path d="M190 356 L248 228" stroke="rgba(201,107,124,0.34)" strokeWidth="1.15" fill="none" />
        <path d="M1256 594 L1358 648" stroke="rgba(124,192,181,0.30)" strokeWidth="1.15" fill="none" />

        {/* Quiet astronomer catalog marks */}
        <g
          fontFamily="var(--font-mono)"
          fontSize="9.5"
          letterSpacing="0.09em"
          fill="rgba(196,204,230,0.28)"
        >
          <text x="165" y="114">CYG-04</text>
          <text x="186" y="778">LYR-02</text>
          <text x="1266" y="106">HEX-07</text>
          <text x="1174" y="766">NUX-11</text>
        </g>

        {/* Static starfield nodes (no continuous idle pulse or bounce) */}
        <g>
          <circle cx="72" cy="190" r="12" fill="rgba(124,192,181,0.10)" />
          <circle cx="72" cy="190" r="2.2" fill="#7cc0b5" opacity="0.68" />
          <circle cx="165" cy="132" r="14" fill="rgba(130,174,228,0.10)" />
          <circle cx="165" cy="132" r="2.6" fill="#9ac0ec" opacity="0.65" />
          <circle cx="248" cy="228" r="2" fill="#dce1f2" opacity="0.44" />
          <circle cx="190" cy="356" r="11" fill="rgba(201,107,124,0.11)" />
          <circle cx="190" cy="356" r="2.4" fill="#c96b7c" opacity="0.65" />
          <circle cx="92" cy="318" r="1.7" fill="#dce1f2" opacity="0.32" />
          <circle cx="292" cy="92" r="1.8" fill="#b9b0e4" opacity="0.42" />

          <circle cx="110" cy="640" r="1.8" fill="#dce1f2" opacity="0.3" />
          <circle cx="198" cy="590" r="12" fill="rgba(164,148,220,0.09)" />
          <circle cx="198" cy="590" r="2.3" fill="#e4d4b7" opacity="0.46" />
          <circle cx="280" cy="684" r="1.9" fill="#9fcbb8" opacity="0.46" />
          <circle cx="178" cy="760" r="1.7" fill="#dce1f2" opacity="0.3" />

          <circle cx="1185" cy="170" r="11" fill="rgba(201,107,124,0.09)" />
          <circle cx="1185" cy="170" r="2.2" fill="#c96b7c" opacity="0.58" />
          <circle cx="1278" cy="124" r="2.4" fill="#e4d4b7" opacity="0.48" />
          <circle cx="1360" cy="220" r="14" fill="rgba(130,174,228,0.10)" />
          <circle cx="1360" cy="220" r="2.5" fill="#9ac0ec" opacity="0.6" />
          <circle cx="1264" cy="316" r="2" fill="#dce1f2" opacity="0.38" />
          <circle cx="1162" cy="390" r="1.7" fill="#b9b0e4" opacity="0.38" />

          <circle cx="1170" cy="660" r="2" fill="#9ac0ec" opacity="0.48" />
          <circle cx="1256" cy="594" r="13" fill="rgba(124,192,181,0.10)" />
          <circle cx="1256" cy="594" r="2.5" fill="#7cc0b5" opacity="0.62" />
          <circle cx="1358" cy="648" r="2" fill="#dce1f2" opacity="0.38" />
          <circle cx="1312" cy="752" r="12" fill="rgba(164,148,220,0.09)" />
          <circle cx="1312" cy="752" r="2.2" fill="#b9b0e4" opacity="0.56" />
          <circle cx="1190" cy="742" r="1.6" fill="#dce1f2" opacity="0.28" />
        </g>
      </svg>
    </div>
  );
}
