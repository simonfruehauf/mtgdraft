
/* eslint-disable @typescript-eslint/no-explicit-any */
import Peer, { type DataConnection } from 'peerjs';

export interface PeerMessage {
    type: string;
    payload: any;
}

export type MessageHandler = (data: PeerMessage, conn: DataConnection) => void;

class PeerService {
    private peer: Peer | null = null;
    private connections: Map<string, DataConnection> = new Map(); // id -> connection
    private messageHandlers: Map<string, MessageHandler[]> = new Map();
    private myId: string = '';

    // Initialize as Host
    initializeHost(): Promise<string> {
        this.disconnect();
        return new Promise((resolve, reject) => {
            // No ID provided = generate random ID (PeerJS default)
            const peer = this.peer = new Peer();

            peer.on('open', (id) => {
                if (peer !== this.peer) return;
                this.myId = id;
                console.log('Host initialized with ID:', id);
                resolve(id);
            });

            peer.on('connection', (conn) => {
                if (peer !== this.peer) return;
                this.handleConnection(conn);
            });

            this.peer.on('error', (err) => {
                console.error('Peer error:', err);
                reject(err);
            });
        });
    }

    // Initialize as Guest and connect to Host
    initializeGuest(hostId: string): Promise<DataConnection> {
        this.disconnect();
        return new Promise((resolve, reject) => {
            const peer = this.peer = new Peer(); // Generate our own ID first

            peer.on('open', (id) => {
                if (peer !== this.peer) return;
                this.myId = id;
                console.log('Guest initialized, connecting to:', hostId);
                const conn = peer.connect(hostId);

                conn.on('open', () => {
                    if (peer !== this.peer) return;
                    console.log('Connected to host');
                    this.handleConnection(conn);
                    resolve(conn);
                });

                conn.on('error', (err) => {
                    console.error('Connection error:', err);
                    reject(err);
                });
            });

            this.peer.on('error', (err) => {
                console.error('Peer error:', err);
                reject(err);
            });
        });
    }

    private closeListeners = new Set<(id: string) => void>();

    onClose(listener: (id: string) => void) {
        this.closeListeners.add(listener);
        return () => { this.closeListeners.delete(listener); };
    }

    private handleConnection(conn: DataConnection) {
        this.connections.set(conn.peer, conn);

        conn.on('data', (data: any) => {
            if (this.connections.get(conn.peer) !== conn) return;
            const message = data as PeerMessage;
            this.triggerHandlers(message, conn);
        });

        const removePeer = () => {
            if (this.connections.get(conn.peer) !== conn) return;
            this.connections.delete(conn.peer);
            this.closeListeners.forEach(listener => listener(conn.peer));
        };
        conn.on('close', removePeer);
        conn.on('error', removePeer);
    }

    on(type: string, handler: MessageHandler) {
        if (!this.messageHandlers.has(type)) {
            this.messageHandlers.set(type, []);
        }
        this.messageHandlers.get(type)!.push(handler);
    }

    off(type: string, handler: MessageHandler) {
        const handlers = this.messageHandlers.get(type);
        if (handlers) {
            this.messageHandlers.set(type, handlers.filter(h => h !== handler));
        }
    }

    // Trigger local handlers (for when we receive data)
    private triggerHandlers(message: PeerMessage, conn: DataConnection) {
        const handlers = this.messageHandlers.get(message.type);
        if (handlers) {
            handlers.forEach(h => h(message, conn));
        }
    }

    // Send to specific peer
    send(connId: string, type: string, payload: any) {
        const conn = this.connections.get(connId);
        if (conn && conn.open) {
            conn.send({ type, payload });
        }
    }

    // Broadcast to all (for Host)
    broadcast(type: string, payload: any) {
        this.connections.forEach(conn => {
            if (conn.open) {
                conn.send({ type, payload });
            }
        });
    }

    disconnect(drain = false) {
        const peer = this.peer;
        this.peer = null;
        this.myId = '';
        this.connections.clear();
        // Keep the manager's permanent listeners. Components unregister on unmount.
        if (!peer) return;
        // Allow queued final results to reach guests before closing the host transport.
        if (drain) setTimeout(() => peer.destroy(), 5000);
        else peer.destroy();
    }

    getId() {
        return this.myId;
    }
}

export const peerService = new PeerService();
