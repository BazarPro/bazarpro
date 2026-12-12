/* eslint-disable react-refresh/only-export-components -- standalone export page */
import { createRoot } from 'react-dom/client';
import '../../src/styles/index.css';
import { MarketItem, MarketScene } from '../../src/components/illustrations/MarketScene';
import { MarketFlags } from '../../src/components/marketing/MarketFlags';
import { EVENT_COVERS, type EventCoverId } from '../../src/lib/eventCovers';

// The title overlays the bottom of the 21:9 banner. Keep the subject in the
// middle so the same file also works in the wizard's narrower 4:3 crop.
const colors = {
  kids: '#fff1d7',
  clothing: '#ffe7e8',
  ski: '#dcf1ff',
  bike: '#e5efff',
  market: '#def4ea',
};

function MarketStall() {
  return (
    <svg viewBox="0 0 560 460" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="442" cy="106" r="66" fill="#ffce68" />
      <MarketFlags />
      <path d="M75 405H496M111 404V155H449V404" stroke="#975431" strokeWidth="14" />
      <rect x="118" y="144" width="324" height="211" fill="#fff5df" />
      <path d="M112 92H448L490 174H70Z" fill="#ffefd7" />
      {Array.from({ length: 7 }, (_, i) => {
        const x = 70 + i * 60;
        const top = 112 + i * 48;
        const color = i % 2 ? '#fff5df' : '#ee7454';
        return (
          <g key={i}>
            <path d={`M${top} 92h48L${x + 60} 174h-60Z`} fill={color} />
            <path d={`M${x} 174h60v6a30 30 0 0 1-60 0Z`} fill={i % 2 ? '#ffdeae' : '#cc5142'} />
          </g>
        );
      })}
      <svg x="125" y="211" width="119" height="114">
        <MarketItem item="kids" />
      </svg>
      <svg x="248" y="225" width="108" height="99">
        <MarketItem item="bag" />
      </svg>
      <path
        d="M383 295Q336 290 342 239Q387 249 383 295M382 292Q379 228 422 225Q428 267 382 292"
        fill="#18806f"
      />
      <path d="M353 279H413L404 325H362Z" fill="#f3a043" />
      <rect x="90" y="322" width="380" height="83" rx="8" fill="#14877b" />
      <path d="M85 324H475" stroke="#b2723f" strokeWidth="16" />
      <path d="M100 388H460" stroke="#51ba9d" strokeWidth="7" />
    </svg>
  );
}

function Pattern() {
  const motifs = ['kids', 'clothing', 'bike', 'ski'] as const;
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(5,1fr)',
        gridTemplateRows: 'repeat(3, 300px)',
        height: '100%',
      }}
    >
      {Array.from({ length: 15 }, (_, i) => {
        const kind = motifs[(i + Math.floor(i / 5)) % 4];
        return (
          <div key={i} style={{ background: colors[kind], padding: 36 }}>
            <MarketItem item={kind} />
          </div>
        );
      })}
    </div>
  );
}

function Cover({ id }: { id: EventCoverId }) {
  if (id === 'pattern') return <Pattern />;
  return (
    <div style={{ background: colors[id], height: '100%' }}>
      <svg viewBox="0 0 1600 900" fill="none" style={{ position: 'absolute', inset: 0 }}>
        <path d="M0 558Q262 398 679 599T1600 504V900H0Z" fill="white" opacity=".62" />
        <path d="M0 654Q328 776 847 581T1600 669V900H0Z" fill="#264668" opacity=".07" />
        {[125, 1373].map((x, i) => (
          <g key={x} transform={`translate(${x} ${i ? 240 : 347})`}>
            <path
              d="M-70 0a42 42 0 0 1 43-34a68 68 0 0 1 130 10a35 35 0 0 1 40 24Z"
              fill="white"
              opacity=".87"
            />
            <path d="M75 88q5 38 38 43q-33 5 -38 43q-5 -38 -38 -43q33 -5 38 -43" fill="#f5b039" />
          </g>
        ))}
      </svg>
      <div style={{ position: 'absolute', inset: '92px 270px 118px' }}>
        {id === 'market' ? <MarketStall /> : <MarketScene kind={id} />}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <>
    {EVENT_COVERS.map((id) => (
      <div key={id} className="cover" data-cover={id}>
        <Cover id={id} />
      </div>
    ))}
  </>
);
