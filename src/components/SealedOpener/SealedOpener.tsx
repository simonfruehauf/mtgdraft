import { downloadPool } from '../../services/tts';
import { speeds, usePreferences } from '../../context/preferences';
import { makePacks } from '../../services/packPlan';
import { SizeRail, PickChart } from '../TableTools';
import { useState, useEffect } from 'react';
import type { ScryfallCard, DraftSettings } from '../../types';
import { shouldRotateCard, fetchCardText } from '../../services/scryfall';
import { formatOracleText } from '../../services/textFormatter';
import { Card } from '../Card';
import { PoolView } from '../PoolView/PoolView';
import { sortCards } from '../../utils/cardUtils';
import './SealedOpener.css';

interface SealedOpenerProps {
    settings: DraftSettings;
    onBack: () => void;
}

export function SealedOpener({ settings, onBack }: SealedOpenerProps) {
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [currentPackIndex, setCurrentPackIndex] = useState(0);
    const [packsOpened, setPacksOpened] = useState<ScryfallCard[][]>([]);
    const { prefs } = usePreferences();
    const [revealed,setRevealed] = useState(0);
    const [retry,setRetry] = useState(0);
    const [showAllCards, setShowAllCards] = useState(false);
    const [hoveredCard, setHoveredCard] = useState<ScryfallCard | null>(null);
    const [cardText, setCardText] = useState<string>('');
    const [showExport, setShowExport] = useState(false);
    const [exportFormat, setExportFormat] = useState<'mtga' | 'scryfall'>('mtga');
    const [isFlipped, setIsFlipped] = useState(false);

    // Persistent hover handler - card stays displayed until a new one is hovered
    function handleCardHover(card: ScryfallCard) {
        if (hoveredCard?.id !== card.id) {
            setCardText('');
            setHoveredCard(card);
            setIsFlipped(false); // Reset flip state for new card
        }
    }

    // Effect to fetch card text when hover changes
    useEffect(() => {
        if (!hoveredCard) return;

        let ignore = false;
        fetchCardText(hoveredCard.id).then(text => {
            if (!ignore) setCardText(text);
        });

        return () => { ignore = true; };
    }, [hoveredCard]);

    useEffect(() => {
        let ignore = false;

        async function initPacks() {
            try {
                const packs = await makePacks(settings,1);
                if (!ignore) {
                    setPacksOpened(packs.map(round => round[0].cards));
                    setLoading(false);
                }
            } catch (err) {
                if (!ignore) {
                    console.error(err);
                    setError(err instanceof Error ? err.message : 'Failed to generate packs. Please try again.');
                    setLoading(false);
                }
            }
        }

        initPacks();

        return () => {
            ignore = true;
        };
    }, [settings,retry]);

    const currentPack = packsOpened[currentPackIndex] ?? [];
    const delay = speeds[prefs.speed];
    const visible = Math.min(revealed,currentPack.length);
    const isOpening = visible < currentPack.length;
    const allOpened = !isOpening && currentPackIndex === packsOpened.length-1;
    const openedCards = [...packsOpened.slice(0,currentPackIndex).flat(), ...currentPack.slice(0,visible)];

    useEffect(() => {
        if (!isOpening || delay<0) return;
        const timeout = setTimeout(()=>setRevealed(delay===0 ? currentPack.length : visible+1),delay);
        return ()=>clearTimeout(timeout);
    },[currentPackIndex, currentPack.length, delay, visible, isOpening]);

    useEffect(() => {
        if (!isOpening || showExport) return;
        const key = (event:KeyboardEvent) => {
            if (event.code!=='Space' || document.querySelector('dialog[open]') ||
                (event.target instanceof HTMLElement && event.target.matches('input,textarea,select'))) return;
            event.preventDefault();
            if (!event.repeat) setRevealed(delay<0 ? visible+1 : currentPack.length);
        };
        window.addEventListener('keydown',key);
        return ()=>window.removeEventListener('keydown',key);
    },[isOpening,showExport,delay,visible,currentPack.length]);

    function handleRetry() {
        setError(null);
        setLoading(true);
        setRetry(prev=>prev+1);
    }

    function openNextPack() {
        setHoveredCard(null);
        setCurrentPackIndex(currentPackIndex+1);
        setRevealed(0);
    }

    function openAllRemaining() {
        setHoveredCard(null);
        setCurrentPackIndex(packsOpened.length-1);
        setRevealed(packsOpened[packsOpened.length-1].length);
    }

    if (loading) {
        return (
            <div className="loading-container">
                <div className="spinner"></div>
                <p className="loading-text">Generating {settings.numberOfPacks} packs...</p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="error-container">
                <p className="error-text">{error}</p>
                <button className="btn btn-primary" onClick={handleRetry}>Retry</button>
                <button className="btn btn-secondary" onClick={onBack}>Back</button>
            </div>
        );
    }

    // MTGA format
    function generateMTGAExport(): string {
        const lines: string[] = ['Deck'];
        const cardCounts = new Map<string, { card: ScryfallCard, count: number }>();
        sortCards(openedCards).forEach(card => {
            const key = `${card.name}|${card.set}|${card.collector_number}`;
            const existing = cardCounts.get(key);
            if (existing) existing.count++;
            else cardCounts.set(key, { card, count: 1 });
        });
        for (const { card, count } of cardCounts.values()) {
            lines.push(`${count} ${card.name} (${card.set.toUpperCase()}) ${card.collector_number}`);
        }
        return lines.join('\n');
    }

    // Scryfall format with foil/variants
    function generateScryfallExport(): string {
        const lines: string[] = ['// Pool - ' + settings.setName, ''];
        const cardCounts = new Map<string, { card: ScryfallCard, count: number }>();
        sortCards(openedCards).forEach(card => {
            const key = card.id;
            const existing = cardCounts.get(key);
            if (existing) existing.count++;
            else cardCounts.set(key, { card, count: 1 });
        });
        for (const { card, count } of cardCounts.values()) {
            const foilMark = card._isFoil ? ' *F*' : '';
            lines.push(`${count} ${card.name} (${card.set.toUpperCase()}) ${card.collector_number}${foilMark}`);
        }
        return lines.join('\n');
    }


    function getExportContent(): string {
        switch (exportFormat) {
            case 'mtga': return generateMTGAExport();
            case 'scryfall': return generateScryfallExport();
        }
        return '';
    }

    function copyToClipboard() {
        navigator.clipboard.writeText(getExportContent()).then(() => {
            alert('Pool copied to clipboard!');
        });
    }

    // Card preview priority: Hovered -> nothing (unlike draft where selection matters)
    const previewCard = hoveredCard;

    return (
        <div className="sealed-layout">
            <div className="sealed-main">
                <SizeRail />
                <div className="sealed-header">
                    <button className="btn btn-secondary" onClick={onBack}>
                        ← Back
                    </button>
                    <div className="sealed-progress">
                        <h2>Box Brawl - {settings.setName}</h2>
                        <p className="pack-progress">
                            {currentPackIndex + Number(!isOpening)} / {settings.numberOfPacks} packs opened
                        </p>
                    </div>
                    <div className="sealed-actions">
                        {!allOpened && (
                            <>
                                <button
                                    className="btn btn-primary"
                                    onClick={() => isOpening ? setRevealed(delay<0 ? visible+1 : currentPack.length) : openNextPack()}
                                >
                                    {isOpening ? (delay<0 ? 'Flip card · Space' : 'Skip · Space') : 'Open Next Pack'}
                                </button>
                                <button
                                    className="btn btn-secondary"
                                    onClick={openAllRemaining}
                                >
                                    Open All
                                </button>
                            </>
                        )}
                        {allOpened && <button className="btn btn-secondary" onClick={() => downloadPool(openedCards,settings.setName)}>Download TTS</button>}
                        {allOpened && (
                            <button className="btn btn-secondary" onClick={() => setShowExport(true)}>
                                Export Pool
                            </button>
                        )}
                    </div>
                </div>

                {/* Current or Last Pack */}
                {currentPack && (
                    <div className="current-pack-section">
                        <h3>{allOpened ? 'Last Pack' : `Pack ${currentPackIndex + 1}`}</h3>
                        <div data-speed={prefs.speed} className={`pack-reveal ${isOpening ? 'opening' : ''}`}>
                            {currentPack.map((card, i) => {
                                const isRevealed = i < visible;
                                const rarityClass = card.rarity === 'mythic' ? 'is-mythic' :
                                    card.rarity === 'rare' ? 'is-rare' : '';
                                return (
                                    <div
                                        key={`${currentPackIndex}-${i}`}
                                        className={`pack-card-reveal flip-card ${isRevealed ? 'flipped' : ''} ${rarityClass}`}
                                        onMouseEnter={() => isRevealed && handleCardHover(card)}
                                    >
                                        <div className="flip-card-inner">
                                            <div className="flip-card-back">
                                                <div className="card-back-design" />
                                            </div>
                                            <div className="flip-card-front" aria-hidden={!isRevealed}>
                                                <Card card={card} />
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                <PickChart cards={openedCards} />
                {(showAllCards || allOpened) && openedCards.length > 0 && (
                    <PoolView
                        cards={openedCards}
                        onCardHover={handleCardHover}
                        title="Your Pool"
                        showAll={showAllCards}
                        onToggleShowAll={!allOpened ? () => setShowAllCards(!showAllCards) : undefined}
                        totalCardsCount={openedCards.length}
                    />
                )}

                {openedCards.length > 0 && !allOpened && !showAllCards && (
                    <div className="pool-toggle">
                        <button
                            className="btn btn-secondary"
                            onClick={() => setShowAllCards(true)}
                        >
                            Show Full Pool ({openedCards.length} cards)
                        </button>
                    </div>
                )}

            </div>

            {/* Sidebar for Preview */}
            <div className="sealed-sidebar">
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
            </div>

            {/* Export Modal */}
            {showExport && (
                <div className="export-modal-overlay" onClick={() => setShowExport(false)}>
                    <div className="export-modal" onClick={e => e.stopPropagation()}>
                        <h3>Export Pool</h3>

                        <div className="export-tabs">
                            <button
                                className={`export-tab ${exportFormat === 'mtga' ? 'active' : ''}`}
                                onClick={() => setExportFormat('mtga')}
                            >
                                MTG Arena
                            </button>
                            <button
                                className={`export-tab ${exportFormat === 'scryfall' ? 'active' : ''}`}
                                onClick={() => setExportFormat('scryfall')}
                            >
                                Scryfall
                            </button>
                        </div>

                        <p className="export-hint">
                            {exportFormat === 'mtga' && 'Standard Arena format for deck import.'}
                            {exportFormat === 'scryfall' && 'Includes foil status and variant info.'}
                        </p>

                        <textarea
                            readOnly
                            value={getExportContent()}
                            className="export-textarea"
                        />
                        <div className="export-actions">
                            <button className="btn btn-primary" onClick={copyToClipboard}>
                                Copy to Clipboard
                            </button>
                            <button className="btn btn-secondary" onClick={() => setShowExport(false)}>
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
