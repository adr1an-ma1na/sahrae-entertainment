import { memo, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Info, Play, RotateCcw, Shuffle, Sparkles, Swords } from 'lucide-react';
import MediaRow from './MediaRow';
import { discoverWith, getImageUrl, type MediaItem } from '../services/tmdb';
import { TIMES } from '../services/discoverCore';
import { APPETITE, COMPANY, QUESTIONS, STEPS, consultQuery, moodsFor, rankConsult, settle, summary, widerQuery, type Consult, type Step } from '../services/conciergeCore';
import { t } from '../i18n';
import FaceOff from './FaceOff';
import { pickContenders, readSeen } from '../services/faceoff';

/**
 * The Concierge (owner, 2026-12-08: "not premium in decision making ... better probing").
 * A consultation, one question at a time: who is watching, how long, the mood, familiar or
 * a find (conciergeCore.ts). Then one pick with its reasons in words, two more behind it,
 * and the rest that fit. The answers are remembered: next time it opens on the pick, with
 * the answers above it, any of which can be changed with a tap.
 */

const KEY = 'sahrae.concierge.v2';
const OLD_KEY = 'sahrae.quickPick.v1';

function load(): { c: Consult; asked: boolean } {
  try {
    const v2 = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v2) return { c: settle(v2), asked: true };
    const v1 = JSON.parse(localStorage.getItem(OLD_KEY) || '{}');
    return { c: settle(v1), asked: false };
  } catch { return { c: settle({}), asked: false }; }
}

function QuickPick({ onPlay }: { onPlay: (id: number, type: 'movie' | 'tv', startInInfo?: boolean) => void }) {
  const [{ c: init, asked }] = useState(load);
  const [c, setC] = useState<Consult>(init);
  // The question being asked, or null for the pick. A first visit starts at the first question.
  const [step, setStep] = useState<Step | null>(asked ? null : 'company');
  // While going through all four in order (first time, or Start over); a single change returns to the pick.
  const [walk, setWalk] = useState(!asked);
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [nth, setNth] = useState(0);
  const [faceoff, setFaceoff] = useState(false);
  const q = useMemo(() => consultQuery(c), [c]);

  useEffect(() => {
    if (step !== null) return;
    let live = true;
    setItems(null); setNth(0);
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* not remembered */ }
    (async () => {
      let list = await discoverWith(q.type, q.params).catch(() => [] as MediaItem[]);
      // Too narrow (a hidden gem for the family in 30 minutes): widen, the strict ones first.
      if (list.length < 6) {
        const w = widerQuery(c);
        const more = await discoverWith(w.type, w.params).catch(() => [] as MediaItem[]);
        const ids = new Set(list.map((m) => m.id));
        list = [...list, ...more.filter((m) => !ids.has(m.id))];
      }
      if (live) setItems(list);
    })();
    return () => { live = false; };
    // q is derived from c.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c, step]);

  const ranked = useMemo(() => (items ? rankConsult(items, c, readSeen()) : []), [items, c]);
  const pick = ranked.length ? ranked[nth % Math.min(3, ranked.length)] : null;
  const rest = ranked.filter((r) => r !== pick).map((r) => r.item);
  const canFaceoff = !!items && pickContenders(items, readSeen()).length >= 2;

  const answer = (patch: Partial<Consult>) => {
    const next = settle({ ...c, ...patch });
    setC(next);
    const i = STEPS.indexOf(step!);
    if (walk && i < STEPS.length - 1) setStep(STEPS[i + 1]);
    else { setStep(null); setWalk(false); }
  };
  const back = () => {
    const i = STEPS.indexOf(step!);
    if (walk && i > 0) setStep(STEPS[i - 1]);
    else { setStep(null); setWalk(false); }
  };

  const options: { id: string; label: string; hint?: string; on: boolean; go: () => void }[] =
    step === 'company' ? COMPANY.map((x) => ({ id: x.id, label: t(x.label), hint: x.hint, on: c.company === x.id, go: () => answer({ company: x.id }) }))
    : step === 'time' ? TIMES.map((x) => ({ id: String(x.id), label: t(x.label), hint: x.id <= 60 ? 'An episode or two' : x.id === 999 ? 'An epic' : 'A film', on: c.time === x.id, go: () => answer({ time: x.id }) }))
    : step === 'mood' ? moodsFor(c.company).map((x) => ({ id: x.id, label: t(x.label), on: c.mood === x.id, go: () => answer({ mood: x.id }) }))
    : step === 'appetite' ? APPETITE.map((x) => ({ id: x.id, label: t(x.label), hint: x.hint, on: c.appetite === x.id, go: () => answer({ appetite: x.id }) }))
    : [];

  return (
    <section className="concierge mt-6 mx-4 md:mx-12 lux-spot p-5 md:p-8 relative overflow-hidden">
      {step !== null ? (
        <div className="relative">
          <div className="flex items-center justify-between gap-3 mb-2">
            <p className="lux-kicker"><Sparkles className="w-3.5 h-3.5" />Concierge</p>
            <div className="flex items-center gap-1.5" aria-label={`Question ${STEPS.indexOf(step) + 1} of ${STEPS.length}`}>
              {STEPS.map((s, i) => <span key={s} className={`h-1.5 rounded-full transition-all duration-300 ${s === step ? 'w-6 bg-[rgb(var(--acc-rgb))]' : i < STEPS.indexOf(step) ? 'w-1.5 bg-[rgb(var(--acc-rgb)/.6)]' : 'w-1.5 bg-white/20'}`} />)}
            </div>
          </div>
          <h2 className="lux-title concierge-q text-3xl md:text-5xl pb-1 mb-5" aria-live="polite">{t(QUESTIONS[step])}</h2>
          <div className={`grid gap-2.5 md:gap-3 ${options.length > 5 ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4' : options.length === 5 ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-2 md:grid-cols-4'}`}>
            {options.map((o) => (
              <button key={o.id} type="button" onClick={o.go} data-tv-focusable aria-pressed={o.on} className="concierge-opt text-left">
                <span className="block text-[15px] md:text-base font-bold text-white">{o.label}</span>
                {o.hint && <span className="block text-xs text-zinc-400 mt-0.5">{o.hint}</span>}
                {o.on && <Check aria-hidden className="absolute top-3 right-3 w-4 h-4 text-[rgb(var(--acc-rgb))]" />}
              </button>
            ))}
          </div>
          {(STEPS.indexOf(step) > 0 || !walk) && (
            <button type="button" onClick={back} data-tv-focusable className="mt-4 h-9 px-3 -ml-3 rounded-full text-sm text-zinc-300 hover:text-white flex items-center gap-1.5">
              <ArrowLeft className="w-4 h-4" />{walk ? 'Back' : 'Back to the pick'}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="lux-kicker mb-2"><Sparkles className="w-3.5 h-3.5" />Concierge</p>
              <h2 className="lux-title text-2xl md:text-4xl pb-1">{t('Our pick for you')}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canFaceoff && (
                <button type="button" onClick={() => setFaceoff(true)} data-tv-focusable
                  className="btn-glass px-4 py-2 text-sm font-bold flex items-center gap-2 rounded-full"><Swords className="w-4 h-4" /> {t("Can't decide? Face-off")}</button>
              )}
            </div>
          </div>
          {/* The answers, each a way back to its question. */}
          <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 scrollbar-hide">
            {summary(c).map((label, i) => (
              <button key={STEPS[i]} type="button" onClick={() => { setWalk(false); setStep(STEPS[i]); }} data-tv-focusable className="lux-chip shrink-0" aria-label={`${label}, change`}>{t(label)}</button>
            ))}
            <button type="button" onClick={() => { setWalk(true); setStep('company'); }} data-tv-focusable className="shrink-0 h-8 px-3 rounded-full text-xs text-zinc-300 hover:text-white flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5" />{t('Start over')}
            </button>
          </div>

          {items === null ? (
            <div className="mt-5 skeleton w-full aspect-[16/9] md:aspect-[21/8] rounded-2xl" />
          ) : !pick ? (
            <p className="mt-5 text-sm text-zinc-400">Nothing well-rated fits all of that. Try a little more time, another mood, or a crowd favourite.</p>
          ) : (
            <article className="concierge-pick mt-5 relative rounded-2xl overflow-hidden" key={pick.item.id}>
              {pick.item.backdrop_path && <img src={getImageUrl(pick.item.backdrop_path, 'w1280')} alt="" className="absolute inset-0 w-full h-full object-cover" />}
              <div className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/60 to-black/10" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
              <div className="relative p-5 md:p-8 min-h-[300px] md:min-h-[340px] flex flex-col justify-end max-w-2xl">
                <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-amber-300/90 mb-2">
                  {nth % Math.min(3, ranked.length) === 0 ? 'First choice' : `Choice ${(nth % Math.min(3, ranked.length)) + 1} of ${Math.min(3, ranked.length)}`}
                  {(pick.item.release_date || pick.item.first_air_date) ? ` · ${(pick.item.release_date || pick.item.first_air_date || '').slice(0, 4)}` : ''}
                </p>
                <h3 className="sauti-serif text-3xl md:text-5xl text-white leading-[1.02]">{pick.item.title || pick.item.name}</h3>
                <ul className="mt-3 space-y-1.5">
                  {pick.reasons.slice(0, 4).map((r) => (
                    <li key={r} className="flex items-start gap-2 text-sm text-zinc-200"><Check className="w-4 h-4 mt-0.5 shrink-0 text-amber-300" />{r}</li>
                  ))}
                </ul>
                <div className="mt-5 flex flex-wrap items-center gap-2.5">
                  <button type="button" onClick={() => onPlay(pick.item.id, q.type)} data-tv-focusable className="lux-btn px-6 py-2.5 text-sm"><Play className="w-4 h-4 fill-current" /> {t('Play')}</button>
                  <button type="button" onClick={() => onPlay(pick.item.id, q.type, true)} data-tv-focusable className="btn-glass px-4 py-2.5 text-sm rounded-full flex items-center gap-2"><Info className="w-4 h-4" /> {t('Details')}</button>
                  {ranked.length > 1 && (
                    <button type="button" onClick={() => setNth((n) => n + 1)} data-tv-focusable className="h-10 px-4 rounded-full text-sm text-white/90 hover:bg-white/10 flex items-center gap-2"><Shuffle className="w-4 h-4" /> {t('Another pick')}</button>
                  )}
                </div>
              </div>
            </article>
          )}
          {rest.length > 0 && <div className="-mb-6"><MediaRow bare title="More that fit" items={rest} onPlay={onPlay} defaultType={q.type} /></div>}
        </>
      )}
      {faceoff && items && <FaceOff pool={items} type={q.type} onPlay={onPlay} onClose={() => setFaceoff(false)} />}
    </section>
  );
}

/** Drawn again only when its own titles change, not whenever Home is. */
export default memo(QuickPick);
