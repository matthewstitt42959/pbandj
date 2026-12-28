import React, { useRef, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useGame } from '../context/GameContext';
import StatsTab from '../components/Tabs/StatsTab';
import InventoryTab from '../components/Tabs/InventoryTab';
import SpellsTab from '../components/Tabs/SpellsTab';
import ConditionsTab from '../components/Tabs/ConditionsTab';
import EncounterLog from '../components/EncounterLog';
import PostComposer from '../components/PostComposer';
import DiceRoller from '../components/DiceRoller';
import SiteOpediaPanel from '../components/SiteOpediaPanel';
import { checkAIStatus } from '../services/aiDM';
import AiUnlockModal from '../components/AiUnlockModal';
import { KOFI_URL } from '../lib/support';
import { useAuth } from '../context/AuthContext';
import DmAssist from '../components/DmAssist';
import { useFight } from '../components/fight/useFight';
import QuestBar from '../components/stash/QuestBar';
import { SEEK_TRADER } from '../data/shop';
import Shop from '../components/stash/Shop';
import { useStash } from '../components/stash/useStash';
import Sleep from '../components/Sleep';
import PartyStrip, { HpBar, condition } from '../components/PartyStrip';
import PartySetup from '../components/PartySetup';
import { picksLeft } from '../utils/spellPicks';
import LevelUp from '../components/LevelUp';
import FightScene from '../components/fight/FightScene';
import FightStart from '../components/fight/FightStart';
import { Waiting, YourTurn } from '../components/fight/FightTurn';
import './Gameboard.css';
import '../components/fight/Fight.css';

/** How long a finished fight stays on the screen. */
const FIGHT_SHOWN_FOR = 24 * 60 * 60 * 1000;

const TABS = [
  { id: 'stats', label: 'Stats' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'spells', label: 'Spells' },
  { id: 'conditions', label: 'Conditions' },
  { id: 'world', label: 'World' },
];

/** The scene, cut to two lines on phones so the story below it stays in view. */
function SceneIntro({ text }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <>
      <p className={`gameboard-header__scene${open ? '' : ' gameboard-header__scene--short'}`}>{text}</p>
      {text.length > 90 && (
        <button type="button" className="gameboard-header__more" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </>
  );
}

// DM combat tracking: HP is visible to everyone, but only a DM can push a change —
// players still edit their own HP from their Character Sheet as before.
function PartyMemberHp({ char, isDm, onApplyDelta }) {
  const [delta, setDelta] = useState('');
  const [applying, setApplying] = useState(false);
  const hp = char.hp ?? { current: 0, max: 0 };

  const apply = async () => {
    const n = parseInt(delta, 10);
    if (!n) { setDelta(''); return; }
    setApplying(true);
    try {
      await onApplyDelta(char.dbId, hp.current + n);
      setDelta('');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="character-hp">
      <span className="character-hp__val">{hp.current}/{hp.max} HP · {condition(hp)}</span>
      <HpBar hp={hp} />
      {isDm && char.dbId && (
        <span className="character-hp__adjust">
          <input
            type="number"
            className="character-hp__input"
            placeholder="±HP"
            value={delta}
            onChange={e => setDelta(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && apply()}
            disabled={applying}
          />
          <button type="button" className="btn btn--ghost btn--xs" onClick={apply} disabled={applying || !delta}>
            {applying ? '…' : 'Apply'}
          </button>
        </span>
      )}
    </div>
  );
}

const GameBoard = () => {
  const navigate = useNavigate();
  const {
    campaign,
    characters,
    posts,
    postsReady,
    postsFetchError,
    worldFacts,
    activeCharacter,
    activeCharacterIndex,
    isLoadingDM,
    loadingPlayerIndex,
    dmError,
    roundPosters,
    setActiveCharacter,
    toggleCharacterAI,
    submitCharacterPost,
    submitDMPost,
    runAiRound,
    addPost,
    resetCampaign,
    loadCampaignCharacters,
    editPost,
    deletePost,
    updateCharacterStatus,
    refreshPosts,
    levelUpParty,
  } = useGame();

  const { user, authFetch } = useAuth();
  const isDm = user?.role === 'DM' || user?.role === 'SUPER_DM';
  const isAiCampaign = campaign?.isAiGame ?? false; // a solo game: the AI is its only DM
  const narrates = isDm && !isAiCampaign;
  const isAssigned = isDm || (
    Array.isArray(user?.characters) &&
    user.characters.some(c => !c.isRetired && c.campaignId === campaign?.id)
  );

  // Load real campaign characters whenever the active campaign changes, and again when a fight
  // starts or ends, because fights change everyone's HP
  const [rests, setRests] = useState(0); // goes up when the DM lets the party sleep
  const fight = useFight(user ? campaign?.id : null, () => refreshPosts());
  const fighting = fight.fight?.status === 'active';
  useEffect(() => {
    if (!campaign?.id || !user) return;
    authFetch(`/api/campaigns/${campaign.id}/characters`)
      .then(chars => loadCampaignCharacters(chars, user.id))
      .catch(() => {});
  }, [campaign?.id, user?.id, fight.fight?.id, fight.fight?.status, rests]);
  const party = useStash(user && (isAiCampaign || isDm) ? campaign?.id : null, `${fight.fight?.id}:${fight.fight?.status}:${rests}`, () => { refreshPosts(); setRests(n => n + 1); });
  const [picking, setPicking] = useState(false);
  const toPick = characters.reduce((n, c) => n + picksLeft(c), 0);
  const [shopOpen, setShopOpen] = useState(false);
  const [fightOpen, setFightOpen] = useState(false);
  const [aim, setAim] = useState(null);
  const [reading, setReading] = useState(false); // phones: the log takes over the battle screen
  useEffect(() => { if (!fighting) setReading(false); }, [fighting]);
  const [hiddenFight, setHiddenFight] = useState(null); // a finished fight the player has put away

  const myTurn = fighting && fight.may.act;
  /** A character with the HP they have in the fight that is going on. */
  const live = char => { const u = fighting && fight.fight.state.units[char?.dbId]; return u ? { ...char, hp: { current: u.hp, max: u.maxHp } } : char; };
  const showsFight = Boolean(fight.fight) && (fighting || (hiddenFight !== fight.fight.id && Date.now() - new Date(fight.fight.turnAt).getTime() < FIGHT_SHOWN_FOR));

  // The character that belongs to the current viewer (for posting)
  const myCharacter = characters.find(c => c.isOwn) ?? null;
  const hasOwnCharacter = !!myCharacter;

  // For AI mode: only require the current viewer's character to have posted
  // (a battle that just ended counts: the DM can carry on straight from it)
  const afterFight = Boolean(fight.fight) && !fighting && posts.length > 0 && posts.at(-1).timestamp <= new Date(fight.fight.turnAt).getTime() + 500;
  const slept = /✨ Rested|^📜/u.test(posts.at(-1)?.content ?? '') && !fighting; // a new morning, or quest news: the story can go on without a post
  const allHumansPosted = !myCharacter || afterFight || slept || roundPosters.includes(myCharacter.name);
  const playRound = async () => {
    const next = await runAiRound();
    if (next?.fight) await fight.send('', { ...next.fight, rested: false, told: true });
    setRests(n => n + 1); // the party may have rested, or found a shop or left one
  };
  // One tap: say they are looking for a trader, then let the DM answer.
  const [seeking, setSeeking] = useState(false);
  const findTrader = async () => {
    setSeeking(true);
    try { await submitCharacterPost(SEEK_TRADER); } catch { setSeeking(false); }
  };
  const asked = seeking && !isLoadingDM && posts.at(-1)?.content === SEEK_TRADER;
  useEffect(() => {
    if (!asked) return;
    playRound().finally(() => setSeeking(false));
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  // On phones, open at the latest post like a chat; the campaign's title is a short scroll up.
  const logRef = useRef(null);
  const hasPosts = postsReady && posts.length > 0;
  useEffect(() => {
    if (hasPosts && window.matchMedia('(max-width: 768px)').matches) logRef.current?.scrollIntoView();
  }, [campaign?.id, hasPosts]);
  const [activeTab, setActiveTab] = useState('stats');
  // Characters may not be loaded on first render, so always start as 'character' and
  // flip to 'dm' only for DMs that truly have no character after the fetch resolves.
  const [postAs, setPostAs] = useState('character');
  const [postAsManual, setPostAsManual] = useState(false);

  useEffect(() => {
    if (postAsManual) return;
    if (narrates && !myCharacter) setPostAs('dm');
    else if (myCharacter) setPostAs('character');
  }, [myCharacter?.dbId, narrates]); // eslint-disable-line react-hooks/exhaustive-deps

  const asDm = narrates && postAs === 'dm';

  const handleSetPostAs = (mode) => {
    setPostAsManual(true);
    setPostAs(mode);
  };
  const [aiLocked, setAiLocked] = useState(false);
  const [aiAuthenticated, setAiAuthenticated] = useState(false);
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [mobileTab, setMobileTab] = useState('log');
  const [diceInsert, setDiceInsert] = useState(null);
  const [assistInsert, setAssistInsert] = useState(null);
  const [dmDiceResult, setDmDiceResult] = useState(null);
  const [dmDiceCount, setDmDiceCount] = useState(1);
  const [dmDiceMod, setDmDiceMod] = useState(0);
  const [showDmDice, setShowDmDice] = useState(false);

  // Switching to the Log tab used to force-scroll straight to the newest post every time,
  // wiping out any manual scroll-up — annoying on its own, and actively broken now that
  // rolling dice means a trip to the Party tab and back. The log never actually unmounts
  // between tabs (mobile-hidden is CSS-only), so its scroll position is already preserved
  // naturally, and new posts arriving still auto-scroll (respecting a manual scroll-up)
  // via EncounterLog's own effect — no extra reset needed here.
  const handleMobileTab = (tab) => {
    setMobileTab(tab);
  };

  const refreshAiStatus = () => {
    checkAIStatus().then((status) => {
      setAiLocked(!!status.aiLocked);
      setAiAuthenticated(!status.aiLocked || !!status.authenticated);
    });
  };

  useEffect(() => { refreshAiStatus(); }, []);

  if (!campaign) {
    return (
      <div className="game-setup">
        <div className="game-setup__card">
          <h2>No Active Campaign</h2>
          <p>Select a campaign to start playing, or return home.</p>
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link to="/campaigns" className="btn btn--primary">Browse Campaigns</Link>
            <Link to="/pbj" className="btn btn--ghost">Go Home</Link>
          </div>
        </div>
      </div>
    );
  }

  if (!isAssigned) {
    return (
      <div className="gameboard-page">
        <header className="gameboard-header">
          <div>
            <h1 className="gameboard-header__title">{campaign.name}</h1>
            <p className="gameboard-header__scene">{campaign.currentScene}</p>
          </div>
        </header>
        <div className="spectator-notice">
          <span className="spectator-notice__icon">👁</span>
          <span>You're watching this campaign. Contact the DM to be assigned a character and join.</span>
        </div>
        <div className="spectator-log-wrap">
          <EncounterLog posts={posts} isLoading={false} isDm={isDm} onEdit={editPost} onDelete={deletePost} />
        </div>
      </div>
    );
  }

  const handleDiceRoll = (resultText) => {
    setDiceInsert({ text: resultText, ts: Date.now() });
    if (mobileTab !== 'log') handleMobileTab('log');
  };

  const handlePost = content => (asDm ? submitDMPost(content) : submitCharacterPost(content));

  return (
    <>
    <div className={`gameboard-page${fighting ? ' gameboard-page--fight' : ''}${fighting && reading ? ' gameboard-page--reading' : ''}`}>
      <header className="gameboard-header">
        <div>
          <h1 className="gameboard-header__title">{campaign.name}</h1>
          <SceneIntro text={campaign.currentScene} />
        </div>
        <div className="gameboard-header__controls">
          {isAiCampaign && (
            <a
              className="mode-toggle__tip"
              href={KOFI_URL}
              target="_blank"
              rel="noreferrer"
              title="The AI runs on paid API credits — tips keep it going"
            >
              ☕ Tip
            </a>
          )}
          <button className="btn btn--ghost" onClick={resetCampaign} title="Reset campaign">
            New Campaign
          </button>
        </div>
      </header>

      {isAiCampaign && posts.length === 0 && (
        <p className="gameboard-banner gameboard-banner--ai">
          Post your action, then tap <strong>Get DM Response</strong>. The AI plays the world and your companions.
        </p>
      )}

      <nav className={`mobile-tab-bar${fighting && mobileTab === 'log' ? ' mobile-tab-bar--away' : ''}`}>
        <button
          className={`mobile-tab-bar__btn ${mobileTab === 'log' ? 'active' : ''}`}
          onClick={() => handleMobileTab('log')}
        >
          <span className="mobile-tab-bar__icon">&#9776;</span>
          Log
        </button>
        <button
          className={`mobile-tab-bar__btn ${mobileTab === 'party' ? 'active' : ''}`}
          onClick={() => handleMobileTab('party')}
        >
          <span className="mobile-tab-bar__icon">&#9876;</span>
          Party
        </button>
        <button
          className={`mobile-tab-bar__btn ${mobileTab === 'stats' ? 'active' : ''}`}
          onClick={() => handleMobileTab('stats')}
        >
          <span className="mobile-tab-bar__icon">&#9654;</span>
          Stats
        </button>
      </nav>

      <div className="gameboard-wrapper">
        <aside className={`character-panel${mobileTab !== 'party' ? ' mobile-hidden' : ''}`}>
          <h3>Party</h3>
          {characters.length === 0 && (
            <p className="party-empty">No players assigned yet.</p>
          )}
          {characters.map((char, index) => (
            <div key={char.dbId ?? char.name} className="character-row">
              <button
                className={`character-btn ${index === activeCharacterIndex ? 'active' : ''}`}
                onClick={() => setActiveCharacter(index)}
              >
                <div className="character-btn__top">
                  <span className="character-btn__name">{char.name}</span>
                  <span className={`character-badge ${char.isAI ? 'character-badge--ai' : char.isOwn ? 'character-badge--human' : 'character-badge--other'}`}>
                    {char.isAI ? 'AI' : char.isOwn ? 'You' : char.ownerName || 'Player'}
                  </span>
                </div>
                <span className="character-btn__class">{char.class} {char.level}</span>
              </button>
              {char.dbId && (
                <Link
                  to={`/character/${char.dbId}`}
                  state={{ from: '/game', fromLabel: 'Game Board' }}
                  className="character-edit-link"
                  title={`Edit ${char.name}`}
                >✎</Link>
              )}
              <PartyMemberHp
                char={live(char)}
                isDm={isDm && !fighting}
                onApplyDelta={(dbId, newHp) => updateCharacterStatus(dbId, { hp: newHp })}
              />
            </div>
          ))}

          {isAiCampaign && !fighting && characters.length > 0 && (
            <button type="button" className={`btn ${toPick ? 'btn--primary' : 'btn--ghost'} party-setup-open`} onClick={() => setPicking(true)}>📖 Pick spells{toPick > 0 && ` (${toPick} to choose)`}</button>
          )}
          {picking && !fighting && <PartySetup campaignId={campaign.id} onClose={() => setPicking(false)} onSaved={() => setRests(n => n + 1)} />}
          {(isAiCampaign || isDm) && !fighting && characters.length > 0 && <LevelUp key={campaign.id} campaignId={campaign.id} onDone={() => { levelUpParty(); setRests(n => n + 1); }} />}

          <DiceRoller onRollResult={handleDiceRoll} />
        </aside>

        <section ref={logRef} className={`encounter-log${mobileTab !== 'log' ? ' mobile-hidden' : ''}`}>
          <h3>Encounter Log</h3>
          {showsFight && (
            <>
              <FightScene
                fight={fight.fight}
                target={aim}
                onAim={fight.may.act ? setAim : null}
                onStop={fighting && (fight.may.run || fight.fight.startedById === user.id)
                  ? () => { if (window.confirm('Call off this fight? Everyone keeps the HP they have now.')) fight.send('/stop'); }
                  : null}
              />
              {!fighting && (
                <div className="fight-bar">
                  <strong>{{ won: 'You won.', lost: 'You lost this one.', stopped: 'The fight was called off.' }[fight.fight.status]}</strong>
                  <button type="button" className="btn btn--ghost btn--xs" onClick={() => setHiddenFight(fight.fight.id)}>Put away</button>
                </div>
              )}
            </>
          )}
          <EncounterLog follow={fighting} posts={posts} isLoading={isLoadingDM} postsReady={postsReady} postsFetchError={postsFetchError} isDm={isDm} onEdit={editPost} onDelete={deletePost} />

          {shopOpen && party.stash && !fighting && <Shop {...party} me={myCharacter?.dbId} onClose={() => { setShopOpen(false); party.clearError(); }} />}
          {fight.may.start && !fighting && (fightOpen
            ? <FightStart solo={isAiCampaign} campaignId={campaign.id} busy={fight.busy} error={fight.error} send={fight.send} onClose={() => setFightOpen(false)} />
            : <div className="fight-bar"><button type="button" className="btn btn--ghost" aria-label="Start a fight" onClick={() => setFightOpen(true)}>⚔ Fight</button>{(isAiCampaign || isDm) && <Sleep key={campaign.id} campaignId={campaign.id} disabled={isLoadingDM} onDone={() => { refreshPosts(); setRests(n => n + 1); }} />}{party.stash && (party.stash.trader || party.stash.party.some(c => c.hp <= 0)) && <button type="button" className="btn btn--ghost" disabled={isLoadingDM} onClick={() => { party.clearError(); setShopOpen(true); }}>{party.stash.trader ? '🛒 Shop' : '🩹 Doctor'}</button>}{party.stash && !party.stash.trader && isAiCampaign && myCharacter && <button type="button" className="btn btn--ghost" disabled={isLoadingDM || seeking} onClick={findTrader}>{seeking ? 'Looking…' : '🔎 Find a trader'}</button>}{party.stash?.trader && party.stash.trader !== 'Shop' && <small className="fight-bar__trader">{party.stash.trader} is selling</small>}</div>
          )}

          {narrates && myCharacter && !myTurn && (
            <div className="post-as-toggle">
              <button
                type="button"
                className={`post-as-toggle__btn ${postAs === 'character' ? 'active' : ''}`}
                onClick={() => handleSetPostAs('character')}
              >
                {myCharacter.name}
              </button>
              <button
                type="button"
                className={`post-as-toggle__btn ${postAs === 'dm' ? 'active' : ''}`}
                onClick={() => handleSetPostAs('dm')}
              >
                DM Narration
              </button>
            </div>
          )}

          {/* DM tools render above the composer dock (not after it) so they scroll normally
              in the page flow instead of being covered by the sticky composer on mobile. */}
          {asDm && !myTurn && (
            <>
              <DmAssist
                campaign={campaign}
                posts={posts}
                characters={characters}
                onInsert={(text) => setAssistInsert({ text, ts: Date.now() })}
              />

              {/* Scene starters */}
              <div className="dm-scene-starters">
                <span className="dm-scene-label">Scene starters</span>
                {[
                  { label: 'Combat starts', fight: true },
                  { label: 'Enter location', text: 'You push through and stop.\n\n' },
                  { label: 'NPC speaks', text: '"Listen carefully," they say, dropping their voice. "What I\'m about to tell you doesn\'t leave this room."\n\n' },
                  { label: 'Scene ends', text: 'The immediate threat has passed. For now.\n\n' },
                  { label: 'Ambush', text: 'Something moves in the shadows — then they\'re on you.\n\n' },
                  { label: 'Travel', text: 'The road stretches ahead. Hours pass.\n\n' },
                  { label: 'Rest', text: 'You make camp as darkness settles. The fire crackles low.\n\n' },
                  { label: 'Revelation', text: 'That\'s when it clicks.\n\n' },
                ].map(s => (
                  <button
                    key={s.label}
                    className="btn btn--ghost btn--xs"
                    onClick={() => (s.fight ? setFightOpen(true) : setAssistInsert({ text: s.text, ts: Date.now() }))}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {/* DM private dice roller */}
              <div className="dm-private-dice">
                <button className="dm-private-dice__toggle" onClick={() => setShowDmDice(s => !s)}>
                  {showDmDice ? '▲' : '▼'} DM Dice (private — not logged)
                </button>
                {showDmDice && (
                  <div className="dm-private-dice__panel">
                    <div className="dm-private-dice__controls">
                      <input
                        className="dm-dice-input"
                        type="number"
                        min={1}
                        max={20}
                        value={dmDiceCount}
                        onChange={e => setDmDiceCount(Math.max(1, Math.min(20, parseInt(e.target.value) || 1)))}
                        title="Number of dice"
                      />
                      <span className="dm-dice-sep">×</span>
                      {[4, 6, 8, 10, 12, 20, 100].map(sides => (
                        <button
                          key={sides}
                          className="btn btn--ghost btn--xs"
                          onClick={() => {
                            const rolls = Array.from({ length: dmDiceCount }, () => Math.floor(Math.random() * sides) + 1);
                            const total = rolls.reduce((a, b) => a + b, 0) + dmDiceMod;
                            setDmDiceResult({ notation: `${dmDiceCount}d${sides}${dmDiceMod >= 0 ? '+' : ''}${dmDiceMod || ''}`, rolls, total });
                          }}
                        >
                          d{sides}
                        </button>
                      ))}
                      <span className="dm-dice-sep">+</span>
                      <input
                        className="dm-dice-input"
                        type="number"
                        value={dmDiceMod}
                        onChange={e => setDmDiceMod(parseInt(e.target.value) || 0)}
                        title="Modifier"
                      />
                    </div>
                    {dmDiceResult && (
                      <div className="dm-private-dice__result">
                        <span className="dm-dice-notation">{dmDiceResult.notation}</span>
                        <span className="dm-dice-rolls">[{dmDiceResult.rolls.join(', ')}]</span>
                        <span className="dm-dice-total">= {dmDiceResult.total}</span>
                        <button className="dm-dice-clear" onClick={() => setDmDiceResult(null)}>✕</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Composer + Get DM Response are docked together so, on mobile, they can stick to
              the bottom of the viewport (see .composer-dock) instead of relying on the post
              list scrolling out of the way to reveal them. */}
          <div className="composer-dock" hidden={fightOpen && !fighting}>
            {!fighting && characters.length > 0 && <PartyStrip characters={characters} />}
            {party.stash && !fighting && !fightOpen && <QuestBar key={campaign.id} {...party} error={shopOpen ? '' : party.error} disabled={isLoadingDM} />}
            {fighting && (
              <button type="button" className={`btn btn--ghost btn--xs fight-read${reading ? ' fight-read--on' : ''}`} onClick={() => setReading(r => !r)}>
                {reading ? 'Back to the fight' : 'Read log'}
              </button>
            )}
            {fighting && (fight.may.act
              ? <YourTurn key={fight.fight.id} {...fight} target={aim} onAim={setAim} />
              : <Waiting {...fight} />
            )}
            {isAiCampaign && !myCharacter && !fighting && (
              <p className="solo-empty">None of your characters is in this campaign. <Link to={`/campaigns/${campaign.id}/manage`}>Add one to play</Link>.</p>
            )}
            {(myCharacter || narrates) && !myTurn && (
              <PostComposer
                authorName={asDm ? 'DM' : myCharacter?.name}
                appendText={!asDm || !assistInsert || diceInsert?.ts > assistInsert.ts ? diceInsert : assistInsert}
                onSubmit={handlePost}
                draftKey={`pb-and-jay-draft-${campaign.id}`}
                disabled={isLoadingDM}
                submitLabel={asDm ? 'Post DM Narration' : 'Post Action'}
                placeholder={
                  asDm
                    ? 'Write what happens next — scene description, NPC dialogue, consequences...'
                    : 'Describe your action... (tip: type /roll 1d20+3 for dice rolls)'
                }
              />
            )}

            {isAiCampaign && myCharacter && !fighting && (
              <div className="dm-response-row">
                <button
                  className="btn btn--primary"
                  onClick={aiLocked && !aiAuthenticated ? () => setShowUnlockModal(true) : playRound}
                  disabled={isLoadingDM || (!allHumansPosted && aiAuthenticated)}
                  title={
                    aiLocked && !aiAuthenticated ? 'Unlock AI DM first'
                    : !allHumansPosted ? 'Post your action first'
                    : 'Run AI companions then get DM narration'
                  }
                >
                  {isLoadingDM ? 'DM is responding...'
                    : aiLocked && !aiAuthenticated ? '🔒 Unlock AI DM'
                    : afterFight || slept ? 'Continue the story'
                    : 'Get DM Response'}
                </button>
                {!allHumansPosted && aiAuthenticated && !isLoadingDM && (
                  <span className="dm-response-hint">Post your action first</span>
                )}
                {fight.error && !fightOpen && <p className="dm-response-error">The battle could not start: {fight.error}</p>}
                {dmError && (
                  <p className="dm-response-error">{dmError}</p>
                )}
              </div>
            )}
          </div>
        </section>

        <aside className={`action-panel${mobileTab !== 'stats' ? ' mobile-hidden' : ''}`}>
          <nav className="tab-nav">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                className={`tab-nav__btn ${activeTab === tab.id ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="tab-content">
            {activeTab === 'stats' && <StatsTab character={live(activeCharacter)} onRollResult={handleDiceRoll} />}
            {activeTab === 'inventory' && <InventoryTab character={activeCharacter} stash={party.stash} />}
            {activeTab === 'spells' && <SpellsTab character={activeCharacter} />}
            {activeTab === 'conditions' && <ConditionsTab character={activeCharacter} />}
            {activeTab === 'world' && <SiteOpediaPanel facts={worldFacts} />}
          </div>
        </aside>
      </div>
    </div>

    {showUnlockModal && (
      <AiUnlockModal
        onUnlocked={() => {
          setShowUnlockModal(false);
          setAiAuthenticated(true);
        }}
        onClose={() => setShowUnlockModal(false)}
      />
    )}
    </>
  );
};

export default GameBoard;
