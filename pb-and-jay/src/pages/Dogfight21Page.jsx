import { useState, useCallback, useEffect, useRef } from 'react';
import './Dogfight21Page.css';
import ArcadeMenu from '../components/ArcadeMenu';
import { PLANE_ART, rankLabel, buildDeck, shuffle } from '../data/planeDeck';

// Blackjack, but the target is random instead of a fixed 21.
//
// Jack/Queen/King (values 11-13) count as 10 for hit/stand/bust math, same
// as real blackjack — they keep their own art and corner rank for card
// identity, but the arithmetic treats them as 10. That "lots of 10s"
// clustering turned out to matter far more for getting blackjack-like odds
// than the target range does: simulating identical-strategy play, capping
// face cards lands around 40% player / 51% dealer / 9% push regardless of
// range, versus a lopsided ~65/31 with their raw plane values (2-13).
//
// The P-38 Lightning (value 14, "A") is this deck's Ace, and it's genuinely
// flexible — 11 unless that busts, then 1 — same soft-hand rule as real
// blackjack. A flat "always 11" isn't good enough here specifically because
// the target isn't fixed at 21 (it can roll up to 25), so a rigid Ace would
// overshoot a high target far more often than it would in real blackjack.
//
// A "blackjack" here means the opening 2 cards exactly match TODAY's target
// altitude, whatever it rolled — not fixed at 21. Since the best possible
// 2-card hand is 21 (Ace + 10-value) or, with two Aces left soft, 22, this
// is only reachable when the target rolls 21 or 22. The separate Side Bet
// on 21 lets you also wager on a classic natural (Ace + 10-value exactly)
// regardless of today's target — a soft 22 from two Aces does NOT count
// for the side bet, same as real blackjack never calling A+A a "21".
//
// MIN_TARGET stays at 21 and up (never lower): the best possible 2-card
// hand is 21 (Ace + a 10-value card), so a target of 21+ guarantees the
// opening deal can never bust before the player gets a single Hit/Stand
// decision — not just unlikely, structurally impossible.
const MIN_TARGET = 21;
const MAX_TARGET = 25;
const DEALER_STAND_MARGIN = 4; // dealer (and auto-play) stops hitting within this of target
const RESHUFFLE_THRESHOLD = 6; // keep a continuous shoe instead of running out mid-round

const STARTING_CHIPS = 100;
// Play-money bankroll persisted per device. Going bust resets it to
// STARTING_CHIPS so you can always play again.
const BANKROLL_KEY = 'dogfight21:bankroll';

function loadBankroll() {
  try {
    const n = parseInt(window.localStorage.getItem(BANKROLL_KEY), 10);
    return Number.isFinite(n) && n > 0 ? n : STARTING_CHIPS;
  } catch {
    return STARTING_CHIPS;
  }
}

function saveBankroll(chips) {
  try {
    window.localStorage.setItem(BANKROLL_KEY, String(chips > 0 ? chips : STARTING_CHIPS));
  } catch {
    /* storage unavailable (private mode / quota) — play on without saving */
  }
}
const BET_OPTIONS = [5, 10, 25, 50];
const AUTO_BET_AMOUNT = 10; // flat bet auto-play places each round
const BLACKJACK_PAYOUT = 1.5; // 3:2, same as a real table
const SIDE_BET_COST = 5;
// From a 52-card shoe (4 Aces, 16 ten-value cards), P(2-card hand is exactly
// one Ace + one 10-value card) = 2 * (4/52) * (16/51) ≈ 4.83%, or about
// 1-in-21. Fair (break-even) odds for that would be ~19.7:1 — 18:1 keeps
// a modest ~8% edge, in the same range real casino side bets use, rather
// than the old flat 10:1 (which worked out to an unreasonably harsh ~47%
// edge given how rare this actually is). Clearly above the main bet's 3:2
// blackjack payout, since this is a much narrower, lower-odds bet.
const SIDE_BET_PAYOUT = 18;
const SIDE_BET_ODDS_LABEL = '~1 in 21';

function rollTarget() {
  return MIN_TARGET + Math.floor(Math.random() * (MAX_TARGET - MIN_TARGET + 1));
}

function isAce(card) {
  return card.value === 14;
}

// Single-card display value (the dealer's shown up-card) — no hand context
// needed, so an Ace just shows at its usual high value.
function blackjackValue(card) {
  return isAce(card) ? 11 : Math.min(card.value, 10);
}

// Hand total against a specific target: every Ace starts counted as 11,
// then each is demoted to 1 (one at a time) for as long as the hand is
// over target and a soft Ace remains to demote.
function sumOf(hand, target) {
  let total = 0;
  let softAces = 0;
  for (const card of hand) {
    if (isAce(card)) {
      total += 11;
      softAces += 1;
    } else {
      total += Math.min(card.value, 10);
    }
  }
  while (total > target && softAces > 0) {
    total -= 10;
    softAces -= 1;
  }
  return total;
}

// A blackjack is an opening 2-card hand that lands exactly on today's
// target, whatever it rolled — the main-bet version of a natural.
function isNatural(hand, target) {
  return hand.length === 2 && sumOf(hand, target) === target;
}

// The side bet asks a narrower, target-independent question: would this
// opening hand count as a classic natural 21? Anchored at 21 specifically
// (not today's target), so e.g. two Aces are a soft 12 here, never a "21" —
// same as real blackjack never calling A+A a natural.
function isClassicTwentyOne(hand) {
  return hand.length === 2 && sumOf(hand, 21) === 21;
}

// Draws one card, reshuffling a fresh shoe onto the deck first if it's
// running low — mirrors a real table topping up from a shoe mid-shift.
function draw(deck) {
  const d = deck.length < RESHUFFLE_THRESHOLD ? [...deck, ...shuffle(buildDeck())] : deck;
  return { card: d[0], deck: d.slice(1) };
}

function dealHand(deck) {
  let d = deck;
  const hand = [];
  for (let i = 0; i < 2; i++) {
    const r = draw(d);
    d = r.deck;
    hand.push(r.card);
  }
  return { hand, deck: d };
}

// Deals a fresh round on top of the running match state (chips, log, round
// count, score tally) once a bet is already placed. A natural resolves
// immediately, same as an instant bust — neither needs a Hit/Stand decision.
function startRound(state) {
  const p = dealHand(state.deck);
  const d = dealHand(p.deck);
  const dealt = {
    ...state,
    deck: d.deck,
    target: rollTarget(),
    playerHand: p.hand,
    dealerHand: d.hand,
    phase: 'player-turn',
    ownRevealed: false,
  };
  if (sumOf(dealt.playerHand, dealt.target) > dealt.target) return resolveRound(dealt);
  if (isNatural(dealt.playerHand, dealt.target)) return resolveRound(dealt);
  return dealt;
}

// The player's own second card starts hidden, mirroring the dealer's hole
// card, until they choose to look at it.
function revealOwnHand(state) {
  if (state.phase !== 'player-turn' || state.ownRevealed) return state;
  return { ...state, ownRevealed: true };
}

// Betting happens before the cards are dealt, same as a real table — you
// can't see your hand and then decide what to risk on it. The side bet is
// optional and separate from the main bet's chip pool.
function placeBet(state, amount, wantsSideBet = false) {
  if (state.phase !== 'betting' || amount <= 0) return state;
  const sideBet = wantsSideBet ? SIDE_BET_COST : 0;
  if (amount + sideBet > state.chips) return state;
  return startRound({ ...state, bet: amount, sideBet });
}

// Ending the session on your own terms (rather than running out of chips)
// is the other half of giving the game real stakes — a win you can bank.
function cashOut(state) {
  if (state.phase !== 'betting') return state;
  return { ...state, phase: 'game-over', outcome: 'cashed-out' };
}

function initGame() {
  const startChips = loadBankroll();
  return {
    startChips,
    chips: startChips,
    bet: 0,
    sideBet: 0,
    deck: shuffle(buildDeck()),
    target: 0,
    playerHand: [],
    dealerHand: [],
    phase: 'betting',
    outcome: null,
    ownRevealed: false,
    log: [],
    round: 0,
    playerWins: 0,
    dealerWins: 0,
    pushes: 0,
  };
}

function nextRound(state) {
  if (state.phase !== 'round-over') return state;
  if (state.chips <= 0) return { ...state, phase: 'game-over', outcome: 'busted' };
  return { ...state, phase: 'betting', bet: 0, sideBet: 0 };
}

// Bust status is always derived from the hand/target, never passed in as a
// flag — that way a hand that was already over target when dealt resolves
// the same way as one that busted from a Hit.
function resolveRound(state) {
  const { target, playerHand, bet, sideBet = 0 } = state;
  const playerSum = sumOf(playerHand, target);
  const playerBusted = playerSum > target;
  const playerNatural = isNatural(playerHand, target);
  let deck = state.deck;
  let dealerHand = state.dealerHand;

  // A player natural is already a complete hand (real blackjack doesn't let
  // the dealer draw more cards chasing it) — everything else plays out the
  // dealer's hit/stand loop as usual.
  if (!playerBusted && !playerNatural) {
    let dealerSum = sumOf(dealerHand, target);
    while (dealerSum < target - DEALER_STAND_MARGIN) {
      const r = draw(deck);
      deck = r.deck;
      dealerHand = [...dealerHand, r.card];
      dealerSum = sumOf(dealerHand, target);
    }
  }
  const dealerSum = sumOf(dealerHand, target);
  const dealerNatural = isNatural(dealerHand, target);

  let winner;
  let msg;
  let chipDelta;
  if (playerBusted) {
    winner = 'dealer';
    msg = `You bust at ${playerSum} (target ${target}) — dealer wins`;
    chipDelta = -bet;
  } else if (playerNatural && dealerNatural) {
    winner = 'push';
    msg = `Both deal a natural ${target} — push`;
    chipDelta = 0;
  } else if (playerNatural) {
    winner = 'player';
    msg = `Blackjack! Natural ${target} pays 3:2 — you win`;
    chipDelta = Math.floor(bet * BLACKJACK_PAYOUT);
  } else if (dealerNatural) {
    winner = 'dealer';
    msg = `Dealer deals a natural ${target} — dealer wins`;
    chipDelta = -bet;
  } else if (dealerSum > target) {
    winner = 'player';
    msg = `Dealer busts at ${dealerSum} (target ${target}) — you win`;
    chipDelta = bet;
  } else if (playerSum > dealerSum) {
    winner = 'player';
    msg = `You hold ${playerSum}, dealer holds ${dealerSum} (target ${target}) — you win`;
    chipDelta = bet;
  } else if (dealerSum > playerSum) {
    winner = 'dealer';
    msg = `Dealer holds ${dealerSum}, you hold ${playerSum} (target ${target}) — dealer wins`;
    chipDelta = -bet;
  } else {
    winner = 'push';
    msg = `Both land on ${playerSum} (target ${target}) — push`;
    chipDelta = 0;
  }

  // The side bet is judged independently of the main hand's win/loss — it's
  // only asking whether the opening deal was a classic natural 21.
  let sideBetHit = false;
  if (sideBet > 0) {
    sideBetHit = isClassicTwentyOne(playerHand);
    const sideBetDelta = sideBetHit ? sideBet * SIDE_BET_PAYOUT : -sideBet;
    chipDelta += sideBetDelta;
    msg += sideBetHit
      ? ` · Side bet on 21 hits! +${sideBetDelta}`
      : ` · Side bet on 21 misses (-${sideBet})`;
  }

  const round = state.round + 1;
  const chips = state.chips + chipDelta;
  const entry = { id: round, round, target, playerSum, dealerSum, playerBusted, winner, msg, bet, sideBet, sideBetHit, chipDelta };

  return {
    ...state,
    deck,
    dealerHand,
    chips,
    phase: 'round-over',
    log: [...state.log, entry].slice(-60),
    round,
    playerWins: state.playerWins + (winner === 'player' ? 1 : 0),
    dealerWins: state.dealerWins + (winner === 'dealer' ? 1 : 0),
    pushes: state.pushes + (winner === 'push' ? 1 : 0),
  };
}

function playerHit(state) {
  if (state.phase !== 'player-turn') return state;
  const { card, deck } = draw(state.deck);
  const playerHand = [...state.playerHand, card];
  const next = { ...state, deck, playerHand };
  return sumOf(playerHand, state.target) > state.target ? resolveRound(next) : next;
}

function playerStand(state) {
  if (state.phase !== 'player-turn') return state;
  return resolveRound(state);
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function Dogfight21Page() {
  const [game, setGame] = useState(initGame);
  const [autoPlay, setAutoPlay] = useState(false);
  const [speed, setSpeed] = useState(900);
  const [sideBetSelected, setSideBetSelected] = useState(false);
  const logRef = useRef(null);

  // Bank the balance whenever it changes (only moves when a round resolves).
  useEffect(() => {
    saveBankroll(game.chips);
  }, [game.chips]);

  const revealHand = () => {
    if (autoPlay) return;
    setGame((prev) => revealOwnHand(prev));
  };

  const placeBetClick = (amount) => {
    if (autoPlay) return;
    setGame((prev) => placeBet(prev, amount, sideBetSelected));
    setSideBetSelected(false);
  };

  const cashOutClick = () => {
    if (autoPlay) return;
    setGame((prev) => cashOut(prev));
  };

  const hit = () => {
    if (autoPlay) return;
    setGame((prev) => playerHit(prev));
  };

  const stand = () => {
    if (autoPlay) return;
    setGame((prev) => playerStand(prev));
  };

  const nextRoundClick = () => {
    if (autoPlay) return;
    setGame((prev) => nextRound(prev));
  };

  const restart = () => {
    setAutoPlay(false);
    setGame(initGame());
  };

  // Auto-play: place a flat bet, reveal the hidden card first (its own
  // tick, so the flip is still visible), then hit while below the dealer's
  // own stopping threshold, stand otherwise, then move on once a round
  // resolves. Stops itself once the session ends (busted out or cashed out).
  const autoStep = useCallback(() => {
    setGame((prev) => {
      if (prev.phase === 'betting') return placeBet(prev, Math.min(AUTO_BET_AMOUNT, prev.chips));
      if (prev.phase === 'round-over') return nextRound(prev);
      if (prev.phase === 'game-over') return prev;
      if (!prev.ownRevealed) return revealOwnHand(prev);
      const sum = sumOf(prev.playerHand, prev.target);
      if (sum < prev.target - DEALER_STAND_MARGIN) return playerHit(prev);
      return playerStand(prev);
    });
  }, []);

  useEffect(() => {
    if (!autoPlay) return;
    const id = setInterval(autoStep, speed);
    return () => clearInterval(id);
  }, [autoPlay, speed, autoStep]);

  useEffect(() => {
    if (game.phase === 'game-over') setAutoPlay(false);
  }, [game.phase]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [game.log.length]);

  const { target, playerHand, dealerHand, phase, log, playerWins, dealerWins, pushes, ownRevealed, chips, bet, sideBet, outcome } = game;
  const playerSum = sumOf(playerHand, target);
  const revealed = phase === 'round-over';
  const dealerSum = sumOf(dealerHand, target);
  const decided = playerWins + dealerWins;
  const playerPct = decided > 0 ? (playerWins / decided) * 100 : 50;
  const lastEntry = log[log.length - 1];
  const speedLabel = speed <= 350 ? 'Fast' : speed <= 900 ? 'Normal' : 'Slow';

  return (
    <div className="dogfight21-page min-h-screen bg-[var(--color-br-alt)] text-white p-6">
      <div className="max-w-2xl mx-auto space-y-5">

        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-widest uppercase text-emerald-400">Dogfight 21</h1>
            <p className="text-xs text-white uppercase tracking-widest mt-0.5">
              Push your luck to a random target altitude
              {game.round > 0 && <span className="ml-3 text-white">Round {game.round}</span>}
            </p>
          </div>
          <ArcadeMenu />
        </div>

        {/* Chip stack — the actual stake: what you're playing for */}
        <div className="dogfight21-chips">
          <span className="text-[10px] uppercase tracking-widest text-white/60">Chips</span>
          <span className="text-3xl font-bold text-amber-400">{chips}</span>
          {bet > 0 && phase !== 'betting' && (
            <span className="text-xs text-white/60 ml-auto">
              Bet {bet}
              {sideBet > 0 && ` + Side ${sideBet}`}
            </span>
          )}
        </div>

        {phase === 'game-over' && (
          <div className="dogfight21-result border rounded-lg p-5 text-center border-amber-600 bg-amber-950/20">
            <div className="text-amber-400 text-lg font-bold tracking-widest uppercase">
              {outcome === 'cashed-out' ? 'Cashed Out' : 'Busted Out'}
            </div>
            <div className="text-xs text-white mt-1">
              Finished with {chips} chip{chips === 1 ? '' : 's'} ({chips >= game.startChips ? '+' : ''}
              {chips - game.startChips} from your {game.startChips} start)
            </div>
            <button
              onClick={restart}
              className="mt-4 w-full py-2.5 px-5 bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] uppercase tracking-widest rounded font-semibold transition-colors"
            >
              Play Again
            </button>
          </div>
        )}

        {phase === 'betting' && (
          <div className="dogfight21-target">
            <div className="w-full">
              <div className="text-[10px] uppercase tracking-widest text-white/60 mb-2">Place Your Bet</div>
              <div className="flex flex-wrap gap-2">
                {BET_OPTIONS.filter((amount) => amount + (sideBetSelected ? SIDE_BET_COST : 0) <= chips).map((amount) => (
                  <button
                    key={amount}
                    onClick={() => placeBetClick(amount)}
                    disabled={autoPlay}
                    className="py-2 px-4 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-[11px] uppercase tracking-widest rounded font-semibold transition-colors"
                  >
                    {amount}
                  </button>
                ))}
                <button
                  onClick={() => placeBetClick(chips - (sideBetSelected ? SIDE_BET_COST : 0))}
                  disabled={autoPlay}
                  className="py-2 px-4 border border-[var(--color-border)] bg-[var(--color-surface2)] hover:border-emerald-500 disabled:opacity-50 text-white text-[11px] uppercase tracking-widest rounded transition-colors"
                >
                  All In
                </button>
              </div>

              {chips >= SIDE_BET_COST && (
                <button
                  onClick={() => setSideBetSelected((v) => !v)}
                  disabled={autoPlay}
                  className={`mt-3 w-full py-2 px-4 border disabled:opacity-50 text-[11px] uppercase tracking-widest rounded transition-colors ${
                    sideBetSelected
                      ? 'border-amber-500 bg-amber-950/40 text-amber-400'
                      : 'border-[var(--color-border)] bg-[var(--color-surface2)] text-white/70 hover:border-amber-600'
                  }`}
                >
                  {sideBetSelected ? '✓ ' : ''}
                  Side Bet: Classic 21 ({SIDE_BET_COST} chips, {SIDE_BET_ODDS_LABEL}, pays {SIDE_BET_PAYOUT}:1)
                </button>
              )}

              <button
                onClick={cashOutClick}
                disabled={autoPlay}
                className="mt-3 w-full py-2 px-4 border border-amber-700 bg-transparent hover:bg-amber-950/30 disabled:opacity-50 text-amber-400 text-[11px] uppercase tracking-widest rounded transition-colors"
              >
                Cash Out
              </button>
            </div>
          </div>
        )}

        {(phase === 'player-turn' || phase === 'round-over') && (
          <>
        {/* Match record bar */}
        <div>
          <div className="flex justify-between text-[10px] uppercase tracking-widest text-white mb-1.5">
            <span className="text-emerald-400">You · {playerWins}</span>
            <span>Match Record{pushes > 0 && ` · ${pushes} push${pushes === 1 ? '' : 'es'}`}</span>
            <span>Dealer · {dealerWins}</span>
          </div>
          <div className="h-2.5 bg-[var(--color-surface2)] rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 rounded-full transition-all duration-500 ease-out"
              style={{ width: `${playerPct}%` }}
            />
          </div>
        </div>

        {/* Target altitude */}
        <div className="dogfight21-target">
          <span className="text-[10px] uppercase tracking-widest text-white/60">Target Altitude</span>
          <span className="text-3xl font-bold text-emerald-400">{target}</span>
        </div>

        {/* Hands — dealer on top, you underneath, so the dealer's standing
            (or hole card) is the first thing you check before deciding */}
        <div className="relative space-y-4">
          <div>
            <div className="text-[10px] uppercase tracking-widest text-white mb-2">
              Dealer's Hand — {revealed ? `Total ${dealerSum}` : `Showing ${blackjackValue(dealerHand[0])}`}
            </div>
            <div className="flex flex-wrap gap-2">
              {dealerHand.map((card, i) => {
                const hidden = !revealed && i === 1;
                return (
                  <div key={i} className="dogfight21-card-wrap">
                    {hidden ? (
                      <div className="dogfight21-card-back">?</div>
                    ) : (
                      PLANE_ART[card.name] && (
                        <div className="dogfight21-card-art-wrap">
                          <img src={PLANE_ART[card.name]} alt="" className="dogfight21-card-art" />
                          <span className="dogfight21-card-rank">{rankLabel(card.value)}</span>
                        </div>
                      )
                    )}
                    <div className="text-[9px] uppercase tracking-widest text-white/70 truncate">
                      {hidden ? 'Hidden' : card.name}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-widest text-white mb-2">
              Your Hand —{' '}
              {!ownRevealed && phase === 'player-turn'
                ? 'Tap your hidden card'
                : playerSum > target
                ? <span className="text-red-400">Bust at {playerSum}</span>
                : `Total ${playerSum}`}
            </div>
            <div className="flex flex-wrap gap-2">
              {playerHand.map((card, i) => {
                const hidden = phase === 'player-turn' && i === 1 && !ownRevealed;
                return (
                  <div key={i} className="dogfight21-card-wrap">
                    {hidden ? (
                      <button
                        type="button"
                        onClick={revealHand}
                        disabled={autoPlay}
                        aria-label="Reveal your hidden card"
                        className="dogfight21-card-back dogfight21-card-back--reveal"
                      >
                        ?
                      </button>
                    ) : (
                      PLANE_ART[card.name] && (
                        <div className="dogfight21-card-art-wrap">
                          <img src={PLANE_ART[card.name]} alt="" className="dogfight21-card-art" />
                          <span className="dogfight21-card-rank">{rankLabel(card.value)}</span>
                        </div>
                      )
                    )}
                    <div className="text-[9px] uppercase tracking-widest text-white/70 truncate">
                      {hidden ? 'Tap to reveal' : card.name}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Win/Bust/Lose/Push stamp over the cards — the "Round result"
              box below still has the full message; this is the at-a-glance
              version you see without reading it. A side-bet hit takes over
              the stamp entirely — landing a classic 21 is the headline of
              the round regardless of how the main hand itself finished. */}
          {phase === 'round-over' && lastEntry && (
            <div
              className={`dogfight21-stamp ${
                lastEntry.sideBetHit
                  ? 'dogfight21-stamp--blackjack'
                  : lastEntry.playerBusted
                  ? 'dogfight21-stamp--bust'
                  : lastEntry.winner === 'player'
                  ? 'dogfight21-stamp--win'
                  : lastEntry.winner === 'dealer'
                  ? 'dogfight21-stamp--lose'
                  : 'dogfight21-stamp--push'
              }`}
            >
              {lastEntry.sideBetHit
                ? 'Blackjack!'
                : lastEntry.playerBusted
                ? 'Bust'
                : lastEntry.winner === 'player'
                ? 'Win'
                : lastEntry.winner === 'dealer'
                ? 'Lose'
                : 'Push'}
            </div>
          )}
        </div>

        {/* Reveal, then Hit / Stand */}
        {phase === 'player-turn' && !ownRevealed && (
          <button
            onClick={revealHand}
            disabled={autoPlay}
            className="w-full py-2.5 px-5 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-[11px] uppercase tracking-widest rounded font-semibold transition-colors"
          >
            Reveal Your Hand
          </button>
        )}
        {phase === 'player-turn' && ownRevealed && (
          <div className="flex gap-3">
            <button
              onClick={hit}
              disabled={autoPlay}
              className="flex-1 py-2.5 px-5 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-[11px] uppercase tracking-widest rounded font-semibold transition-colors"
            >
              Hit
            </button>
            <button
              onClick={stand}
              disabled={autoPlay}
              className="flex-1 py-2.5 px-5 border border-[var(--color-border)] bg-[var(--color-surface2)] hover:border-emerald-500 disabled:opacity-50 text-white text-[11px] uppercase tracking-widest rounded transition-colors"
            >
              Stand
            </button>
          </div>
        )}

        {/* Round result */}
        {phase === 'round-over' && lastEntry && (
          <div
            className={`dogfight21-result border rounded-lg p-4 ${
              lastEntry.winner === 'player'
                ? 'border-emerald-700 bg-emerald-950/20'
                : lastEntry.winner === 'dealer'
                ? 'border-red-800 bg-red-950/20'
                : 'border-[var(--color-border)] bg-[var(--color-surface2)]'
            }`}
          >
            <div className="text-xs text-white">{lastEntry.msg}</div>
            {!autoPlay && (
              <button
                onClick={nextRoundClick}
                className="mt-3 w-full py-2.5 px-5 bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] uppercase tracking-widest rounded font-semibold transition-colors"
              >
                {chips <= 0 ? 'See Results' : 'Place Next Bet'}
              </button>
            )}
          </div>
        )}
          </>
        )}

        {/* Battle log */}
        {log.length > 1 && (
          <div>
            <div className="text-[10px] uppercase tracking-widest text-white mb-2">Battle Log</div>
            <div
              ref={logRef}
              className="h-44 overflow-y-auto bg-[var(--color-surface2)] border border-[var(--color-border)] rounded-lg divide-y divide-[var(--color-border)]"
            >
              {log.map((entry) => (
                <div key={entry.id} className="flex items-center gap-2.5 px-3 py-1.5 text-[11px]">
                  <span className="text-white w-7 flex-shrink-0 font-mono text-right">{entry.round}</span>
                  <span
                    className={`flex-shrink-0 w-1.5 h-1.5 rounded-full ${
                      entry.winner === 'player' ? 'bg-emerald-500' : entry.winner === 'dealer' ? 'bg-white/40' : 'bg-amber-500'
                    }`}
                  />
                  <span className="flex-1 truncate text-white">{entry.msg}</span>
                  <span
                    className={`flex-shrink-0 font-mono text-[10px] tabular-nums ${
                      entry.chipDelta > 0 ? 'text-emerald-400' : entry.chipDelta < 0 ? 'text-red-400' : 'text-white/50'
                    }`}
                  >
                    {entry.chipDelta > 0 ? '+' : ''}
                    {entry.chipDelta}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {phase !== 'game-over' && (
            <button
              onClick={() => setAutoPlay((v) => !v)}
              className={`py-2.5 px-5 text-[11px] uppercase tracking-widest rounded font-semibold transition-colors ${
                autoPlay ? 'bg-red-800 hover:bg-red-700 text-white' : 'bg-emerald-700 hover:bg-emerald-600 text-white'
              }`}
            >
              {autoPlay ? 'Stop' : 'Auto Play'}
            </button>
          )}

          <button
            onClick={restart}
            className="py-2.5 px-5 border border-[var(--color-border)] bg-[var(--color-surface2)] hover:border-[var(--color-accent)] text-white text-[11px] uppercase tracking-widest rounded transition-colors"
          >
            Restart
          </button>

          {phase !== 'game-over' && (
            <div className="flex items-center gap-2 ml-auto">
              <span className="text-[10px] uppercase tracking-widest text-white">Speed</span>
              <input
                type="range"
                min={200}
                max={2000}
                step={100}
                value={2200 - speed}
                onChange={(e) => setSpeed(2200 - Number(e.target.value))}
                className="w-24 accent-emerald-500"
              />
              <span className="text-[10px] text-white w-10">{speedLabel}</span>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
