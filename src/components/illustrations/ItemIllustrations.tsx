import { MarketItem, type ItemKind } from './MarketScene';
import { cn } from '../../lib/utils';

// Extra items for the sample listings in the wizard, alongside the main subjects.
const INK = '#26364a';

// Isometric projection for the building bricks: one stud is U wide
const U = 12;
const ISO_X = 0.866;
function iso(ox: number, oy: number, i: number, j: number, k: number): string {
  return `${ox + (i - j) * ISO_X * U},${oy + (i + j) * 0.5 * U - k}`;
}

/** One building brick in isometric view: top and two sides, studs as small cylinders. */
function IsoBrick({
  ox,
  oy,
  w,
  d,
  colors,
}: {
  ox: number;
  oy: number;
  w: number;
  d: number;
  colors: [top: string, left: string, right: string];
}) {
  const h = 11;
  const [top, left, right] = colors;
  const studs = [];
  for (let j = 0; j < d; j++) {
    for (let i = 0; i < w; i++) studs.push([i + 0.5, j + 0.5]);
  }
  studs.sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
  return (
    <g strokeWidth="1.6">
      <polygon
        points={[
          iso(ox, oy, 0, d, 0),
          iso(ox, oy, w, d, 0),
          iso(ox, oy, w, d, h),
          iso(ox, oy, 0, d, h),
        ].join(' ')}
        fill={left}
      />
      <polygon
        points={[
          iso(ox, oy, w, 0, 0),
          iso(ox, oy, w, d, 0),
          iso(ox, oy, w, d, h),
          iso(ox, oy, w, 0, h),
        ].join(' ')}
        fill={right}
      />
      <polygon
        points={[
          iso(ox, oy, 0, 0, h),
          iso(ox, oy, w, 0, h),
          iso(ox, oy, w, d, h),
          iso(ox, oy, 0, d, h),
        ].join(' ')}
        fill={top}
      />
      {studs.map(([i, j]) => {
        const [cx, cy] = iso(ox, oy, i, j, h).split(',').map(Number);
        const rx = 3.3;
        const ry = 1.9;
        return (
          <g key={`${i}-${j}`}>
            <path
              d={`M${cx - rx} ${cy} V${cy - 3} A${rx} ${ry} 0 0 1 ${cx + rx} ${cy - 3} V${cy} A${rx} ${ry} 0 0 1 ${cx - rx} ${cy} Z`}
              fill={left}
              strokeWidth="1.2"
            />
            <ellipse cx={cx} cy={cy - 3} rx={rx} ry={ry} fill={top} strokeWidth="1.2" />
          </g>
        );
      })}
    </g>
  );
}

const RED: [string, string, string] = ['#f87171', '#e6533e', '#ae483e'];
const YELLOW: [string, string, string] = ['#fde047', '#eab308', '#ca8a04'];
const BLUE: [string, string, string] = ['#60a5fa', '#167e98', '#1d4ed8'];
const GREEN: [string, string, string] = ['#4ade80', '#16a34a', '#15803d'];

/** Building bricks: a stack of three and two loose ones, back to front. */
function ToyBricks() {
  return (
    <>
      <IsoBrick ox={108} oy={42} w={2} d={2} colors={GREEN} />
      <IsoBrick ox={82} oy={52} w={4} d={2} colors={RED} />
      <IsoBrick ox={88} oy={41} w={2} d={2} colors={YELLOW} />
      <IsoBrick ox={96} oy={30} w={2} d={1} colors={BLUE} />
      <IsoBrick ox={42} oy={92} w={2} d={1} colors={BLUE} />
      <IsoBrick ox={140} oy={90} w={3} d={1} colors={YELLOW} />
    </>
  );
}

/** One children's rubber boot, toe to the left: shaft, rounded toe, thin sole on the foot. */
function RubberBoot({ x, y }: { x: number; y: number }) {
  const fill = '#ed7353';
  const shade = '#ae483e';
  return (
    <g transform={`translate(${x} ${y})`}>
      <path
        d="M26 6 L72 6 L74 58 Q76 74 74 90 L8 90 Q0 90 1 81 Q3 69 15 65 Q26 61 27 48 Z"
        fill={fill}
      />
      <path d="M26 6 L72 6 L72.4 15 L26.6 15 Z" fill={shade} strokeWidth="2" />
      {[
        [40, 28],
        [58, 38],
        [42, 50],
        [60, 62],
        [22, 76],
        [44, 76],
      ].map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="3.6" fill="#ffffff" stroke="none" />
      ))}
      <path
        d="M1 86 Q0 90 4 92 L34 92 L40 90 L52 90 L54 92 L74 92 Q76 92 75 88 L74 90 L8 90 Q2 90 1 86 Z"
        fill="#153552"
        strokeWidth="2"
      />
    </g>
  );
}

/** A pair of children's rubber boots with white dots. */
function RainBoots() {
  return (
    <>
      <RubberBoot x={96} y={24} />
      <RubberBoot x={36} y={36} />
    </>
  );
}

/**
 * One women's ankle boot, toe to the left, in a 90x90 box: the foot slopes down from the
 * heel to the toe, zip on the side, thin sole along the foot and a block heel.
 */
function AnkleBoot({ x, y }: { x: number; y: number }) {
  const fill = '#c87840';
  const shade = '#87452d';
  return (
    <g transform={`translate(${x} ${y})`}>
      {/* block heel */}
      <path d="M68 66 L87 64 L85 91 L73 91 Z" fill="#292524" />
      {/* upper */}
      <path
        d="M42 4 Q62 1 82 4 Q82 32 86 54 Q88 62 87 65 L68 67 Q54 72 42 87 L10 89 Q0 89 1 80 Q4 71 18 66 Q32 60 37 44 Q41 26 42 4 Z"
        fill={fill}
      />
      {/* zip */}
      <path d="M62 8 V46" stroke={shade} strokeWidth="2.4" />
      <path d="M62 8 V46" stroke="#fde68a" strokeWidth="1" strokeDasharray="1.5 1.5" />
      <rect x="60" y="6" width="4" height="6" rx="1" fill="#fde68a" strokeWidth="1" />
      {/* thin sole */}
      <path d="M68 67 Q54 72 42 87 L10 89 Q1 89 1 83" stroke="#292524" strokeWidth="4" />
    </g>
  );
}

/** A pair of women's ankle boots. */
function AnkleBoots() {
  return (
    <>
      <AnkleBoot x={92} y={26} />
      <AnkleBoot x={14} y={40} />
    </>
  );
}

/**
 * A ski boot, toe to the left: forward-leaning black cuff over the shell, buckles lying on
 * the front, power strap at the top and a sole with lips at toe and heel.
 */
function SkiBoots() {
  const buckle = (x: number, y: number, angle: number) => (
    <g transform={`rotate(${angle} ${x} ${y})`}>
      <path d={`M${x - 10} ${y + 2} h10`} stroke="#71717a" strokeWidth="2" />
      <rect x={x} y={y - 1} width="16" height="6" rx="2" fill="#d4d4d8" strokeWidth="1.6" />
    </g>
  );
  return (
    <>
      {/* liner and tongue */}
      <path d="M80 18 Q84 8 104 8 Q124 8 130 16 L128 26 L84 28 Z" fill="#a1a1aa" />
      {/* lower shell */}
      <path
        d="M150 86 L152 122 L42 122 Q38 122 38 116 Q38 106 52 102 L88 88 Q98 84 112 84 Z"
        fill="#ffb732"
      />
      <path d="M58 112 H140" stroke="#fde68a" strokeWidth="2" />
      {/* cuff, leaning forward */}
      <path d="M78 24 L132 18 L150 78 Q152 92 140 96 L112 96 Q100 96 98 84 Z" fill="#284676" />
      <circle cx="132" cy="80" r="3.5" fill="#d4d4d8" strokeWidth="1.4" />
      <rect
        x="78"
        y="24"
        width="56"
        height="8"
        rx="2"
        fill="#ffb732"
        strokeWidth="1.6"
        transform="rotate(-6 106 28)"
      />
      {buckle(88, 46, -18)}
      {buckle(94, 66, -18)}
      {buckle(74, 92, -22)}
      {/* sole with lips */}
      <path d="M36 122 H156 V130 Q156 134 152 134 H40 Q36 134 36 130 Z" fill="#153552" />
      <path d="M30 122 H42 M150 122 H162" strokeWidth="3.5" />
    </>
  );
}

function KidsBike() {
  const wheel = (cx: number) => (
    <g>
      <circle cx={cx} cy="110" r="28" strokeWidth="5" />
      <circle cx={cx} cy="110" r="22" strokeWidth="1" opacity="0.4" />
      {[0, 45, 90, 135].map((a) => {
        const r = (a * Math.PI) / 180;
        return (
          <path
            key={a}
            d={`M${cx - Math.cos(r) * 22} ${110 - Math.sin(r) * 22} L${cx + Math.cos(r) * 22} ${110 + Math.sin(r) * 22}`}
            strokeWidth="0.9"
            opacity="0.45"
          />
        );
      })}
      <circle cx={cx} cy="110" r="3" fill={INK} stroke="none" />
    </g>
  );
  return (
    <>
      {wheel(54)}
      {wheel(146)}
      {/* training wheel on the rear axle */}
      <path d="M54 110 L42 126" strokeWidth="2.5" />
      <circle cx="40" cy="128" r="9" strokeWidth="2.5" fill="#e4e4e7" />
      <g stroke="#e6533e" strokeWidth="5">
        {/* chain and seat stays, seat tube, top tube, down tube, fork */}
        <path d="M54 110 L94 112 L84 66 L54 110" />
        <path d="M86 72 L128 64 L94 112" />
        <path d="M130 62 L146 110" />
      </g>
      <path d="M84 66 L82 54" strokeWidth="3" />
      <path d="M70 52 Q82 48 94 52 Q90 58 80 57 Q72 57 70 52 Z" fill="#284676" />
      <path d="M128 64 L124 44 L110 42" strokeWidth="3" />
      <path d="M104 42 h10" stroke="#167e98" strokeWidth="6" />
      <circle cx="94" cy="112" r="7" fill="#d4d4d8" strokeWidth="1.8" />
      <path
        d="M58 104 Q76 102 98 106 Q102 112 98 116 Q76 118 58 114 Z"
        fill="#ffce7f"
        strokeWidth="1.8"
      />
    </>
  );
}

/** A U-lock: thin coated steel shackle, thick crossbar with lock cylinder, keys on a ring. */
function BikeLock() {
  return (
    <>
      <path
        d="M78 100 V46 A22 22 0 0 1 122 46 V100"
        stroke={INK}
        strokeWidth="11"
        strokeLinecap="butt"
      />
      <path
        d="M78 100 V46 A22 22 0 0 1 122 46 V100"
        stroke="#52525b"
        strokeWidth="6.5"
        strokeLinecap="butt"
      />
      <path d="M76.5 62 V46 A23 23 0 0 1 88 27" stroke="#a1a1aa" strokeWidth="1.8" />
      <rect x="46" y="94" width="108" height="24" rx="12" fill="#167e98" />
      <path d="M58 101 H142" stroke="#93c5fd" strokeWidth="2.5" />
      <circle cx="100" cy="106" r="7" fill="#d4d4d8" strokeWidth="1.8" />
      <path d="M100 103 V109" strokeWidth="2.2" />
      {/* keys */}
      <circle cx="100" cy="124" r="4" strokeWidth="2" />
      <path
        d="M103 127 L119 137 M114 134 L112 138 M118 136 L116 140"
        stroke="#71717a"
        strokeWidth="2.6"
      />
      <circle cx="107" cy="131" r="3" fill="#fbbf24" strokeWidth="1.4" />
    </>
  );
}

// Order matches eventTypes.<id>.exampleItems. The first item is the hero of each scene.
const accessories = {
  kids: [ToyBricks, RainBoots],
  clothing: [AnkleBoots, 'bag'],
  ski: [SkiBoots, 'helmet'],
  bike: [KidsBike, BikeLock],
} as const;

const backdrops: Record<ItemKind, string> = {
  kids: 'from-[#fff1d7] to-orange-50',
  clothing: 'from-[#ffe7e8] to-rose-50',
  ski: 'from-[#dcf1ff] to-sky-50',
  bike: 'from-[#e5efff] to-blue-50',
};

export function ItemPhoto({
  kind,
  item,
  className,
}: {
  kind: ItemKind;
  item: 0 | 1 | 2;
  className?: string;
}) {
  const Drawing = item === 0 ? kind : accessories[kind][item === 1 ? 0 : 1];
  return (
    <div
      className={cn(
        'relative flex items-center justify-center overflow-hidden bg-gradient-to-br',
        backdrops[kind],
        className
      )}
    >
      <span
        aria-hidden="true"
        className="absolute bottom-[7%] h-[6%] w-[65%] rounded-[50%] bg-slate-900/10"
      />
      {typeof Drawing === 'string' ? (
        <MarketItem item={Drawing} className="relative size-[82%]" />
      ) : (
        <svg
          viewBox="0 0 200 150"
          fill="none"
          stroke={INK}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="relative size-[94%]"
        >
          <Drawing />
        </svg>
      )}
    </div>
  );
}
