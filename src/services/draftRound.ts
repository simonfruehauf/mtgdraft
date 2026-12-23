import type { ScryfallCard } from '../types';

// A slot identifies one physical copy, even when two slots share a Scryfall ID.
export function passAfterPicks(hands: ScryfallCard[][], slots: number[], packNumber: number) {
    const remaining = hands.map((hand, seat) => {
        const slot = slots[seat];
        if (!hand[slot]) throw new Error('Invalid pick');
        return hand.filter((_, index) => index !== slot);
    });
    if (remaining.every(hand => hand.length === 0)) return null;
    return packNumber % 2 === 0
        ? [...remaining.slice(1), remaining[0]]
        : [remaining[remaining.length - 1], ...remaining.slice(0, -1)];
}
