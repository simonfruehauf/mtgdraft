import { createContext, useContext } from 'react';

export const speeds = { instant: 0, fast: 100, normal: 300, slow: 700, manual: -1 };
export type Preferences = {
    width: number;
    rarity: boolean;
    speed: keyof typeof speeds;
    chart: 'off' | 'mana' | 'colors';
};

export const defaults: Preferences = { width: 146, rarity: false, speed: 'normal', chart: 'off' };
export const PreferencesContext = createContext({
    prefs: defaults,
    change: (_patch: Partial<Preferences>) => { void _patch; }
});
export const usePreferences = () => useContext(PreferencesContext);

export function loadPreferences(): Preferences {
    try {
        const saved = JSON.parse(localStorage.getItem('mtg-preferences') ?? '{}');
        return {
            width: saved.width >= 90 && saved.width <= 230 ? Number(saved.width) : defaults.width,
            rarity: saved.rarity === true,
            speed: Object.hasOwn(speeds, saved.speed) ? saved.speed : defaults.speed,
            chart: ['mana', 'colors'].includes(saved.chart) ? saved.chart : 'off'
        };
    } catch { return defaults; }
}
