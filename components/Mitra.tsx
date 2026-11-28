import type { Mood } from '@/lib/types';

/**
 * "Mitra" is a friendly paper form with a face: folded corner, navy header strip, ruled lines,
 * little arms and a pen. Mood changes the eyes, mouth, arms and small extras.
 */
export default function Mitra({ mood }: { mood: Mood }) {
  const happy = mood === 'happy';
  const mouth =
    happy ? 'M40 70 Q54 86 68 70 Z'
    : mood === 'speaking' ? 'M44 70 Q54 84 64 70 Z'
    : mood === 'confused' ? 'M44 77 Q54 69 64 77'
    : mood === 'thinking' ? 'M46 74 L62 74'
    : 'M44 71 Q54 79 64 71';
  const mouthFill = happy || mood === 'speaking';
  const eyeR = mood === 'thinking' ? 3.6 : 4.6;
  const leftArm = happy ? 'M22 74 Q8 58 12 46' : mood === 'confused' ? 'M22 76 Q10 78 8 68' : 'M22 78 Q10 82 8 90';
  const rightArm = mood === 'idle' || mood === 'speaking' ? 'M86 74 Q100 62 98 50' : happy ? 'M86 74 Q100 58 96 46' : 'M86 78 Q98 82 100 90';
  return (
    <svg className={`mitra ${mood}`} viewBox="0 0 108 124" role="img" aria-label="Mitra">
      <ellipse cx="54" cy="119" rx="28" ry="4" fill="#292e7f" opacity=".12" />
      {/* arms and legs */}
      <path d={leftArm} stroke="#292e7f" strokeWidth="5" strokeLinecap="round" fill="none" />
      <path d={rightArm} stroke="#292e7f" strokeWidth="5" strokeLinecap="round" fill="none" />
      <circle cx={happy ? 12 : 8} cy={happy ? 45 : 90} r="5" fill="#f5a721" />
      <circle cx={mood === 'idle' || mood === 'speaking' ? 98 : happy ? 96 : 100} cy={mood === 'idle' || mood === 'speaking' ? 49 : happy ? 45 : 90} r="5" fill="#f5a721" />
      <path d="M42 108 L42 116 M66 108 L66 116" stroke="#292e7f" strokeWidth="5" strokeLinecap="round" />
      {/* paper body with folded corner */}
      <path d="M24 10 H72 L88 26 V106 Q88 110 84 110 H28 Q24 110 24 106 Z" fill="#fff" stroke="#292e7f" strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M72 10 V22 Q72 26 76 26 H88" fill="#dbe1f2" stroke="#292e7f" strokeWidth="3.5" strokeLinejoin="round" />
      <rect x="30" y="16" width="34" height="7" rx="3.5" fill="#292e7f" />
      {/* ruled lines at the bottom */}
      <rect x="34" y="92" width="40" height="3.5" rx="1.7" fill="#dbe1f2" />
      <rect x="34" y="99" width="26" height="3.5" rx="1.7" fill="#dbe1f2" />
      {/* face */}
      <circle cx="42" cy="52" r={eyeR} fill="#1d2056" />
      <circle cx="66" cy="52" r={eyeR} fill="#1d2056" />
      <circle cx="43.6" cy="50.4" r="1.4" fill="#fff" />
      <circle cx="67.6" cy="50.4" r="1.4" fill="#fff" />
      {mood === 'confused' && <path d="M35 43 L47 46 M73 43 L61 46" stroke="#1d2056" strokeWidth="2.6" strokeLinecap="round" />}
      {mood === 'listening' && <path d="M36 42 Q42 38 48 42 M60 42 Q66 38 72 42" stroke="#1d2056" strokeWidth="2.6" strokeLinecap="round" fill="none" />}
      <path d={mouth} stroke="#1d2056" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill={mouthFill ? '#e0574f' : 'none'} />
      <circle cx="34" cy="64" r="4.6" fill="#f5a721" opacity=".4" />
      <circle cx="74" cy="64" r="4.6" fill="#f5a721" opacity=".4" />
      {/* extras */}
      {mood === 'listening' && (
        <g stroke="#f5a721" strokeWidth="3" strokeLinecap="round" fill="none">
          <path d="M94 28 Q100 34 94 40" />
          <path d="M100 22 Q110 34 100 46" />
        </g>
      )}
      {mood === 'thinking' && (
        <g fill="#292e7f">
          <circle cx="86" cy="8" r="3" />
          <circle cx="94" cy="3" r="2" />
        </g>
      )}
      {happy && <path d="M70 80 L76 86 L88 72" stroke="#2f9e63" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />}
      {/* pen */}
      <g transform="translate(-2 0)">
        <path d="M13 94 L4 108" stroke="#f5a721" strokeWidth="4" strokeLinecap="round" opacity="0" />
      </g>
    </svg>
  );
}
