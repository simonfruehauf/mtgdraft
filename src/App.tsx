import { Settings, PreferencesProvider } from './components/TableTools';
import { useEffect } from 'react';
import { peerService } from './services/peerService';
import { Routes, Route, useNavigate, Navigate, useLocation, useParams } from 'react-router-dom';
import { DraftProvider, useDraft } from './context/DraftContext';
import { SetSelector } from './components/SetSelector';
import { DraftPick } from './components/DraftPick';
import { SealedOpener } from './components/SealedOpener';
import { DraftComplete } from './components/DraftComplete';
import { Lobby } from './components/Multiplayer/Lobby';
import { MultiplayerDraft } from './components/Multiplayer/MultiplayerDraft';

import type { DraftSettings, ScryfallCard } from './types';
import { makePacks } from './services/packPlan';
import { hostDraftManager } from './services/HostDraftManager';
import type { MultiPlayer } from './types/multiplayer';
import { sortCards } from './utils/cardUtils';
import './index.css';

function DraftRoute() {
  const { draftSettings, endDraft } = useDraft();
  const navigate = useNavigate();

  const handleBackToHome = () => {
    endDraft();
    navigate('/');
  };

  if (!draftSettings) return <Navigate to="/" />;

  // TODO: Refactor DraftPick to use context directly later
  // For now, adaptable wrapper
  return (
    <div className="container">
      <DraftPick
        settings={draftSettings}
        onComplete={(picks) => {
          // We can save picks to context here if needed, 
          // but DraftPick will eventually do it itself
          navigate('/complete', { state: { picks, settings: draftSettings } });
        }}
        onBack={handleBackToHome}
      />
    </div>
  );
}

function SealedRoute() {
  const { draftSettings, endDraft } = useDraft();
  const navigate = useNavigate();

  const handleBackToHome = () => {
    endDraft();
    navigate('/');
  };

  if (!draftSettings) return <Navigate to="/" />;
  return (
    <SealedOpener
      settings={draftSettings}
      onBack={handleBackToHome}
    />
  );
}

function LobbyRoute() {
  const { draftSettings, endDraft } = useDraft();
  const navigate = useNavigate();

  const handleBackToHome = () => {
    endDraft();
    navigate('/');
  };

  if (!draftSettings) return <Navigate to="/" />;

  const handleLobbyStart = async (roomId: string, players: MultiPlayer[]) => {
    try {
      const boosters = await makePacks(draftSettings, players.length);

      if (peerService.getId() !== roomId) return;
      const seats = hostDraftManager.getPlayers();
      if (players.length !== seats.length || players.some((player, i) => player.id !== seats[i].id)) {
        throw new Error('The lobby changed while generating packs. Please start again.');
      }

      const packsForServer: ScryfallCard[][][] = [];
      for (let i = 0; i < players.length; i++) {
        packsForServer.push([]);
      }

      for (let packIdx = 0; packIdx < boosters.length; packIdx++) {
        const packRound = boosters[packIdx];
        for (let playerIdx = 0; playerIdx < packRound.length; playerIdx++) {
          packsForServer[playerIdx].push(packRound[playerIdx].cards);
        }
      }

      hostDraftManager.startDraft(packsForServer);
      navigate(`/multiplayer/${roomId}`);
    } catch (err) {
      console.error("Failed to generate multiplayer packs", err);
      if (peerService.getId() === roomId) throw err;
    }
  };

  return (
    <div className="container">
      <Lobby
        settings={draftSettings}
        onHostStart={handleLobbyStart}
        onGameStart={(roomId) => navigate(`/multiplayer/${roomId}`)}
        onBack={handleBackToHome}
      />
    </div>
  );
}

function MultiplayerGameRoute() {
  const { draftSettings } = useDraft();
  const navigate = useNavigate();

  const { roomId } = useParams();
  if (!roomId || !draftSettings || !peerService.getId()) return <Navigate to="/" replace />;

  return (
    <div className="container">
      <MultiplayerDraft
        roomId={roomId}
        onComplete={(picks) => navigate('/complete', { state: { picks, settings: draftSettings } })}
      />
    </div>
  );
}

// Custom Complete Page wrapper to read state
function CompleteRoute() {
  const { startDraft, endDraft } = useDraft();
  const navigate = useNavigate();

  const handleBackToHome = () => {
    endDraft();
    navigate('/');
  };

  // This is a bit hacky, but robust for now.
  // In a real app we'd use useLocation() state.
  // We'll leave it as a placeholder until we refactor DraftComplete fully.
  // Actually, let's allow passing props via location state
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const state = (window.history.state as any)?.usr || {};
  const picks = state.picks as ScryfallCard[];
  const settings = state.settings as DraftSettings;

  if (!picks || !settings) return <Navigate to="/" />;

  return (
    <DraftComplete
      picks={picks}
      setName={settings.setName}
      onNewDraft={handleBackToHome}
      onRedoDraft={() => {
        // Restart with same settings
        startDraft(settings);
        navigate(settings.draftMode === 'multiplayer' ? '/lobby' : '/draft');
      }}
      onExport={() => {
        const sortedPicks = sortCards(picks);
        const lines = ['Deck'];
        sortedPicks.forEach(card => {
          lines.push(`1 ${card.name} (${card.set.toUpperCase()}) ${card.collector_number}`);
        });
        navigator.clipboard.writeText(lines.join('\n'));
        alert('Deck copied to clipboard!');
      }}
    />
  );
}

function AppContent() {
  const navigate = useNavigate();
  const { startDraft, endDraft, draftSettings } = useDraft();

  const { pathname } = useLocation();
  useEffect(() => {
    if (!pathname.startsWith('/multiplayer/')) {
      hostDraftManager.reset();
      peerService.disconnect();
    }
  }, [pathname]);

  function handleSetSelect(settings: DraftSettings) {
    startDraft(settings);

    if (settings.draftMode === 'sealed') {
      navigate('/sealed');
    } else if (settings.draftMode === 'multiplayer') {
      navigate('/lobby');
    } else {
      navigate('/draft');
    }
  }

  function handleBackToHome() {
    endDraft();
    navigate('/');
  }

  return (
    <div className="app">
      <header className="header">
        <a href="/" className="logo" onClick={(e) => { e.preventDefault(); handleBackToHome(); }}>
          MTG Draft Simulator
        </a>
        <div className="nav-links">
          <Settings />

          {draftSettings && (
            <button className="btn btn-ghost" onClick={handleBackToHome}>
              New Draft
            </button>
          )}
        </div>
      </header>

      <main className="main">
        <Routes>
          <Route path="/" element={<SetSelector onSelect={handleSetSelect} />} />
          <Route path="/draft" element={<DraftRoute />} />
          <Route path="/sealed" element={<SealedRoute />} />
          <Route path="/lobby" element={<LobbyRoute />} />
          <Route path="/multiplayer/:roomId" element={<MultiplayerGameRoute />} />
          <Route path="/complete" element={<CompleteRoute />} />

        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <DraftProvider>
      <PreferencesProvider><AppContent /></PreferencesProvider>
    </DraftProvider>
  );
}
