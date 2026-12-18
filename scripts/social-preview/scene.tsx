/* eslint-disable react-refresh/only-export-components -- a page of its own, not hot-reloaded */
// The preview image of links to bazarpro.de and of the GitHub repository, rendered by
// render.mjs. Two layouts: 1200x630 (Open Graph) and 1280x640 (GitHub).
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-800.css';
import '@fontsource/bricolage-grotesque/700.css';
import '@fontsource/bricolage-grotesque/800.css';
import '../../src/styles/index.css';
import QRCode from 'qrcode';
import { createRoot } from 'react-dom/client';
import { Code2, Printer, ReceiptText, ScanLine } from 'lucide-react';
import { BrandMark } from '../../src/components/layout/BrandMark';
import i18n from '../../src/i18n';
import { MarketScene } from '../../src/components/illustrations/MarketScene';

const FEATURES = [
  { icon: Printer, text: 'QR-Etiketten' },
  { icon: ScanLine, text: 'Handy-Kasse' },
  { icon: ReceiptText, text: 'Abrechnung' },
];

const markets = [
  ['kids', 'Kinderbasar'],
  ['clothing', 'Kleiderbasar & Flohmarkt'],
  ['ski', 'Skibasar'],
  ['bike', 'Fahrradbörse'],
] as const;

const qr = await QRCode.toDataURL('https://bazarpro.de/', {
  errorCorrectionLevel: 'Q',
  scale: 5,
  margin: 4,
  color: { dark: '#0f172a' },
});

function AllMarkets() {
  return (
    <div
      data-preview="markets"
      className="h-[640px] w-[1280px] px-[54px] text-slate-900"
      style={{
        fontFamily: 'Inter, sans-serif',
        background: 'linear-gradient(170deg, white 35%, #eff4ff)',
      }}
    >
      <div className="flex items-center justify-between px-4 pt-12">
        <div>
          <div className="flex items-center gap-3 font-display text-[46px] font-extrabold tracking-tight">
            <BrandMark className="h-16 w-16" />
            <span>
              Bazar<span className="text-primary">Pro</span>
            </span>
            <span className="ml-4 flex items-center gap-2 font-sans text-[21px] font-semibold tracking-normal text-slate-500">
              <Code2 /> Open Source
            </span>
          </div>
          <h1 className="mt-4 font-display text-[76px] font-extrabold leading-tight tracking-[-0.045em]">
            Dein Basar. <span className="text-primary">Einfach digital.</span>
          </h1>
          <p className="mt-2 text-[28px] font-medium text-slate-600">
            QR-Etiketten, Kasse und Abrechnung
          </p>
        </div>
        <div className="flex flex-col items-center font-display text-[24px] font-bold text-primary">
          <img
            src={qr}
            alt="https://bazarpro.de/"
            className="rounded-2xl border border-slate-200"
          />
          <span className="mt-1">bazarpro.de</span>
        </div>
      </div>
      <div className="mt-10 grid grid-cols-4 text-center font-display text-[24px] font-bold tracking-tight">
        {markets.map(([kind, name]) => (
          <div key={kind}>
            <MarketScene kind={kind} />
            {name}
          </div>
        ))}
      </div>
    </div>
  );
}

function Scene({ width, height, github }: { width: number; height: number; github: boolean }) {
  if (github) {
    return (
      <div
        data-preview="github"
        className="relative flex items-center overflow-hidden text-slate-900"
        style={{
          width,
          height,
          fontFamily: 'Inter, sans-serif',
          background: 'linear-gradient(165deg, white 32%, #eff4ff)',
        }}
      >
        <div className="relative z-10 ml-[76px]">
          <div className="mb-12 flex items-center gap-3 font-display text-[46px] font-extrabold tracking-tight">
            <BrandMark className="h-16 w-16" />
            <span>
              Bazar<span className="text-primary">Pro</span>
            </span>
          </div>
          <h1 className="whitespace-nowrap font-display text-[88px] font-extrabold leading-[1.02] tracking-[-0.045em]">
            Dein Basar.
            <br />
            <span className="text-primary">Einfach digital.</span>
          </h1>
          <p className="mt-8 text-[27px] font-medium text-slate-600">
            QR-Etiketten, Kasse und Abrechnung
          </p>
          <div className="mt-12 flex items-center gap-3 text-[23px] font-semibold text-primary">
            <Code2 className="h-7 w-7" /> Open Source
            <span className="mx-1 text-slate-400">·</span> bazarpro.de
          </div>
        </div>
        <div className="absolute right-[28px] w-[574px]">
          <MarketScene kind="kids" />
        </div>
      </div>
    );
  }
  return (
    <div
      data-preview="og"
      className="relative flex items-center overflow-hidden bg-white text-zinc-900"
      style={{ width, height, fontFamily: 'Inter, sans-serif' }}
    >
      {/* Soft blue light and the dot grid of the landing page */}
      <div className="absolute -left-40 -top-40 h-[34rem] w-[34rem] rounded-full bg-blue-100/80 blur-3xl" />
      <div className="absolute -bottom-48 right-0 h-[36rem] w-[40rem] rounded-full bg-blue-100/70 blur-3xl" />
      <div
        className="absolute inset-0 opacity-60"
        style={{
          backgroundImage: 'radial-gradient(rgb(24 24 27 / 0.12) 1px, transparent 1px)',
          backgroundSize: '22px 22px',
        }}
      />

      <div className="relative z-10 flex h-full flex-1 flex-col justify-center pl-[72px] pr-4">
        <div className="mb-9 flex items-center gap-3">
          <BrandMark className="h-14 w-14" />
          <span className="font-display text-[36px] font-extrabold tracking-tight">
            Bazar<span className="text-primary">Pro</span>
          </span>
        </div>
        <h1
          className="whitespace-nowrap font-display font-extrabold leading-[1.08] tracking-[-0.02em]"
          style={{ fontSize: 54 }}
        >
          Second-Hand-Basare
          <br />
          <span className="relative text-primary">
            ohne
            <span className="absolute -bottom-1 left-0 h-[5px] w-full rounded-full bg-tag" />
          </span>{' '}
          Zettelwirtschaft
        </h1>
        <p className="mt-6 max-w-[34rem] text-[24px] leading-snug text-zinc-600">
          Für Kinderbasare, Flohmärkte und Fahrradbörsen.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          {FEATURES.map(({ icon: Icon, text }) => (
            <span
              key={text}
              className="flex items-center gap-2 rounded-full border border-zinc-200 bg-white/90 px-4 py-2 text-[19px] font-medium shadow-sm"
            >
              <Icon className="h-5 w-5 text-primary" />
              {text}
            </span>
          ))}
        </div>
        <p className="mt-9 flex items-center gap-2 text-[19px] font-medium text-zinc-500">
          bazarpro.de
        </p>
      </div>

      <div className="relative z-10 shrink-0 pr-12" style={{ width: 540 }}>
        <MarketScene kind="bike" />
      </div>
    </div>
  );
}

await i18n.changeLanguage('de');
createRoot(document.getElementById('root')!).render(
  <div className="flex flex-col items-start gap-8">
    <AllMarkets />
    <Scene width={1200} height={630} github={false} />
    <Scene width={1280} height={640} github />
  </div>
);
