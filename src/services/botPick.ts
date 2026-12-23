import type { ScryfallCard } from '../types';

const rarityScore = { mythic: 5, rare: 4, special: 4, uncommon: 2, bonus: 2, common: 1 };

function colors(card: ScryfallCard) {
    return card.colors ?? card.card_faces?.[0]?.colors ?? [];
}

// Use early picks to establish colors. Later, favor castable cards and open curve slots.
export function botSlot(pack: ScryfallCard[], picks: ScryfallCard[]): number {
    const counts = new Map<string, number>();
    const curve = new Map<number, number>();
    for (const pick of picks) {
        for (const color of colors(pick)) counts.set(color, (counts.get(color) ?? 0) + 1);
        if (!pick.type_line.includes('Land')) {
            const cost = Math.min(6, pick.cmc);
            curve.set(cost, (curve.get(cost) ?? 0) + 1);
        }
    }
    const mainColors = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!).slice(0, 2);
    const commitment = Math.min(1, picks.length / 8);
    function score(card: ScryfallCard) {
        if (card.type_line.includes('Basic Land')) return -20;
        const offColors = colors(card).filter(color => !mainColors.includes(color)).length;
        const cost = Math.min(6, card.cmc);
        const crowded = card.type_line.includes('Land') ? 0 : curve.get(cost) ?? 0;
        return rarityScore[card.rarity] - commitment * (5 * offColors + Math.min(2, crowded * 0.4));
    }
    let best = 0;
    for (let i = 1; i < pack.length; i++) {
        if (score(pack[i]) > score(pack[best])) best = i;
    }
    return best;
}
