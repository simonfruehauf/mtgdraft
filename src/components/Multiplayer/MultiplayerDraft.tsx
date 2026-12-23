import { SizeRail, PickChart } from '../TableTools';
import { useState, useEffect } from 'react';

import { peerService, type PeerMessage } from '../../services/peerService';
import { hostDraftManager } from '../../services/HostDraftManager';
import { Card } from '../Card';
import { shouldRotateCard } from '../../services/scryfall';
import type { ScryfallCard } from '../../types';
import type { MultiplayerDraftState } from '../../types/multiplayer';
// Reuse styles from DraftPick
import '../DraftPick/DraftPick.css';

interface MultiplayerDraftProps {
    roomId: string; // Used to identify if we are host and context
    onComplete: (picks: ScryfallCard[]) => void;
}

export function MultiplayerDraft({ roomId, onComplete }: MultiplayerDraftProps) {
    const [gameState, setGameState] = useState<MultiplayerDraftState | null>(() => {
        // Initialize with host state if available and we are host
        if (roomId === peerService.getId()) {
            return hostDraftManager.getHostState();
        }
        return null;
    });
    const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
    const [myPicks, setMyPicks] = useState<ScryfallCard[]>([]);
    const [hostLost, setHostLost] = useState(false);

    // Check if we are host
    const isHost = roomId === peerService.getId();

    // Derived state
    const currentPack = gameState?.hand || [];
    const pickNumber = gameState?.pickNumber || 1;
    const packNumber = gameState?.packNumber || 1;

    useEffect(() => {
        const unsubscribeClose = peerService.onClose(id => {
            if (id === roomId) setHostLost(true);
        });
        let unsubscribeHost: (() => void) | undefined;

        // Common Handlers
        const handlePickConfirmed = (msg: PeerMessage) => {
            setMyPicks(prev => [...prev, msg.payload.card]);
            setGameState(prev => prev && { ...prev, hasPicked: true });
        };

        const handleStatusUpdate = (msg: PeerMessage) => {
            setGameState(prev => prev && { ...prev, waitingFor: msg.payload.waitingFor });
        };

        const handleDraftComplete = (msg: PeerMessage) => {
            onComplete(msg.payload.picks);
        };

        const handleDraftState = (msg: PeerMessage) => {
            setGameState(msg.payload);
        };

        peerService.on('pick_confirmed', handlePickConfirmed);
        peerService.on('player_status_update', handleStatusUpdate);
        peerService.on('draft_complete', handleDraftComplete);
        peerService.on('draft_state', handleDraftState);

        // Host specific subscription
        if (isHost) {
            // Initial state handled by useState lazy init

            unsubscribeHost = hostDraftManager.subscribe(setGameState, onComplete);
        }

        return () => {
            peerService.off('pick_confirmed', handlePickConfirmed);
            peerService.off('player_status_update', handleStatusUpdate);
            peerService.off('draft_complete', handleDraftComplete);
            peerService.off('draft_state', handleDraftState);
            unsubscribeClose();
            if (unsubscribeHost) unsubscribeHost();
        };
    }, [isHost, onComplete, roomId]);

    // State Polling (for Guests)
    // We poll every 5 seconds to ensure we don't get desynced or stuck waiting
    useEffect(() => {
        if (isHost) return;

        // Immediate request on mount
        peerService.send(roomId, 'request_state', {});

        const interval = setInterval(() => {
            peerService.send(roomId, 'request_state', {});
        }, 5000);

        return () => clearInterval(interval);
    }, [isHost, roomId]);

    const selectedCard = selectedSlot === null ? null : currentPack[selectedSlot];

    function handleConfirmPick(slot = selectedSlot) {
        if (slot === null || !currentPack[slot] || gameState?.hasPicked) return;
        setSelectedSlot(null);
        setHoveredCard(null);
        setGameState(prev => prev && { ...prev, hasPicked: true });
        if (isHost) {
            hostDraftManager.handleHostPick(slot);
            setMyPicks(prev => [...prev, currentPack[slot]]);
        } else {
            peerService.send(roomId, 'make_pick', { slot, pickNumber });
        }
    }

    // Hover state for zooming
    const [hoveredCard, setHoveredCard] = useState<ScryfallCard | null>(null);

    // Determines which card to preview (hovered > selected)
    const previewCard = hoveredCard || selectedCard;

    function handleCardHover(card: ScryfallCard) {
        setHoveredCard(card);
    }

    function handleCardLeave() {
        setHoveredCard(null);
    }

    if (hostLost) {
        return (
            <div className="waiting-screen">
                <h2>Connection to the host lost</h2>
                <button className="btn btn-primary" onClick={() => onComplete(myPicks)}>
                    View confirmed picks ({myPicks.length})
                </button>
            </div>
        );
    }

    if (!gameState) {
        return <div className="loading">Loading draft state...</div>;
    }

    if (gameState.hasPicked) {
        return (
            <div className="draft-layout">
                <div className="draft-main">
                <SizeRail />
                <div className="compact-chart"><PickChart cards={myPicks} /></div>
                    <div className="waiting-screen">
                        <h2>Pack {packNumber}, Pick {pickNumber}</h2>
                        <div className="waiting-animation">⏳</div>
                        <p>Waiting for other players...</p>
                        {gameState.waitingFor && gameState.waitingFor.length > 0 && (
                            <p className="waiting-details">Waiting for: {gameState.waitingFor.join(', ')}</p>
                        )}
                    </div>
                </div>
                {/* Still show sidebar while waiting so you can see your picks */}
                <div className="draft-sidebar">
                    <div className="card-preview-area">
                        {/* Empty preview when waiting/no hover */}
                        <div className="preview-placeholder">Waiting...</div>
                    </div>
                    {renderPickList()}
                </div>
            </div>
        );
    }

    function renderPickList() {
        return (
            <div className="pool-preview">
                    <PickChart cards={myPicks} />
                <h3>Your Picks ({myPicks.length})</h3>

                {(['mythic', 'rare', 'uncommon', 'common'] as const).map(rarity => {
                    const cards = myPicks.filter(c => c.rarity === rarity);
                    if (cards.length === 0) return null;

                    return (
                        <div key={rarity} className="pool-section">
                            <div className="pool-section-title">
                                <span className={`rarity-dot rarity-${rarity}`}></span>
                                {rarity.charAt(0).toUpperCase() + rarity.slice(1)} ({cards.length})
                            </div>
                            <div className="pool-cards">
                                {cards.map((card, i) => (
                                    <div
                                        key={`${card.id}-${i}`}
                                        className="pool-card-wrapper"
                                        onMouseEnter={() => handleCardHover(card)}
                                        onMouseLeave={handleCardLeave}
                                    >
                                        <Card card={card} size="small" />
                                    </div>
                                ))}
                            </div>
                        </div>
                    );
                })}
            </div>
        );
    }

    return (
        <div className="draft-layout">
            <div className="draft-main">
                <SizeRail />
                <div className="compact-chart"><PickChart cards={myPicks} /></div>
                <div className="draft-header">
                    <div className="draft-info">
                        <div className="draft-info-item">
                            <span className="draft-info-label">Pack</span>
                            <span className="draft-info-value">{packNumber}</span>
                        </div>
                        <div className="draft-info-item">
                            <span className="draft-info-label">Pick</span>
                            <span className="draft-info-value">{pickNumber}</span>
                        </div>
                    </div>
                    <div className="draft-controls">
                        <button
                            className="btn btn-primary"
                            disabled={!selectedCard}
                            onClick={() => handleConfirmPick()}
                        >
                            Confirm Pick
                        </button>
                    </div>
                </div>

                <div className="pack-container">
                    {currentPack.map((card, index) => (
                        <div
                            key={`${card.id}-${index}`}
                            className={`pack-card ${selectedSlot === index ? 'selected' : ''}`}
                            onClick={() => setSelectedSlot(index)}
                            onMouseEnter={() => handleCardHover(card)}
                            onMouseLeave={handleCardLeave}
                            onDoubleClick={() => handleConfirmPick(index)}
                        >
                            <Card
                                card={card}
                                selected={selectedSlot === index}
                                onClick={() => setSelectedSlot(index)}
                            />
                        </div>
                    ))}
                </div>
            </div>

            <div className="draft-sidebar">
                {/* Large Card Preview */}
                <div className="card-preview-area">
                    {previewCard ? (
                        // Note: We need to import shouldRotateCard or replicate it. 
                        // I will assume I need to fix imports in next step.
                        <div className={`preview-card fade-in ${shouldRotateCard(previewCard) ? 'rotated' : ''}`}>
                            <Card card={previewCard} size="large" />
                        </div>
                    ) : (
                        <div className="preview-placeholder">
                            Hover a card to view
                        </div>
                    )}
                </div>

                {renderPickList()}
            </div>
        </div>
    );
}
