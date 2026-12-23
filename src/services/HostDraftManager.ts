import { botSlot } from './botPick';
import type { ScryfallCard } from '../types';
import type { MultiPlayer, MultiplayerDraftState } from '../types/multiplayer';
import { peerService, type PeerMessage } from './peerService';
import type { DataConnection } from 'peerjs';

// Ported from server/draftState.ts but adapted for P2P

interface PlayerState {
    id: string; // Peer ID
    name: string;
    picks: ScryfallCard[];
    currentHand: ScryfallCard[];
    hasPicked: boolean;
    isConnected: boolean;
}

export class HostDraftManager {
    private players: PlayerState[] = [];
    private unopenedPacks: ScryfallCard[][][] = []; // [playerIndex][packIndex] -> Cards[]
    private packNumber = 0;
    private totalPacks = 0;
    private isDrafting = false;
    private onComplete?: (picks: ScryfallCard[]) => void;
    private listeners: ((state: MultiplayerDraftState) => void)[] = [];
    private lobbyListeners: ((players: MultiPlayer[]) => void)[] = [];

    constructor() {
        peerService.onClose(id => this.handleDisconnect(id));
        peerService.on('make_pick', (msg, conn) => this.handlePick(msg, conn));
        peerService.on('join_request', (msg, conn) => this.handleJoin(msg, conn));
        peerService.on('request_state', (_msg, conn) => this.handleRequestState(conn));
    }

    reset() {
        this.isDrafting = false;
        this.players = [];
        this.unopenedPacks = [];
        this.packNumber = 0;
        this.totalPacks = 0;
        this.onComplete = undefined;
        this.listeners = [];
        this.lobbyListeners = [];
    }

    private handleDisconnect(id: string) {
        const player = this.players.find(p => p.id === id);
        if (!player) return;
        if (!this.isDrafting) {
            this.players = this.players.filter(p => p !== player);
            this.broadcastLobbyUpdate();
            return;
        }
        player.isConnected = false;
        this.fillVacantSeats();
    }

    private fillVacantSeats() {
        for (const player of this.players) {
            if (!player.isConnected && !player.hasPicked && player.currentHand.length) {
                this.processPick(player, botSlot(player.currentHand, player.picks));
            }
        }
    }

    private handleRequestState(conn: DataConnection) {
        const player = this.players.find(p => p.id === conn.peer);
        if (this.isDrafting && player) {
            console.log(`Sending requested state to ${player.name} (${player.id})`);
            const state: MultiplayerDraftState = {
                hand: [...player.currentHand],
                hasPicked: player.hasPicked,
                pickNumber: player.picks.length + (player.hasPicked ? 0 : 1),
                packNumber: this.packNumber + 1,
                waitingFor: this.players.filter(p => !p.hasPicked).map(p => p.name)
            };
            peerService.send(player.id, 'draft_state', state);
        } else {
            console.warn(`Peer ${conn.peer} requested state but is not in player list.`);
        }
    }

    subscribe(callback: (state: MultiplayerDraftState) => void, onComplete: (picks: ScryfallCard[]) => void) {
        this.onComplete = onComplete;
        this.listeners.push(callback);
        return () => { this.onComplete = undefined; this.listeners = this.listeners.filter(l => l !== callback); };
    }

    subscribeLobby(callback: (players: MultiPlayer[]) => void) {
        this.lobbyListeners.push(callback);
        return () => { this.lobbyListeners = this.lobbyListeners.filter(l => l !== callback); };
    }

    private notifyHostState() {
        const state = this.getHostState();
        if (state) {
            this.listeners.forEach(l => l(state));
        }
    }

    private notifyHostLobby() {
        this.lobbyListeners.forEach(l => l(this.getPublicPlayers()));
    }

    handleJoin(msg: PeerMessage, conn: DataConnection) {
        const { name } = msg.payload;

        // Prevent duplicate joins or joins after start
        if (this.isDrafting || !this.players.length) {
            peerService.send(conn.peer, 'error', { message: 'Draft already started' });
            return;
        }

        if (this.players.some(p => p.id === conn.peer)) return;

        // Add player
        const newPlayer: PlayerState = {
            id: conn.peer,
            name: name || `Guest ${conn.peer.substring(0, 4)}`,
            picks: [],
            currentHand: [],
            hasPicked: false,
            isConnected: true
        };

        this.players.push(newPlayer);

        // Send welcome
        peerService.send(conn.peer, 'room_joined', {
            playerId: conn.peer,
            players: this.getPublicPlayers()
        });

        // Broadcast update to all
        this.broadcastLobbyUpdate();
    }

    // Host manually joins themselves
    addHostPlayer(name: string, hostPeerId: string) {
        this.players.push({
            id: hostPeerId,
            name: name,
            picks: [],
            currentHand: [],
            hasPicked: false,
            isConnected: true
        });
        this.broadcastLobbyUpdate();
    }

    startDraft(allPacks: ScryfallCard[][][]) {
        if (this.isDrafting || allPacks.length !== this.players.length || !allPacks[0]?.length) {
            throw new Error('The lobby changed. Please start again.');
        }
        if (allPacks.some(packs => packs.length !== allPacks[0].length ||
            packs.some((pack, i) => !pack.length || pack.length !== allPacks[0][i].length))) {
            throw new Error('Each seat needs the same number of cards per round.');
        }
        this.unopenedPacks = allPacks;
        this.totalPacks = allPacks[0].length;
        this.isDrafting = true;
        this.packNumber = 0;

        // Distribute first packs
        this.openNextPack();

        // Broadcast start
        peerService.broadcast('draft_started', {
            totalPacks: this.totalPacks,
            players: this.getPublicPlayers()
        });

        this.broadcastState();
    }

    private openNextPack() {
        if (this.packNumber >= this.totalPacks) {
            this.finishDraft();
            return;
        }

        // Distribute
        this.players.forEach((player, index) => {
            player.currentHand = [...this.unopenedPacks[index][this.packNumber]];
            player.hasPicked = false;
        });
    }

    // Host calls this when *Host* makes a pick
    handleHostPick(slot: number) {
        const hostPlayer = this.players.find(p => p.id === peerService.getId());
        if (hostPlayer) {
            this.processPick(hostPlayer, slot);
        }
    }

    // Handle peer pick
    private handlePick(msg: PeerMessage, conn: DataConnection) {
        const { slot, pickNumber } = msg.payload;
        const player = this.players.find(p => p.id === conn.peer);
        if (player && player.isConnected && pickNumber === player.picks.length + 1) {
            this.processPick(player, slot);
        }
    }

    private processPick(player: PlayerState, cardIndex: number) {
        if (!this.isDrafting || player.hasPicked) return;

        if (!Number.isInteger(cardIndex) || !player.currentHand[cardIndex]) return;

        const [card] = player.currentHand.splice(cardIndex, 1);
        player.picks.push(card);
        player.hasPicked = true;

        // Confirm to player (if peer)
        if (player.id !== peerService.getId()) {
            peerService.send(player.id, 'pick_confirmed', { card });
        }

        // Check rotation
        if (this.players.every(p => p.hasPicked)) {
            this.rotatePacks();
        } else {
            this.broadcastStatus();
        }
    }

    private rotatePacks() {
        if (this.players[0].currentHand.length === 0) {
            this.packNumber++;
            this.openNextPack();
        } else {
            const isPassLeft = this.packNumber % 2 === 0;
            const currentHands = this.players.map(p => p.currentHand);

            if (isPassLeft) {
                // Pass Left logic
                for (let i = 0; i < this.players.length; i++) {
                    const sourceIndex = (i - 1 + this.players.length) % this.players.length;
                    this.players[i].currentHand = currentHands[sourceIndex];
                    this.players[i].hasPicked = false;
                }
            } else {
                // Pass Right logic
                for (let i = 0; i < this.players.length; i++) {
                    const sourceIndex = (i + 1) % this.players.length;
                    this.players[i].currentHand = currentHands[sourceIndex];
                    this.players[i].hasPicked = false;
                }
            }
        }

        // If we just finished the draft (packNumber >= totalPacks), openNextPack() would have called finishDraft().
        // In that case, we should NOT broadcast a "next state" because the draft is over.
        if (this.isDrafting) {
            this.fillVacantSeats();
            this.broadcastState();
        }
    }

    private finishDraft() {
        this.isDrafting = false;
        for (const player of this.players) {
            if (player.id !== peerService.getId()) {
                peerService.send(player.id, 'draft_complete', { picks: player.picks });
            }
        }
        const host = this.players.find(player => player.id === peerService.getId());
        const complete = this.onComplete;
        this.reset();
        peerService.disconnect(true);
        if (host) complete?.(host.picks);
    }

    private broadcastLobbyUpdate() {
        peerService.broadcast('lobby_update', { players: this.getPublicPlayers() });
        this.notifyHostLobby();
    }

    private broadcastState() {
        this.players.forEach(player => {
            const state: MultiplayerDraftState = {
                hand: [...player.currentHand],
                hasPicked: player.hasPicked,
                packNumber: this.packNumber + 1,
                pickNumber: player.picks.length + (player.hasPicked ? 0 : 1),
                waitingFor: this.players.filter(p => !p.hasPicked).map(p => p.name)
            };

            if (player.id === peerService.getId()) {
                // Host State Update
                this.notifyHostState();
            } else {
                peerService.send(player.id, 'draft_state', state);
            }
        });
    }

    private broadcastStatus() {
        const waitingFor = this.players.filter(p => !p.hasPicked).map(p => p.name);
        peerService.broadcast('player_status_update', { waitingFor });
    }

    private getPublicPlayers(): MultiPlayer[] {
        return this.players.map(p => ({
            id: p.id,
            name: p.name,
            hasPicked: p.hasPicked
        }));
    }

    // Accessors for Host UI
    getHostState(): MultiplayerDraftState | null {
        const hostPlayer = this.players.find(p => p.id === peerService.getId());
        if (!hostPlayer || !this.isDrafting) return null;

        return {
            hand: [...hostPlayer.currentHand],
            hasPicked: hostPlayer.hasPicked,
            packNumber: this.packNumber + 1,
            pickNumber: hostPlayer.picks.length + (hostPlayer.hasPicked ? 0 : 1),
            waitingFor: this.players.filter(p => !p.hasPicked).map(p => p.name)
        };
    }

    getPlayers() { return this.getPublicPlayers(); }
}

export const hostDraftManager = new HostDraftManager();
