import { EventEmitter } from 'node:events';
import { botSlot } from '../src/services/botPick';
import { passAfterPicks } from '../src/services/draftRound';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostDraftManager as host } from '../src/services/HostDraftManager';
import { peerService } from '../src/services/peerService';
import type { ScryfallCard } from '../src/types';
import type { DataConnection } from 'peerjs';

const card = (id: string, attrs: Partial<ScryfallCard> = {}) =>
    ({ id, rarity: 'common', colors: [], cmc: 2, type_line: 'Creature', ...attrs } as ScryfallCard);

test('final pick completes both seats once, without an extra pack', t => {
    t.mock.method(peerService, 'getId', () => 'host');
    const send = t.mock.method(peerService, 'send', () => {});
    const guest = { peer: 'guest' } as DataConnection;
    host.addHostPlayer('Host', 'host');
    host.handleJoin({ type: 'join_request', payload: { name: 'Guest' } }, guest);
    const results: ScryfallCard[][] = [];
    const packs: number[] = [];
    t.after(host.subscribe(state => packs.push(state.packNumber), picks => results.push(picks)));
    host.startDraft([[[card('a')]], [[card('b')]]]);
    host.handleHostPick(0);
    peerService['triggerHandlers']({ type: 'make_pick', payload: { slot: 0, pickNumber: 1 } }, guest);
    assert.deepEqual(results, [[card('a')]]);
    assert.deepEqual(packs, [1]);
    assert.equal(host.getHostState(), null);
    assert.deepEqual(host.getPlayers(), []);
    assert.deepEqual(send.mock.calls.at(-1)?.arguments, ['guest', 'draft_complete', { picks: [card('b')] }]);
});

for (const size of [12, 14, 15]) {
    test('draft every slot in three packs of size ' + size, () => {
        const picked = new Set<string>();
        for (let round = 0; round < 3; round++) {
            let hands: ScryfallCard[][] | null = Array.from({ length: 8 }, (_, seat) =>
                Array.from({ length: size }, (_, i) => card([round, seat, i].join('-'))));
            for (let i = 0; i < size; i++) {
                assert.ok(hands);
                for (const hand of hands) picked.add(hand[0].id);
                hands = passAfterPicks(hands, Array(8).fill(0), round);
                if (i === 0) assert.equal(hands?.[0][0].id, round === 1 ? '1-7-1' : round + '-1-1');
            }
            assert.equal(hands, null);
        }
        assert.equal(picked.size, 3 * 8 * size);
    });
}

test('picking a foil leaves its regular copy behind', () => {
    const plain = card('same');
    const foil = card('same', { _isFoil: true });
    assert.deepEqual(passAfterPicks([[plain, foil], [plain, foil]], [1, 0], 0), [[foil], [plain]]);
});

test('lobby departures remove seats, mid-draft departures keep passing across packs', t => {
    t.mock.method(peerService, 'getId', () => 'host');
    const guest = { peer: 'guest' } as DataConnection;
    const join = () => host.handleJoin({ type: 'join_request', payload: { name: 'Guest' } }, guest);
    host.addHostPlayer('Host', 'host');
    join();
    join();
    assert.equal(host.getPlayers().length, 2);
    host['handleDisconnect']('guest');
    assert.equal(host.getPlayers().length, 1);
    join();
    const results: string[] = [];
    t.after(host.subscribe(() => {}, picks => results.push(...picks.map(c => c.id))));
    host.startDraft([[[card('a'), card('b')], [card('e')]], [[card('c'), card('d')], [card('f')]]]);
    host.handleHostPick(0);
    host['handleDisconnect']('guest');
    host.handleHostPick(0);
    host.handleHostPick(0);
    assert.deepEqual(results, ['a', 'd', 'e']);
    assert.deepEqual(host.getPlayers(), []);
});

test('bots rank mythics correctly and weigh commitment and mana curve', () => {
    const mythic = card('m', { rarity: 'mythic', colors: ['R'] });
    const blue = card('u', { colors: ['U'] });
    const picks = Array(8).fill(blue);
    assert.equal(botSlot([blue, mythic], []), 1);
    assert.equal(botSlot([mythic, card('u3', { colors: ['U'], cmc: 3 })], picks), 1);
    assert.equal(botSlot([blue, card('u4', { colors: ['U'], cmc: 4 })], picks), 1);
});

test('peer events survive room cleanup and ignore stale picks and connections', t => {
    t.mock.method(peerService, 'getId', () => 'host');
    const connect = () => {
        const conn = Object.assign(new EventEmitter(), { peer: 'guest', open: true, send: () => {} });
        peerService['handleConnection'](conn as unknown as DataConnection);
        conn.emit('data', { type: 'join_request', payload: { name: 'Guest' } });
        return conn;
    };
    host.addHostPlayer('Host', 'host');
    const previous = connect();
    host.reset();
    peerService.disconnect();
    host.addHostPlayer('Host', 'host');
    const guest = connect();
    previous.emit('close');
    assert.equal(host.getPlayers().length, 2);
    const results: ScryfallCard[][] = [];
    t.after(host.subscribe(() => {}, picks => results.push(picks)));
    const plain = card('same');
    const foil = card('same', { _isFoil: true });
    host.startDraft([[[card('a'), card('b')]], [[plain, foil]]]);
    const pick = { type: 'make_pick', payload: { slot: 1, pickNumber: 1 } };
    previous.emit('data', pick);
    assert.equal(host.getPlayers()[1].hasPicked, false);
    guest.emit('data', pick);
    host.handleHostPick(0);
    guest.emit('data', { type: 'make_pick', payload: { slot: 0, pickNumber: 1 } });
    assert.equal(host.getPlayers()[1].hasPicked, false);
    guest.emit('close');
    host.handleHostPick(0);
    assert.deepEqual(results, [[card('a'), plain]]);
});
