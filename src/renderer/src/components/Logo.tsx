/** Icône Atelier Laser : cadre turquoise, tête laser, étincelles orange (d'après le logo fourni). */
export function LogoMark({ size = 34 }: { size?: number }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <defs>
        <linearGradient id="lg-frame" x1="6" y1="50" x2="50" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#12D6C5" />
          <stop offset="0.55" stopColor="#12D6C5" />
          <stop offset="1" stopColor="#F28A35" />
        </linearGradient>
        <filter id="lg-glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>
      <g filter="url(#lg-glow)">
        <path d="M46 50 L11 53 Q5 53 6.5 47 L17 14 Q19 8 25 8 L50 9 Q55 9 54 14 L47 38" stroke="url(#lg-frame)" strokeWidth="3.4" />
        <path d="M25 12 H42 V21 Q42 24 39 24 H28 Q25 24 25 21 Z" stroke="#12D6C5" strokeWidth="1.8" fill="#12D6C5" fillOpacity="0.12" />
        <path d="M28.5 24 L30 32 H36 L37.5 24 M31 32 L33 39 L35 32" stroke="#F8B26A" strokeWidth="1.8" />
        <path d="M33 39 V45" stroke="#F28A35" strokeWidth="1.6" />
        <g stroke="#F28A35" strokeWidth="1.6">
          <path d="M33 47 L21 38" /><path d="M33 47 L24 43" /><path d="M33 47 L26 48" />
          <path d="M33 47 L45 38" /><path d="M33 47 L42 43" /><path d="M33 47 L40 48" /><path d="M33 47 L29 37" /><path d="M33 47 L38 37" />
        </g>
      </g>
    </svg>
  )
}
