import { MarketFlags } from '../marketing/MarketFlags';
import { cn } from '../../lib/utils';

export type ItemKind = 'kids' | 'clothing' | 'ski' | 'bike';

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

function Bicycle() {
  return (
    <>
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
    </>
  );
}

function Teddy() {
  return (
    <g stroke="#87452d" strokeWidth="4">
      {/* Seated bear with stitched paws, a knitted scarf and a toy stacking tower. */}
      <ellipse cx="273" cy="301" rx="105" ry="105" fill="#c87840" />
      <ellipse cx="272" cy="321" rx="72" ry="78" fill="#ffdb9c" stroke="none" />
      {[1, -1].map((side) => (
        <g key={side} transform={side === 1 ? undefined : 'translate(546 0) scale(-1 1)'}>
          <ellipse
            cx="178"
            cy="281"
            rx="39"
            ry="69"
            transform="rotate(32 178 281)"
            fill="#da8948"
          />
          <ellipse
            cx="190"
            cy="354"
            rx="55"
            ry="61"
            transform="rotate(-24 190 354)"
            fill="#e69a53"
          />
          <ellipse
            cx="190"
            cy="359"
            rx="35"
            ry="39"
            fill="#ffdfa8"
            strokeDasharray="3 7"
            strokeWidth="2"
          />
          <circle cx="185" cy="128" r="44" fill="#da8948" />
          <circle cx="185" cy="128" r="26" fill="#ffbf91" stroke="none" />
        </g>
      ))}
      <path d="M296 233Q330 243 357 312L316 329L278 245Z" fill="#108675" stroke="#14695f" />
      <path d="M309 305L347 289M315 317L353 301" stroke="#fee19d" strokeWidth="6" />
      <path d="M185 211Q273 244 361 211L357 254Q273 294 189 254Z" fill="#25a394" stroke="#14695f" />
      <path d="M197 242Q276 272 349 242" stroke="#ffe199" strokeDasharray="5 11" strokeWidth="7" />
      <path d="M164 184C164 45 382 45 382 184C382 277 164 277 164 184Z" fill="#e9a05c" />
      <path d="M200 135Q224 95 278 101" stroke="#ffc37b" strokeWidth="11" />
      <g stroke="none">
        <ellipse cx="273" cy="210" rx="49" ry="35" fill="#ffe2ae" />
        {[224, 322].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy="172" rx="9" ry="12" fill="#402b29" />
            <circle cx={x - 2} cy="168" r="3" fill="white" />
            <ellipse cx={x + (x < 273 ? -15 : 15)} cy="197" rx="15" ry="8" fill="#f78069" />
          </g>
        ))}
        <path d="M254 190C254 178 292 178 292 190Q273 217 254 190" fill="#482e2b" />
      </g>
      <path d="M273 202V213Q262 226 253 213M273 213Q284 226 293 213" stroke="#482e2b" />
    </g>
  );
}

function Coat() {
  return (
    <g stroke="#743747" strokeWidth="4">
      {/* A cropped corduroy jacket on a bentwood hanger. */}
      <path d="M258 87C254 57 306 61 291 91L276 104V133" stroke="#586478" strokeWidth="7" />
      <path d="M275 115L377 162H173Z" stroke="#a56235" strokeWidth="13" />
      <path
        d="M194 144Q152 153 145 185L93 345L154 364L201 251M359 144Q401 153 408 185L460 345L399 364L352 251"
        fill="#d95346"
      />
      <path d="M106 334L158 350M448 334L395 350" stroke="#ffb57d" strokeWidth="8" />
      <path d="M192 144L238 126L276 150L314 126L360 144L381 391Q276 406 172 391Z" fill="#ed7353" />
      <path
        d="M204 160L187 371M349 160L366 371M276 152V393M181 374Q275 386 373 374"
        stroke="#ae483e"
        strokeWidth="3"
      />
      <path d="M237 120Q275 135 315 120L336 174L305 169L276 198L251 169L215 174Z" fill="#ffe8be" />
      <path d="M237 120L276 153L315 120M276 153V191" stroke="#bd8654" strokeWidth="3" />
      {[209, 250, 291, 332, 373].map((y) => (
        <circle key={y} cx="276" cy={y} r="6" fill="#ffda87" strokeWidth="2" />
      ))}
      {[198, 298].map((x) => (
        <g key={x} transform={`translate(${x} 280)`}>
          <path d="M0 0H57V60L30 71L0 60Z" fill="#e66849" strokeWidth="3" />
          <path
            d="M1 7H56M6 17V55L30 64L51 55V17"
            stroke="#ffcc96"
            strokeDasharray="4 5"
            strokeWidth="2"
          />
        </g>
      ))}
      <g transform="translate(321 220)" stroke="none">
        {[0, 60, 120].map((a) => (
          <ellipse key={a} rx="8" ry="23" transform={`rotate(${a})`} fill="#fff1c8" />
        ))}
        <circle r="9" fill="#ffbe30" />
      </g>
    </g>
  );
}

function Alpine() {
  return (
    <>
      <path d="M27 342L157 142L214 217L342 68L518 339Z" fill="#90b5d8" />
      <path
        d="M157 142L214 217L190 207L177 222L154 192L117 203ZM342 68L422 191L367 170L340 195L314 154L248 178Z"
        fill="#f7fcff"
      />
      <path d="M35 345L208 228L314 331L425 199L530 345Q286 420 35 345" fill="#6895b8" />
      {[70, 116, 430, 480].map((x, i) => (
        <g key={x} transform={`translate(${x} 370) scale(${i % 2 ? 0.74 : 1})`}>
          <path d="M0 -154L-34 -80H-20L-45 -34H-28L-54 0H54L28 -34H45L20 -80H34Z" fill="#176965" />
          <path d="M0 -154L-26 -97L-8 -103L4 -93L14 -105L25 -99Z" fill="#effaff" />
        </g>
      ))}
      <path d="M11 387Q97 325 255 360T547 365L518 403H54Z" fill="#d5ecff" />
      <Skis />
      <Helmet />
    </>
  );
}

function Toys() {
  return (
    <g stroke="none">
      <rect x="425" y="249" width="21" height="144" rx="10" fill="#af6233" />
      {['#ef7658', '#ffb43d', '#26a493', '#4674cf'].map((color, i) => (
        <g key={color}>
          <rect
            x={400 - i * 11}
            y={275 + i * 34}
            width={71 + i * 22}
            height="35"
            rx="17"
            fill={color}
          />
          <path
            d={`M${416 - i * 11} ${284 + i * 34}h21`}
            stroke="white"
            opacity=".48"
            strokeWidth="6"
          />
        </g>
      ))}
      <g transform="translate(60 346) rotate(-8 33 33)">
        <rect width="66" height="66" rx="9" fill="#e9774c" />
        <rect x="6" y="6" width="54" height="54" rx="6" fill="#fff1d2" />
        <path d="M33 51Q7 30 21 22Q29 19 33 27Q38 19 46 22Q60 30 33 51" fill="#e9774c" />
      </g>
    </g>
  );
}
function Satchel() {
  return (
    <g stroke="#603c28" strokeWidth="4">
      <path d="M76 332C76 268 145 268 145 332" strokeWidth="10" />
      <path d="M55 317H165L177 400Q110 417 43 400Z" fill="#be713d" />
      <path d="M55 317H165L161 361Q110 374 59 361Z" fill="#d78a4d" />
      <path
        d="M65 327L68 353Q110 365 152 353L155 327"
        stroke="#ffe3a3"
        strokeWidth="2"
        strokeDasharray="5 6"
      />
      <rect x="99" y="350" width="23" height="28" rx="5" fill="#ffcf60" />
    </g>
  );
}
function Helmet() {
  return (
    <g stroke="#142d50" strokeWidth="5">
      <path
        d="M311 373Q303 280 386 275Q465 275 467 359L439 365Q433 406 410 407L391 376Z"
        fill="#ffb732"
      />
      <path d="M337 310Q350 291 383 291" stroke="#fff1b1" strokeWidth="9" />
      <path d="M312 332L458 317L465 343L316 359Z" fill="#284676" />
      <path
        d="M302 337Q315 313 389 321Q414 324 397 363Q390 375 373 368L355 360L335 373Q302 386 302 337Z"
        fill="#42c1e6"
      />
      <path d="M318 353L342 330M340 346L357 330" stroke="#daf8ff" strokeWidth="7" />
    </g>
  );
}
function Skis() {
  return (
    <>
      {' '}
      {[-1, 1].map((side) => (
        <g
          key={side}
          transform={`translate(${238 + side * 25} 405) rotate(${side * 9})`}
          stroke="#153552"
          strokeWidth="4"
        >
          <path
            d="M-21 -10Q-13 -173 -23 -306C-28 -391 28 -391 23 -306Q13 -173 21 -10Q21 0 11 0H-11Q-21 0 -21 -10Z"
            fill={side === 1 ? '#e6533e' : '#167e98'}
          />
          <path
            d="M-17 -300L0 -319L17 -300M-16 -271L0 -290L16 -271M-15 -54L14 -76M-15 -33L14 -55"
            stroke="#ffe38b"
            strokeWidth="8"
          />
          <rect x="-12" y="-211" width="24" height="111" rx="8" fill="#e1eff5" />
          <rect x="-15" y="-216" width="30" height="35" rx="8" fill="#334760" />
          <rect x="-16" y="-144" width="32" height="46" rx="7" fill="#334760" />
          <path d="M-6 -204H6M-6 -134H6" stroke="white" strokeWidth="5" />
        </g>
      ))}
    </>
  );
}

/** The same objects are used without scenery on individual listings and at checkout. */
const items = {
  kids: { Drawing: Teddy, box: '97 55 352 373' },
  clothing: { Drawing: Coat, box: '78 54 400 360' },
  ski: { Drawing: Skis, box: '117 20 244 400' },
  bike: { Drawing: Bicycle, box: '18 86 524 344' },
  bag: { Drawing: Satchel, box: '30 264 160 160' },
  helmet: { Drawing: Helmet, box: '285 257 200 169' },
};
export function MarketItem({ item, className }: { item: keyof typeof items; className?: string }) {
  const { Drawing, box } = items[item];
  return (
    <svg
      viewBox={box}
      aria-hidden="true"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <Drawing />
    </svg>
  );
}

const settings = {
  kids: { Drawing: Teddy, sky: '#ffce7f', ground: '#ebaf62', sun: '#ff9d59' },
  clothing: { Drawing: Coat, sky: '#ffc7cc', ground: '#db8f94', sun: '#ffb657' },
  ski: { Drawing: Alpine, sky: '#92d2ff', ground: '#75a9d8', sun: '#ffce68' },
  bike: { Drawing: Bicycle, sky: '#a3c6ff', ground: '#80a9da', sun: '#ffda71' },
};

export function MarketScene({ kind, className }: { kind: ItemKind; className?: string }) {
  const { Drawing, sky, ground, sun } = settings[kind];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 560 460"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('w-full', className)}
    >
      <path
        d="M62 372C-22 250 83 21 291 21C492 21 589 241 500 373Q308 455 62 372Z"
        fill={sky}
        opacity=".26"
      />
      <circle cx="414" cy="111" r="66" fill={sun} />
      <path
        className="market-cloud"
        d="M302 104a22 22 0 0 1 23-19a34 34 0 0 1 66 5a18 18 0 0 1 20 14Z"
        fill="#fff"
        opacity=".92"
      />
      <MarketFlags />
      <ellipse cx="282" cy="409" rx="245" ry="14" fill={ground} opacity=".27" />
      <path d="M43 412H510M21 412H30M520 412H536" stroke={ground} strokeWidth="3" />
      <Drawing />
      {kind === 'kids' && <Toys />}
      {kind === 'clothing' && <Satchel />}
      <path
        className="market-glint"
        fill="#ffb528"
        d="M504 162Q507 185 526 186Q507 188 504 210Q501 189 482 186Q501 183 504 162M530 144Q531 156 543 157Q531 159 530 171Q528 159 517 157Q528 156 530 144"
      />
    </svg>
  );
}

export function MarketPoster({ kind, className }: { kind: ItemKind; className?: string }) {
  return (
    <div
      className={cn(
        'flex items-center justify-center overflow-hidden bg-gradient-to-br from-card to-muted',
        className
      )}
    >
      <MarketScene
        kind={kind}
        className="h-[94%] w-[94%] motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-105"
      />
    </div>
  );
}
