import type { DraftSettings, ScryfallCard, Booster, ScryfallSet } from '../types';
import { fetchSetCards, getAvailableBoosterTypes, rateLimitedFetch } from './scryfall';
import { generateBooster, generateDraftBoosters } from './boosterGenerator';

export const tiers = ['common','uncommon','rare','mythic'] as const;
export type Slots = Record<typeof tiers[number], number>;
export type Plan =
    | { kind: 'rounds'; sets: ScryfallSet[] }
    | { kind: 'mix'; sets: ScryfallSet[]; weights: number[]; size: number; boosterOnly: boolean }
    | { kind: 'cube'; list: string; size: number; slots?: Slots; repeat: boolean };

type Entry = { name: string; set?: string; collector_number?: string; count: number };
export function parseList(list: string): Entry[] {
    const entries: Entry[] = [];
    for (const raw of list.split(/\r?\n/)) {
        const line = raw.trim().replace(/\s+\*F\*$/i, '');
        if (!line || /^(#|\/\/|(?:deck|mainboard|sideboard|commander):?$)/i.test(line)) continue;
        const m = line.match(/^(?:(\d+)x?\s+)?(.+?)(?:\s+\(([a-z\d]+)\)(?:\s+(\S+))?)?$/i);
        if (!m || !Number(m[1] ?? 1)) throw new Error('Invalid quantity or card: '+line);
        entries.push({ name:m[2], count:Number(m[1] ?? 1), set:m[3]?.toLowerCase(), collector_number:m[4] });
    }
    if (!entries.length) throw new Error('Enter at least one card.');
    if (entries.reduce((n,e)=>n+e.count,0)>10000) throw new Error('Limit the cube to 10,000 cards.');
    return entries;
}

export async function resolveCube(entries: Entry[]) {
    const result: ScryfallCard[] = [];
    const lower = (s:string) => s.toLowerCase().replaceAll('’', "'").replace(/\s+/g,' ').trim();
    const endpoint = 'https://api.scryfall.com/cards/';
    let bulk = true;
    const cache = new Map<string,ScryfallCard>();
    for (let i=0; i<entries.length; i+=75) {
        const batch = entries.slice(i,i+75);
        const identifiers = batch.map(({name,set,collector_number}) =>
            collector_number ? {set,collector_number} : {name,set});
        const data:ScryfallCard[] = [];
        if (bulk) {
            // Some browsers cannot complete the collection endpoint's CORS preflight.
            const response = await rateLimitedFetch(endpoint+'collection', {
                method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({identifiers})
            }).catch(()=>null);
            if (!response) bulk = false;
            else if (!response.ok) throw new Error('Card lookup failed ('+response.status+'). Check your list and try again.');
            else data.push(...(await response.json()).data);
        }
        if (!bulk) {
            for (const entry of batch) {
                const params = new URLSearchParams({exact:entry.name});
                if (entry.set) params.set('set',entry.set);
                const path = entry.collector_number
                    ? entry.set+'/'+encodeURIComponent(entry.collector_number)
                    : 'named?'+params;
                let card = cache.get(path);
                if (!card) {
                    const response = await rateLimitedFetch(endpoint+path).catch(()=>null);
                    if (!response?.ok) throw new Error('Cannot load '+entry.name+'. Check spelling, printing or network access.');
                    card = await response.json() as ScryfallCard;
                    cache.set(path,card);
                }
                data.push(card);
            }
        }
        for (const entry of batch) {
            const card = data.find(c => (!entry.set || c.set === entry.set) &&
                (!entry.collector_number || c.collector_number === entry.collector_number) &&
                [c.name,...(c.card_faces ?? []).map(f=>f.name)].some(n=>lower(n)===lower(entry.name)));
            if (!card) throw new Error('Could not find '+entry.name+' '+(entry.set ?? '')+' '+(entry.collector_number ?? '')+'. Check spelling or remove the printing.');
            for (let n=0;n<entry.count;n++) result.push(card);
        }
    }
    return result;
}

function shuffle<T>(cards:T[]) {
    for (let i=cards.length-1;i>0;i--) {
        const j = Math.floor(Math.random()*(i+1));
        [cards[i],cards[j]] = [cards[j],cards[i]];
    }
    return cards;
}

export function dealCube(cards:ScryfallCard[], plan:Extract<Plan,{kind:'cube'}>, count:number) {
    const groups = plan.slots ? tiers.map(tier => ({
        name:tier, amount:plan.slots![tier], cards:cards.filter(c=>c.rarity===tier)
    })) : [{name:'cube', amount:plan.size, cards:[...cards]}];
    const packs:ScryfallCard[][] = Array.from({length:count},()=>[]);
    for (const group of groups) {
        const needed = count*group.amount;
        if (!needed) continue;
        if (!group.cards.length || (!plan.repeat && group.cards.length<needed))
            throw new Error('Need '+(plan.repeat ? 1 : needed)+' '+group.name+' cards, found '+group.cards.length+'. Adjust slots or allow repeats.');
        shuffle(group.cards);
        for (const pack of packs) {
            for (let i=0;i<group.amount;i++) {
                const card = plan.repeat ? group.cards[Math.floor(Math.random()*group.cards.length)] : group.cards.pop()!;
                pack.push({...card});
            }
        }
    }
    return packs.map(shuffle);
}

// Systematic sampling keeps totals within one slot of the requested proportions.
export function mixSeats(weights:number[], count:number) {
    const total = weights.reduce((n,w)=>n+w,0);
    if (!total || weights.some(w=>w<0)) throw new Error('Choose a positive set weight.');
    const offset = Math.random();
    let seat = 0, upper = weights[0];
    return shuffle(Array.from({length:count},(_,i)=>{
        while ((i+offset)*total/count >= upper && seat<weights.length-1) upper+=weights[++seat];
        return seat;
    }));
}

async function generate(settings:DraftSettings, players:number):Promise<Booster[][]> {
    const {plan, numberOfPacks: rounds, boosterType, setCode} = settings;
    if (!plan) return generateDraftBoosters(setCode,boosterType,rounds,players);
    const count = players*rounds;
    let packs:ScryfallCard[][];
    if (plan.kind==='cube') {
        const entries = parseList(plan.list);
        const total = entries.reduce((n,e)=>n+e.count,0);
        if (!plan.repeat && total<count*plan.size) throw new Error('Need '+count*plan.size+' cards for '+players+' seats. Found '+total+'. Enable repeats or reduce the pack size.');
        packs = dealCube(await resolveCube(entries),plan,count);
    } else {
        const pools:ScryfallCard[][]=[];
        const byCode = new Map<string,ScryfallCard[]>();
        for (const set of plan.sets) {
            const existing = byCode.get(set.code);
            if (existing) {
                pools.push(existing);
                continue;
            }
            const cards = await fetchSetCards(set.code);
            const pool = plan.kind==='mix' && plan.boosterOnly ? cards.filter(c=>c.booster) : cards;
            if (!pool.length) throw new Error('No matching cards for '+set.name);
            byCode.set(set.code,pool);
            pools.push(pool);
        }
        if (plan.kind==='rounds') {
            const output:Booster[][]=[];
            for (const [i,set] of plan.sets.entries()) {
                const round:Booster[]=[];
                for (let seat=0;seat<players;seat++)
                    round.push(await generateBooster(set.code,getAvailableBoosterTypes(set)[0],set.released_at,pools[i]));
                output.push(round);
            }
            return output;
        }
        const slots = mixSeats(plan.weights,count*plan.size);
        packs = Array.from({length:count},(_,i)=>slots.slice(i*plan.size,(i+1)*plan.size).map(index=>{
            const pool = pools[index];
            return {...pool[Math.floor(Math.random()*pool.length)]};
        }));
    }
    return Array.from({length:rounds},(_,r)=>packs.slice(r*players,(r+1)*players).map(cards=>({cards,setCode,boosterType})));
}

// React StrictMode can start initialization twice. Share only concurrent requests.
const pending = new WeakMap<DraftSettings, Promise<Booster[][]>>();
export function makePacks(settings:DraftSettings,players=settings.numberOfPlayers) {
    const active = pending.get(settings);
    if (active) return active;
    const job = generate(settings,players).finally(()=>pending.delete(settings));
    pending.set(settings,job);
    return job;
}
