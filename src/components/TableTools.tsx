import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { defaults, loadPreferences, PreferencesContext, speeds, usePreferences, type Preferences } from '../context/preferences';
import type { ScryfallCard } from '../types';
import './TableTools.css';

export function PreferencesProvider({ children }: { children: ReactNode }) {
    const [prefs, setPrefs] = useState(loadPreferences);
    const change = (patch: Partial<Preferences>) => setPrefs(prev => ({ ...prev, ...patch }));
    useEffect(() => {
        try { localStorage.setItem('mtg-preferences', JSON.stringify(prefs)); }
        catch { /* Keep session preferences when browser storage is unavailable. */ }
    }, [prefs]);
    return <PreferencesContext.Provider value={{ prefs, change }}>
        <div className="table-root" style={{
            '--card-width': prefs.width + 'px',
            '--card-height': Math.round(prefs.width * 204 / 146) + 'px',
            '--card-width-sm': Math.round(prefs.width * 90 / 146) + 'px'
        } as CSSProperties}>{children}</div>
    </PreferencesContext.Provider>;
}

export function Settings() {
    const dialog = useRef<HTMLDialogElement>(null);
    const { prefs, change } = usePreferences();
    return <>
        <button className="btn btn-ghost" onClick={() => dialog.current?.showModal()}>Settings</button>
        <dialog ref={dialog} className="settings-sheet" aria-label="Settings">
            <h2>Settings</h2>
            <label>Pack reveal speed
                <select className="form-select" value={prefs.speed}
                    onChange={e => change({ speed: e.target.value as Preferences['speed'] })}>
                    {Object.keys(speeds).map(key => <option key={key} value={key}>{key[0].toUpperCase()+key.slice(1)}</option>)}
                </select>
            </label>
            <p>In sealed, press Space to finish a reveal. In manual mode, Space flips one card at a time.</p>
            <label><input type="checkbox" checked={prefs.rarity} onChange={e => change({ rarity: e.target.checked })}/> Show rarity on cards</label>
            <label>Card size · {prefs.width} px
                <input type="range" min="90" max="230" value={prefs.width} onChange={e => change({ width: +e.target.value })}/>
            </label>
            <footer>
                <button className="btn btn-ghost" onClick={() => change(defaults)}>Reset defaults</button>
                <button className="btn btn-primary" onClick={() => dialog.current?.close()}>Done</button>
            </footer>
        </dialog>
    </>;
}

export function SizeRail() {
    const { prefs, change } = usePreferences();
    return <div className="size-rail">
        <button aria-label="Larger cards" onClick={() => change({ width: Math.min(230, prefs.width+10) })}>+</button>
        <input aria-label="Card size" type="range" min="90" max="230" value={prefs.width}
            title={prefs.width+' px'} onChange={e => change({ width: +e.target.value })}/>
        <button aria-label="Smaller cards" onClick={() => change({ width: Math.max(90, prefs.width-10) })}>−</button>
        <button title="Reset size" onClick={() => change({ width: defaults.width })}>{prefs.width}</button>
    </div>;
}

const colors = ['W','U','B','R','G','C'];
const palette = ['#eee5c3','#80baf4','#b09ebc','#ed8675','#72c69b','#abb6c5'];
export function PickChart({ cards }: { cards: ScryfallCard[] }) {
    const { prefs, change } = usePreferences();
    const mana = prefs.chart === 'mana';
    const labels = mana ? ['0','1','2','3','4','5','6','7+'] : colors;
    const counts = labels.map(() => 0);
    for (const card of cards) {
        if ((card.card_faces?.[0]?.type_line ?? card.type_line).split(' // ')[0].includes('Land')) continue;
        if (mana) counts[Math.min(7, Math.floor(card.cmc || 0))]++;
        else {
            const values = card.colors ?? card.card_faces?.[0]?.colors ?? [];
            colors.forEach((c,i) => { if (c === 'C' ? !values.length : values.includes(c)) counts[i]++; });
        }
    }
    return <section className="pick-chart">
        {(['mana','colors'] as const).map(key => <button key={key} aria-pressed={prefs.chart === key}
            onClick={() => change({ chart: prefs.chart === key ? 'off' : key })}>
            {key === 'mana' ? 'Mana curve' : 'Colors'}</button>)}
        {prefs.chart !== 'off' && <>
            <div className="bar-row">{labels.map((label,i) => <div key={label}>
                {counts[i]}<span style={{ height: counts[i]*48/Math.max(1,...counts), background: mana ? 'var(--accent)' : palette[i] }}/>{label}
            </div>)}</div>
            <small>{mana ? 'Nonland cards by mana value' : 'Nonlands count once per color · C = colorless'}</small>
        </>}
    </section>;
}
