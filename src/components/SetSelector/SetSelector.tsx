import { parseList, tiers, type Slots, type Plan } from '../../services/packPlan';
import { useState, useEffect, useRef } from 'react';
import type { ScryfallSet, BoosterType, DraftSettings, DraftMode } from '../../types';
import { fetchSets, getAvailableBoosterTypes } from '../../services/scryfall';
import './SetSelector.css';

interface SetSelectorProps {
    onSelect: (settings: DraftSettings) => void;
}

const PLAYER_OPTIONS = [4, 6, 8];
const PACK_OPTIONS = [1, 2, 3, 4];
const SEALED_PACK_OPTIONS = [3, 4, 5, 6, 8, 10, 12];
const TIMER_OPTIONS = [
    { label: 'No timer', value: 0 },
    { label: '30s', value: 30 },
    { label: '45s', value: 45 },
    { label: '60s', value: 60 },
    { label: '90s', value: 90 },
];

export function SetSelector({ onSelect }: SetSelectorProps) {
    const grid = useRef<HTMLDivElement>(null);
    const [sets, setSets] = useState<ScryfallSet[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [selectedSet, setSelectedSet] = useState<ScryfallSet | null>(null);
    const [searchQuery, setSearchQuery] = useState('');

    const [source, setSource] = useState<'single'|'chaos'|'cube'>('single');
    const nextId = useRef(0);
    const [entries, setEntries] = useState<{ id: number; set: ScryfallSet; weight: number }[]>([]);
    const [dragging, setDragging] = useState<number | null>(null);
    const [target, setTarget] = useState<number | null>(null);
    const chosen = entries.map(entry => entry.set);
    const occurrences = new Map<string, number>();
    for (const set of chosen) occurrences.set(set.id, (occurrences.get(set.id) ?? 0) + 1);

    function addPack(set: ScryfallSet) {
        const entry = { id: nextId.current++, set, weight: 1 };
        setEntries(prev => [...prev, entry]);
    }

    function movePack(from: number, to: number) {
        if (from === to || to < 0 || to >= entries.length) return;
        const reordered = [...entries];
        const [entry] = reordered.splice(from, 1);
        reordered.splice(to, 0, entry);
        setEntries(reordered);
    }

    function clearDrag() {
        setDragging(null);
        setTarget(null);
    }

    const [mixed, setMixed] = useState(false);
    const [boosterOnly, setBoosterOnly] = useState(false);
    const [size, setSize] = useState(15);
    const [list, setList] = useState(() => {
        try { return sessionStorage.getItem('mtg-cube') ?? ''; }
        catch { return ''; }
    });
    useEffect(() => {
        try { sessionStorage.setItem('mtg-cube',list); }
        catch { /* Still allow importing when storage is disabled. */ }
    },[list]);
    const [repeat, setRepeat] = useState(false);
    const [byTier, setByTier] = useState(false);
    const [slots, setSlots] = useState<Slots>({common:10, uncommon:3, rare:1, mythic:1});
    const [fileError, setFileError] = useState('');
    const single = source==='single';
    const chaos = source==='chaos';
    const cube = source==='cube';
    const ordered = chaos && !mixed;
    const packSize = cube && byTier ? Object.values(slots).reduce((a,b)=>a+b,0) : size;
    const shares = entries.map(entry => entry.weight);
    const total = shares.reduce((a,b)=>a+b,0);
    const bounded = (n:number,max=100) => Math.min(max,Math.max(0,Math.floor(n)));
    // Config state
    const [boosterType, setBoosterType] = useState<BoosterType>('draft');
    const [draftMode, setDraftMode] = useState<DraftMode>('draft');
    const [players, setPlayers] = useState(8);
    const [packs, setPacks] = useState(3);
    const [sealedPacks, setSealedPacks] = useState(6);
    const [timer, setTimer] = useState(60);

    useEffect(() => {
        loadSets();
    }, []);

    async function loadSets() {
        try {
            setLoading(true);
            const allSets = await fetchSets();
            const sorted = allSets.sort((a, b) =>
                new Date(b.released_at).getTime() - new Date(a.released_at).getTime()
            );
            setSets(sorted);
        } catch (err) {
            setError('Failed to load sets. Please try again.');
            console.error(err);
        } finally {
            setLoading(false);
        }
    }

    function handleSetSelect(set: ScryfallSet) {
        setSelectedSet(set);
        const types = getAvailableBoosterTypes(set);
        setBoosterType(types[0]);
    }

    const rounds = ordered ? chosen.length : draftMode==='sealed' ? sealedPacks : packs;
    const required = rounds*packSize*(draftMode==='draft' ? players : 1);
    let count = 0;
    let issue = '';
    if (cube) {
        try { count = parseList(list).reduce((n,e)=>n+e.count,0); }
        catch (err) { issue = (err as Error).message; }
        if (!issue && !repeat && draftMode!=='multiplayer' && count<required)
            issue = 'Add '+(required-count)+' cards or allow repeats.';
    }
    if (chaos && chosen.length<2) issue = 'Add at least two entries. Repeats are allowed.';
    else if (chaos && mixed && !total) issue = 'Set at least one weight above zero.';
    if (!single && !ordered && (packSize<1 || packSize>30)) issue = 'Choose 1 to 30 cards per pack.';

    function handleStart() {
        if (issue || (single && !selectedSet)) return;
        let plan: Plan | undefined;
        if (cube) plan = {kind:'cube',list,repeat,size:packSize,slots:byTier ? slots : undefined};
        if (chaos) plan = mixed ? {kind:'mix', sets:chosen, weights:shares, size, boosterOnly} : {kind:'rounds', sets:chosen};
        onSelect({
            plan, setCode: single ? selectedSet!.code : source,
            setName: single ? selectedSet!.name : cube ? 'Custom cube' : 'Chaos · '+chosen.map(x=>x.code.toUpperCase()).join(' / '),
            boosterType, numberOfPacks: rounds,
            numberOfPlayers: draftMode === 'draft' ? players : 1,
            pickTimeSeconds: draftMode === 'draft' ? timer : 0, draftMode
        });
    }

    const filteredSets = sets.filter(set =>
        set.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        set.code.toLowerCase().includes(searchQuery.toLowerCase())
    );

    const availableBoosterTypes = selectedSet ? getAvailableBoosterTypes(selectedSet) : [];

    return (
        <div className="set-selector">
            <aside className="setup-sidebar" aria-label="Draft setup">
                <div className="set-config-panel">
                    <h2 className="setup-label">Card source</h2>
                    <div className="source-tabs">
                        {(['single','chaos','cube'] as const).map((key,i)=>
                    <button className="btn" aria-pressed={key===source} key={key}
                        onClick={()=>{setSource(key); setSearchQuery('');}}>
                        {['Single set','Chaos draft','Custom cube'][i]}
                    </button>)}
            </div>
                    <h2 className="setup-label">Game mode</h2>
                    <div className="mode-selector">
                        {(['draft','sealed','multiplayer'] as const).map((mode,i) =>
                            <button key={mode} className="mode-btn" aria-pressed={draftMode===mode}
                                onClick={()=>setDraftMode(mode)}>
                                {['Draft','Sealed','Multiplayer'][i]}
                            </button>)}
                    </div>
                    {/* Config options */}
                    <div className="config-options">
                        {single && availableBoosterTypes.length > 1 && (
                            <div className="form-group">
                                <label className="form-label">Booster type</label>
                                <select
                                    className="form-select"
                                    value={boosterType}
                                    onChange={(e) => setBoosterType(e.target.value as BoosterType)}
                                >
                                    {availableBoosterTypes.map(type => (
                                        <option key={type} value={type}>
                                            {type.charAt(0).toUpperCase() + type.slice(1)}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}

                        {draftMode === 'draft' && (
                            <>
                                <div className="form-group">
                                    <label className="form-label">Players</label>
                                    <select
                                        className="form-select"
                                        value={players}
                                        onChange={(e) => setPlayers(Number(e.target.value))}
                                    >
                                        {PLAYER_OPTIONS.map(n => (
                                            <option key={n} value={n}>{n} players</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Timer</label>
                                    <select
                                        className="form-select"
                                        value={timer}
                                        onChange={(e) => setTimer(Number(e.target.value))}
                                    >
                                        {TIMER_OPTIONS.map(opt => (
                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                    </select>
                                </div>
                            </>
                        )}

                        {!ordered && <label className="form-group">Packs
                            <select className="form-select" value={rounds} onChange={e=>(draftMode==='sealed'?setSealedPacks:setPacks)(+e.target.value)}>
                                {(draftMode==='sealed'?SEALED_PACK_OPTIONS:PACK_OPTIONS).map(n=><option key={n} value={n}>{n}</option>)}
                            </select>
                        </label>}
                        {((cube && !byTier) || (chaos && mixed)) && <label className="form-group">Cards per pack
                            <input type="number" min="1" max="30" value={size} onChange={e=>setSize(bounded(+e.target.value,30))}/>
                        </label>}
                    </div>
                    {single && selectedSet && <div className="set-config-header">
                        <img src={selectedSet.icon_svg_uri} alt="" className="set-icon"/>
                        <h3>{selectedSet.name}</h3>
                    </div>}
                    {chaos && <>
                        <div className="source-tabs">
                            <button className="btn" aria-pressed={!mixed} onClick={()=>setMixed(false)}>One pack per set</button>
                            <button className="btn" aria-pressed={mixed} onClick={()=>setMixed(true)}>Mix all cards</button>
                        </div>
                        <p className="plan-note">{mixed
                            ? 'Each entry gets its own weight. Cards are sampled with replacement, without rarity quotas.'
                            : 'Click a set again to add another pack. Drag rows to change the opening order.'}</p>
                        <h3 className="setup-label">{mixed ? 'Selected sets' : 'Pack order'} · {entries.length}</h3>
                        <ol className="pack-order">
                            {entries.map(({ id, set, weight }, i) => (
                                <li key={id}
                                    className={dragging === i ? 'dragging' : target === i && dragging !== null
                                        ? (dragging < i ? 'drop-after' : 'drop-before') : ''}
                                    draggable={ordered}
                                    onDragStart={event => {
                                        event.dataTransfer.effectAllowed = 'move';
                                        event.dataTransfer.setData('text/plain', set.name);
                                        setDragging(i);
                                    }}
                                    onDragOver={event => {
                                        if (dragging === null) return;
                                        event.preventDefault();
                                        event.dataTransfer.dropEffect = 'move';
                                        setTarget(i);
                                    }}
                                    onDragLeave={event => {
                                        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget(null);
                                    }}
                                    onDrop={event => {
                                        if (dragging === null) return;
                                        event.preventDefault();
                                        movePack(dragging, i);
                                        clearDrag();
                                    }}
                                    onDragEnd={clearDrag}
                                >
                                    {ordered && <span className="pack-grip" aria-hidden="true">⠿</span>}
                                    <span className="pack-name" title={set.name}>{i+1}. {set.name}</span>
                                    {mixed ? <>
                                        <input aria-label={set.name+' weight '+(i+1)} type="number" min="0" max="100" value={weight}
                                            onChange={event => {
                                                const value = bounded(+event.target.value);
                                                setEntries(prev => prev.map(item => item.id === id ? {...item,weight:value} : item));
                                            }}/>
                                        <output>{total ? Math.round(weight*100/total) : 0}%</output>
                                    </> : <>
                                        <button aria-label={'Move pack '+(i+1)+' up'} disabled={i===0} onClick={()=>movePack(i,i-1)}>↑</button>
                                        <button aria-label={'Move pack '+(i+1)+' down'} disabled={i===entries.length-1} onClick={()=>movePack(i,i+1)}>↓</button>
                                    </>}
                                    <button aria-label={'Remove '+set.name+' at position '+(i+1)}
                                        onClick={()=>setEntries(prev=>prev.filter(item=>item.id!==id))}>×</button>
                                </li>
                            ))}
                        </ol>
                        {mixed && <label><input type="checkbox" checked={boosterOnly} onChange={e=>setBoosterOnly(e.target.checked)}/> Only booster-eligible printings</label>}
                    </>}
                    {cube && <>
                        <div className="source-tabs">
                            <button className="btn" aria-pressed={!byTier} onClick={()=>setByTier(false)}>Shuffle cube</button>
                            <button className="btn" aria-pressed={byTier} onClick={()=>setByTier(true)}>Rarity slots</button>
                        </div>
                        {byTier && <div className="config-options">
                            {tiers.map(tier=><label key={tier} className="tier">{tier}
                                <input type="number" min="0" max="30" value={slots[tier]} onChange={e=>setSlots({...slots,[tier]:bounded(+e.target.value,30)})}/>
                            </label>)}<span>{packSize} per pack</span>
                        </div>}
                        <label><input type="checkbox" checked={repeat} onChange={e=>setRepeat(e.target.checked)}/> Allow repeats beyond listed quantities</label>
                    </>}
                </div>
                <div className="config-actions">
                    {issue && <p role="status" className="plan-note">{issue}</p>}
                    <button className="btn btn-primary btn-lg" disabled={!!issue || (single && !selectedSet)} onClick={handleStart}>
                        {draftMode === 'sealed' ? 'Open packs' : draftMode === 'multiplayer' ? 'Enter lobby' : 'Start draft'}
                    </button>
                </div>
            </aside>

            {cube ? <section className="cube-editor">
                <h2>Custom cube</h2>
                        <label className="cube-field">Card list
                            <textarea className="form-input" rows={6} placeholder={'4 Lightning Bolt\n2 Counterspell (MH2) 267\nIsland'} value={list}
                                onChange={e=>{setList(e.target.value); setFileError('');}}/>
                        </label>
                        <div className="set-weight">
                            <input type="file" accept=".txt,.dec,.dek,text/plain" aria-label="Import card list" onChange={async e=>{
                                const file=e.target.files?.[0];
                                if (!file) return;
                                try { setList(await file.text()); setFileError(''); }
                                catch { setFileError('Could not read the file. Paste the list instead.'); }
                            }}/>
                            <span>{count} cards · {required} needed {draftMode==='multiplayer'?'per seat':''}</span>
                        </div>
                        {fileError && <p role="alert">{fileError}</p>}
                        <p className="plan-note">One English name per line. Quantities and printing codes are optional. The list stays in this tab. Names and printings are sent to Scryfall when you start.</p>
            </section> : <section className="set-browser">
            <div className="set-selector-header">
                <h2>{chaos?'Choose sets':'Choose a set'}</h2>
                <input className="form-input search-input" aria-label="Search sets" placeholder="Search sets..." value={searchQuery}
                    onChange={e=>{setSearchQuery(e.target.value); grid.current?.scrollTo(0,0);}}/>
            </div>
            {loading && <p>Loading sets…</p>}
            {error && <button className="btn" onClick={()=>{setError(null);loadSets();}}>{error} Retry</button>}
            {!loading && !error && !filteredSets.length && <p>No matching sets.</p>}
            <div className="set-grid" ref={grid}>
                {filteredSets.map(set => (
                    <button
                        aria-pressed={chaos ? undefined : selectedSet?.id === set.id}
                        aria-label={chaos ? 'Add '+set.name : set.name}
                        title={set.name}
                        key={set.id}
                        className={`set-card ${(chaos ? occurrences.has(set.id) : selectedSet?.id === set.id) ? 'selected' : ''}`}
                        onClick={() => chaos ? addPack(set) : handleSetSelect(set)}
                    >
                        <img
                            src={set.icon_svg_uri}
                            alt=""
                            className="set-icon"
                        />
                        <span className="set-info">
                            <span className="set-name">{set.name}</span>
                            <span className="set-code">{set.code} · {set.released_at}</span>
                        </span>
                        {chaos && occurrences.has(set.id) && <span className="set-order">×{occurrences.get(set.id)}</span>}
                    </button>
                ))}
            </div>
            </section>}
        </div>
    );
}
