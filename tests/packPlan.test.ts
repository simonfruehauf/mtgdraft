import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePacks, dealCube, mixSeats, parseList, resolveCube, type Plan } from '../src/services/packPlan';
import { savedObject } from '../src/services/tts';
import type { ScryfallCard, ScryfallSet } from '../src/types';

const card = (name:string, rarity='common') => ({
    name, rarity, id:name, set:'abc', collector_number:'12',
    image_uris:{large:'https://example.com/'+name+'.jpg'}
} as ScryfallCard);
const plan:Extract<Plan,{kind:'cube'}> = {
    kind:'cube', size:2, repeat:false, list:'',
    slots:{common:1,uncommon:0,rare:1,mythic:0}
};

test('weighted mixes allocate exact totals where possible and skip zero weights',()=>{
    const result = mixSeats([3,0,1],120);
    assert.equal(result.filter(i=>i===0).length,90);
    assert.equal(result.filter(i=>i===2).length,30);
    assert.throws(()=>mixSeats([0,0],120));
});

test('cube slots honor physical copies and require opt-in for replacement',()=>{
    const pool = [card('a'),card('b'),card('c','rare'),card('d','rare')];
    const packs = dealCube(pool,plan,2);
    assert.equal(new Set(packs.flat().map(c=>c.id)).size,4);
    for(const pack of packs) assert.deepEqual(pack.map(c=>c.rarity).sort(),['common','rare']);
    assert.throws(()=>dealCube(pool,plan,3),/Need 3/);
    assert.equal(dealCube(pool,{...plan,repeat:true},3).flat().length,6);
    assert.equal(dealCube(pool,{...plan,slots:undefined},2).flat().length,4);
});

test('import preserves names, duplicate quantities and exact printings',async t=>{
    const entries = parseList('Deck\n2x Fire // Ice (ABC) 12\n# skip\nIsland');
    t.mock.method(globalThis,'fetch',async()=>Response.json({data:[card('Island'),card('Fire // Ice')]}));
    const pool = await resolveCube(entries);
    assert.deepEqual(pool.map(c=>c.name),['Fire // Ice','Fire // Ice','Island']);
    assert.throws(()=>parseList('0 Island'));
});

test('direct card fallback caches duplicates when bulk lookup is blocked',async t=>{
    const calls:string[] = [];
    t.mock.method(globalThis,'fetch',async(url:string)=>{
        calls.push(url);
        if(url.endsWith('collection')) throw new TypeError('CORS');
        return Response.json(card('Lightning Bolt'));
    });
    const result = await resolveCube(parseList('Lightning Bolt\nLightning Bolt'));
    assert.equal(result.length,2);
    assert.equal(calls.length,2);
    assert.match(calls[1],/exact=Lightning\+Bolt/);
});

test('TTS deck IDs resolve to the right sheets, including duplicate cards',()=>{
    const obj = savedObject([card('A'),card('A'),card('B')],'Sample').ObjectStates[0];
    assert.ok('DeckIDs' in obj);
    assert.deepEqual(obj.DeckIDs,[100,100,200]);
    assert.deepEqual(obj.ContainedObjects.map(c=>c.CardID),obj.DeckIDs);
    assert.equal(Object.keys(obj.CustomDeck).length,2);
    assert.equal(savedObject([card('A')],'Single').ObjectStates[0].Name,'CardCustom');
    assert.throws(()=>savedObject([],'Empty'));
});

test('ordered chaos generates a fresh pack per occurrence for every seat', async t => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const reads: string[] = [];
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
        getItem(key: string) {
            reads.push(key);
            const set = key.slice(-3);
            const data = ['common','uncommon','rare','mythic'].map(rarity => ({
                ...card(set, rarity), set, booster: true, type_line: 'Creature'
            }));
            return JSON.stringify({ timestamp: Date.now(), data });
        }
    }});
    t.after(() => {
        if (original) Object.defineProperty(globalThis, 'localStorage', original);
        else Reflect.deleteProperty(globalThis, 'localStorage');
    });
    const sets = ['bbb','aaa','aaa'].map(code => ({ code, released_at:'2015-01-01' } as ScryfallSet));
    const rounds = await makePacks({
        plan: {kind:'rounds', sets}, setCode:'chaos', setName:'Chaos', draftMode:'draft',
        numberOfPlayers:2, numberOfPacks:3, pickTimeSeconds:0, boosterType:'draft'
    });
    assert.deepEqual(rounds.map(round => round.map(pack => pack.setCode)),
        [['bbb','bbb'],['aaa','aaa'],['aaa','aaa']]);
    assert.notEqual(rounds[1][0].cards, rounds[2][0].cards);
    assert.deepEqual(reads, ['scryfall_cards_bbb','scryfall_cards_aaa']);
});
