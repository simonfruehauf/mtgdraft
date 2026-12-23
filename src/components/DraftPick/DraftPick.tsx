import { SizeRail, PickChart } from '../TableTools';
import { botSlot } from '../../services/botPick';
import { passAfterPicks } from '../../services/draftRound';
import { useState, useEffect, useRef, useCallback } from 'react';

import type { ScryfallCard, DraftSettings, BotPlayer } from '../../types';
import { makePacks } from '../../services/packPlan';
import { Card } from '../Card';
import { shouldRotateCard, fetchCardText } from '../../services/scryfall';
import { formatOracleText } from '../../services/textFormatter';
import './DraftPick.css';

interface DraftPickProps {
    settings: DraftSettings;
    onComplete: (picks: ScryfallCard[]) => void;
    onBack: () => void;
}

// Simple bot names
const BOT_NAMES = [
    'Jace Bot', 'Liliana Bot', 'Chandra Bot', 'Nissa Bot',
    'Gideon Bot', 'Ajani Bot', 'Teferi Bot', 'Karn Bot'
];

export function DraftPick({ settings, onComplete, onBack }: DraftPickProps) {
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // All boosters for the draft [packNumber][playerIndex]
    const [allBoosters, setAllBoosters] = useState<ScryfallCard[][][]>([]);

    // Current state
    const [packNumber, setPackNumber] = useState(0);
    const [pickNumber, setPickNumber] = useState(0);
    const [currentPack, setCurrentPack] = useState<ScryfallCard[]>([]);
    const [selectedCard, setSelectedCard] = useState<ScryfallCard | null>(null);
    const [pickedCards, setPickedCards] = useState<ScryfallCard[]>([]);

    // Bot state
    const [bots, setBots] = useState<BotPlayer[]>([]);
    const [botPacks, setBotPacks] = useState<ScryfallCard[][]>([]);

    // Timer
    const [timeLeft, setTimeLeft] = useState(settings.pickTimeSeconds);
    const [timerActive, setTimerActive] = useState(false);

    // Initialize draft
    useEffect(() => {
        initializeDraft();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    async function initializeDraft() {
        try {
            setError(null);
            setLoading(true);

            // Generate all boosters
            const boosters = await makePacks(settings);

            // Convert to 3D array [pack][player][cards]
            const boosterArrays: ScryfallCard[][][] = boosters.map(pack =>
                pack.map(booster => booster.cards.map(card => ({ ...card })))
            );

            setAllBoosters(boosterArrays);

            // Initialize bots
            const newBots: BotPlayer[] = [];
            for (let i = 1; i < settings.numberOfPlayers; i++) {
                newBots.push({
                    id: `bot-${i}`,
                    name: BOT_NAMES[i - 1] || `Bot ${i}`,
                    pickedCards: []
                });
            }
            setBots(newBots);

            // Set up first pack
            setCurrentPack(boosterArrays[0][0]);
            setBotPacks(boosterArrays[0].slice(1));
            setPickNumber(0);
            setPackNumber(0);
            setTimerActive(settings.pickTimeSeconds > 0);

        } catch (err) {
            console.error(err);
            setError(err instanceof Error ? err.message : 'Failed to generate boosters. Please try again.');
        } finally {
            setLoading(false);
        }
    }

    // Use a ref to access current pack without stale closures
    const currentPackRef = useRef(currentPack);
    currentPackRef.current = currentPack;

    // Timer countdown (only if timer is enabled)
    useEffect(() => {
        if (!timerActive || settings.pickTimeSeconds === 0) return;
        if (timeLeft <= 0) return;

        const timer = setInterval(() => {
            setTimeLeft(prev => {
                if (prev <= 1) {
                    // Auto-pick first card when timer runs out
                    const pack = currentPackRef.current;
                    if (pack.length > 0) {
                        setSelectedCard(null);
                        // We'll handle auto-pick via a state flag
                        setAutoPickTriggered(true);
                    }
                    return settings.pickTimeSeconds;
                }
                return prev - 1;
            });
        }, 1000);

        return () => clearInterval(timer);
    }, [timerActive, timeLeft, settings.pickTimeSeconds]);

    // State for auto-pick trigger
    const [autoPickTriggered, setAutoPickTriggered] = useState(false);

    // Handle auto-pick when triggered
    useEffect(() => {
        if (autoPickTriggered && currentPack.length > 0) {
            setAutoPickTriggered(false);
            confirmPick(currentPack[0]);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [autoPickTriggered, currentPack]);

    // Hover state for zooming - persists until a new card is hovered
    const [hoveredCard, setHoveredCard] = useState<ScryfallCard | null>(null);
    const [cardText, setCardText] = useState<string>('');
    const [isFlipped, setIsFlipped] = useState(false);

    function handleCardHover(card: ScryfallCard) {
        if (hoveredCard?.id !== card.id) {
            setHoveredCard(card);
            setIsFlipped(false);
        }
    }

    // Effect to fetch card text when selection or hover changes
    useEffect(() => {
        const card = hoveredCard || selectedCard;
        if (!card) {
            setCardText('');
            return;
        }

        let ignore = false;
        fetchCardText(card.id).then(text => {
            if (!ignore) setCardText(text);
        });

        return () => { ignore = true; };
    }, [hoveredCard, selectedCard]);

    // Keyboard navigation
    const handleKeyDown = useCallback((e: KeyboardEvent) => {
        if (document.querySelector('dialog[open]') || (e.target instanceof HTMLElement && e.target.matches('input, select, textarea, button'))) return;
        if (loading || currentPack.length === 0) return;

        // Number keys 1-9 to select cards
        if (e.key >= '1' && e.key <= '9') {
            const index = parseInt(e.key) - 1;
            if (index < currentPack.length) {
                setSelectedCard(currentPack[index]);
                setHoveredCard(currentPack[index]);
            }
            return;
        }

        // Arrow keys to navigate
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            const currentIndex = selectedCard
                ? currentPack.indexOf(selectedCard)
                : -1;

            let newIndex: number;
            if (e.key === 'ArrowLeft') {
                newIndex = currentIndex <= 0 ? currentPack.length - 1 : currentIndex - 1;
            } else {
                newIndex = currentIndex >= currentPack.length - 1 ? 0 : currentIndex + 1;
            }

            setSelectedCard(currentPack[newIndex]);
            setHoveredCard(currentPack[newIndex]);
            return;
        }

        // Enter to confirm pick
        if (e.key === 'Enter' && selectedCard) {
            e.preventDefault();
            confirmPick();
            return;
        }

        // Escape to deselect
        if (e.key === 'Escape') {
            setSelectedCard(null);
            return;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, currentPack, selectedCard]);

    useEffect(() => {
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [handleKeyDown]);

    function handleCardClick(card: ScryfallCard) {
        setSelectedCard(card);
        setIsFlipped(false);
    }

    // Allow double click to confirm immediately
    function handleCardDoubleClick(card: ScryfallCard) {
        confirmPick(card);
    }


    function confirmPick(card: ScryfallCard = selectedCard!) {
        if (!card || !currentPack.includes(card)) return;
        const newPicked = [...pickedCards, card];
        setPickedCards(newPicked);

        const slots = [currentPack.indexOf(card)];
        const newBots = bots.map((bot, i) => {
            const pack = botPacks[i];
            const slot = botSlot(pack, bot.pickedCards);
            slots.push(slot);
            return { ...bot, pickedCards: [...bot.pickedCards, pack[slot]] };
        });
        setBots(newBots);
        const nextHands = passAfterPicks([currentPack, ...botPacks], slots, packNumber);
        if (!nextHands) {
            // Pack is done, move to next pack
            const nextPackNumber = packNumber + 1;

            if (nextPackNumber >= settings.numberOfPacks) {
                // Draft complete!
                setTimerActive(false);
                onComplete(newPicked);
                return;
            }

            // Start next pack
            setPackNumber(nextPackNumber);
            setPickNumber(0);
            setCurrentPack(allBoosters[nextPackNumber][0]);
            setBotPacks(allBoosters[nextPackNumber].slice(1));
        } else {
            setCurrentPack(nextHands[0]);
            setBotPacks(nextHands.slice(1));
            setPickNumber(pickNumber + 1);
        }

        // Reset selection and timer
        setSelectedCard(null);
        setHoveredCard(null);
        if (settings.pickTimeSeconds > 0) {
            setTimeLeft(settings.pickTimeSeconds);
        }
    }

    if (loading) {
        return (
            <div className="loading-container">
                <div className="spinner"></div>
                <p className="loading-text">Generating boosters for {settings.setName}...</p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="error-container">
                <p className="error-text">{error}</p>
                <button className="btn btn-primary" onClick={initializeDraft}>Retry</button>
                <button className="btn btn-secondary" onClick={onBack}>Back</button>
            </div>
        );
    }

    // The card currently being shown in preview (zoomed)
    // Priority: Hovered Card -> Selected Card -> (maybe picked card? mostly not needed)
    const previewCard = hoveredCard || selectedCard;

    return (
        <div className="draft-layout">
            <div className="draft-main">
                <SizeRail />
                <div className="compact-chart"><PickChart cards={pickedCards} /></div>
                <div className="draft-header">
                    <div className="draft-info">
                        <div className="draft-info-item">
                            <span className="draft-info-label">Pack</span>
                            <span className="draft-info-value">{packNumber + 1} / {settings.numberOfPacks}</span>
                        </div>
                        <div className="draft-info-item">
                            <span className="draft-info-label">Pick</span>
                            <span className="draft-info-value">{pickNumber + 1}</span>
                        </div>
                    </div>

                    <div className="draft-controls">
                        <button
                            className="btn btn-primary confirm-pick-btn"
                            disabled={!selectedCard}
                            onClick={() => confirmPick()}
                        >
                            Confirm Pick
                        </button>

                        {settings.pickTimeSeconds > 0 ? (
                            <div className={`timer ${timeLeft <= 10 ? 'warning' : ''}`}>
                                {timeLeft}s
                            </div>
                        ) : (
                            <div className="timer timer-disabled">--:--</div>
                        )}
                    </div>
                </div>

                <div className="pack-container">
                    {currentPack.map((card, index) => (
                        <div
                            key={`${card.id}-${index}`}
                            className={`pack-card ${selectedCard === card ? 'selected' : ''}`}
                            onMouseEnter={() => handleCardHover(card)}
                            onClick={() => handleCardClick(card)}
                            onDoubleClick={() => handleCardDoubleClick(card)}
                        >
                            <Card
                                card={card}
                                selected={selectedCard === card}
                            />
                            {index < 9 && (
                                <span className="card-hotkey">{index + 1}</span>
                            )}
                        </div>
                    ))}
                </div>
            </div>

            <div className="draft-sidebar">
                {/* Large Card Preview */}
                <div className="card-preview-area">
                    {previewCard ? (
                        <div
                            className={`preview-card fade-in ${shouldRotateCard(previewCard) ? 'rotated' : ''} ${isFlipped ? 'flipped-view' : ''}`}
                            onClick={() => setIsFlipped(!isFlipped)}
                            style={{ cursor: 'pointer' }}
                            title="Click to flip"
                        >
                            <Card
                                card={previewCard}
                                size="large"
                                face={isFlipped ? 'back' : 'front'}
                            />
                        </div>
                    ) : (
                        <div className="preview-placeholder">
                            Hover a card to view
                        </div>
                    )}
                </div>

                {/* Card Text Display */}
                {previewCard && (
                    <div className="card-text-area">
                        <a
                            href={`https://scryfall.com/card/${previewCard.set}/${previewCard.collector_number}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="card-name-link"
                        >
                            {previewCard.name}
                        </a>
                        {cardText && (
                            <div className="card-text-content">{formatOracleText(cardText)}</div>
                        )}
                    </div>
                )}

                <div className="pool-preview">
                    <PickChart cards={pickedCards} />
                    <h3>Your Picks ({pickedCards.length})</h3>

                    {(['mythic', 'rare', 'uncommon', 'common'] as const).map(rarity => {
                        const cards = pickedCards.filter(c => c.rarity === rarity);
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
                                        >
                                            <Card card={card} size="small" />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
