import { CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { HangTag } from './Illustrations';

function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 317)`}>
      <circle
        r="88"
        stroke="#1b304a"
        strokeWidth="13"
        className="fill-white/40 dark:fill-white/5"
      />
      <circle r="81" stroke="#fff1cd" strokeWidth="6" />
      <g stroke="#8293a5" strokeWidth="1.5">
        {Array.from({ length: 16 }, (_, i) => (
          <path key={i} d="M-78 0H78" transform={`rotate(${i * 11.25})`} />
        ))}
      </g>
      <circle r="77" stroke="#455771" strokeWidth="2" />
      <circle r="8" fill="#24354c" />
      <path d="M-97 -10A98 98 0 0 1 77 -61" stroke="#127d78" strokeWidth="8" />
    </g>
  );
}

function Flowers() {
  return (
    <g className="market-flowers">
      <path
        d="M100 188Q94 145 59 135Q52 163 100 188M127 186Q146 146 179 143Q172 178 127 186M111 185Q87 147 106 122Q125 151 111 185"
        fill="#12836d"
      />
      <path d="M104 186L83 126M119 185L138 113M122 180L155 149" stroke="#186851" strokeWidth="4" />
      {[
        [82, 126, '#fb7357'],
        [138, 113, '#ffb422'],
        [155, 150, '#fff'],
        [113, 151, '#fff'],
      ].map(([x, y, color]) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse
              key={a}
              rx="7"
              ry="11"
              cy="-9"
              transform={`rotate(${a})`}
              fill={String(color)}
            />
          ))}
          <circle r="6" fill="#eb8d1b" />
        </g>
      ))}
    </g>
  );
}

/** The bike from the walkthrough, with a working example of the printable label. */
export function MarketBike() {
  const { t } = useTranslation('landing');
  return (
    <div
      aria-hidden="true"
      className="market-bike @container relative mx-auto w-full max-w-[35rem]"
    >
      <svg
        viewBox="0 0 560 460"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="w-full"
      >
        <path
          d="M62 372C-22 250 83 21 291 21C492 21 589 241 500 373Q308 455 62 372Z"
          className="fill-primary/9 dark:fill-primary/15"
        />
        <circle cx="414" cy="111" r="66" fill="#ffda71" />
        <path
          className="market-cloud"
          d="M302 104a22 22 0 0 1 23-19a34 34 0 0 1 66 5a18 18 0 0 1 20 14Z"
          fill="#fff"
          opacity=".92"
        />
        <g>
          <path d="M23 16Q146 117 333 35" stroke="#68849e" strokeWidth="2.5" />
          <path d="M51 36L87 52L54 81Z" fill="#ffbb34" />
          <path d="M100 56L140 63L111 98Z" fill="#258d80" />
          <path d="M153 64L193 64L173 104Z" fill="#ff8065" />
          <path d="M206 63L247 60L230 101Z" fill="#3873e8" />
          <path d="M260 56L299 48L289 91Z" fill="#ffc141" />
        </g>
        <ellipse cx="282" cy="409" rx="245" ry="14" className="fill-primary/10" />
        <path d="M43 412H510M21 412H30M520 412H536" stroke="#8599ac" strokeWidth="3" />
        <Wheel x={132} />
        <Wheel x={424} />
        <g className="stroke-[#26364a] dark:stroke-slate-400" strokeWidth="6">
          <path d="M83 218H181L132 317L93 218M218 205L211 164M394 202L385 153Q379 119 349 132L329 142" />
          <path d="M349 133L325 144" stroke="#a9572d" strokeWidth="13" />
          <path d="M395 192h18" />
          <path d="M421 180v24q-25 -1 -18 -17q4 -7 18 -7Z" fill="#ffd25a" strokeWidth="4" />
        </g>
        <path
          stroke="#087e79"
          strokeWidth="12"
          d="M132 317L218 206L249 317ZM391 182L410 264Q415 304 424 317M398 213Q285 237 249 317M401 234Q318 256 270 318H249"
        />
        <path
          d="M181 218L218 206"
          className="stroke-[#273a4d] dark:stroke-slate-400"
          strokeWidth="5"
        />
        <path
          d="M183 169Q168 146 204 149L247 157Q258 165 243 169Q220 167 199 177Q188 180 183 169Z"
          fill="#a5532a"
          stroke="#713e2c"
          strokeWidth="3"
        />
        <path
          d="M132 305L245 293a24 24 0 1 1 0 48L132 329a12 12 0 0 1 0 -24Z"
          fill="#20a699"
          stroke="#086860"
          strokeWidth="4"
        />
        <circle cx="249" cy="317" r="17" fill="#d0ebe1" stroke="#11685f" strokeWidth="4" />
        <path
          d="M227 345L271 289M215 345H239M259 289H283"
          className="stroke-[#203348] dark:stroke-slate-300"
          strokeWidth="7"
        />
        <Flowers />
        <path d="M65 177H168L159 215H75Z" fill="#e8a455" stroke="#a55f2d" strokeWidth="4" />
        <path
          d="M72 188H164M74 201H160M87 178L93 213M106 178L109 213M126 178L125 213M146 178L141 213"
          stroke="#b97633"
          strokeWidth="4"
        />
        <path d="M64 177H169" stroke="#995527" strokeWidth="8" />
        <path
          className="market-glint"
          fill="#ffb528"
          d="M504 162Q507 185 526 186Q507 188 504 210Q501 189 482 186Q501 183 504 162M530 144Q531 156 543 157Q531 159 530 171Q528 159 517 157Q528 156 530 144"
        />
      </svg>
      <div className="market-tag absolute left-[59%] top-[31%] w-[16%] -translate-x-1/2 origin-top">
        <HangTag
          title={t('demo.bike')}
          price={45}
          className="w-full"
          overlay={
            <span className="market-scan absolute inset-x-0 top-0 h-0.5 bg-emerald-500 shadow-[0_0_6px_#10b981]" />
          }
        />
      </div>
      <div className="market-receipt absolute bottom-[2%] right-[4%] flex items-center gap-[2cqw] rounded-[3cqw] border bg-card px-[3.5cqw] py-[2.4cqw] shadow-xl shadow-slate-950/10">
        <CircleCheck className="size-[7cqw] rounded-full bg-emerald-100 p-[1.2cqw] text-emerald-700" />
        <div className="text-[3cqw] font-semibold">{t('demo.sold')}</div>
        <strong className="ml-[2cqw] border-l pl-[3cqw] text-[4cqw]">45 €</strong>
      </div>
    </div>
  );
}
