import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
  Youtube,
} from 'lucide-react';
import { setPartyCinemaState, validateYouTubeUrlViaApi } from '../lib/firestoreService';
import {
  extractYouTubeVideoId,
  formatMediaTime,
  loadYouTubeIframeApi,
  type YTPlayerInstance,
} from '../lib/youtube';
import type { CinemaState, UserProfile } from '../types/xeqi';

interface YouTubeCinemaUrlModalProps {
  open: boolean;
  roomId: string;
  actor: UserProfile;
  currentAllowMods?: boolean;
  onClose: () => void;
}

export const YouTubeCinemaUrlModal: React.FC<YouTubeCinemaUrlModalProps> = ({
  open,
  roomId,
  actor,
  currentAllowMods = false,
  onClose,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [allowMods, setAllowMods] = useState(currentAllowMods);
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [preview, setPreview] = useState<{
    videoId: string;
    canonicalUrl: string;
    title: string;
    authorName: string;
    thumbnailUrl: string;
    embedRestricted: boolean;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setErrorMsg('');
      setPreview(null);
      setAllowMods(currentAllowMods);
    }
  }, [open, currentAllowMods]);

  if (!open) return null;

  const handleValidate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const localParsed = extractYouTubeVideoId(urlInput);
    if (!localParsed.valid || !localParsed.videoId) {
      setErrorMsg(localParsed.reason || 'Invalid YouTube link.');
      setPreview(null);
      return;
    }

    setChecking(true);
    try {
      const result = await validateYouTubeUrlViaApi(urlInput);
      setPreview(result);
    } catch {
      // Fallback to verified local parse if oEmbed endpoint is unreachable
      setPreview({
        videoId: localParsed.videoId,
        canonicalUrl: localParsed.canonicalUrl || `https://www.youtube.com/watch?v=${localParsed.videoId}`,
        title: `YouTube Video (${localParsed.videoId})`,
        authorName: 'YouTube',
        thumbnailUrl: `https://i.ytimg.com/vi/${localParsed.videoId}/hqdefault.jpg`,
        embedRestricted: false,
      });
    } finally {
      setChecking(false);
    }
  };

  const handleStartCinema = async () => {
    if (!preview) return;
    setStarting(true);
    setErrorMsg('');
    try {
      await setPartyCinemaState({
        roomId,
        actor,
        state: {
          enabled: true,
          videoId: preview.videoId,
          title: preview.title,
          status: 'playing',
          positionSec: 0,
          playbackUpdatedAtMs: Date.now(),
          allowModeratorControl: allowMods,
        },
        announceText: `started YouTube Cinema: ${preview.title}`,
      });
      setUrlInput('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start YouTube Cinema Mode.');
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#140F22] border border-purple-400/35 p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-full bg-rose-600/25 border border-rose-400/40 flex items-center justify-center text-rose-400">
              <Youtube className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-sm font-display font-bold text-white">YouTube Cinema Mode</h3>
              <p className="text-[11px] text-purple-200/70">Watch together in real-time with room seats</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white"
            aria-label="Close YouTube Cinema modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleValidate} className="space-y-3">
          <div>
            <label className="block text-xs text-purple-200 mb-1.5">Paste YouTube Video or Live Link</label>
            <div className="flex items-center gap-2">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... or youtu.be/..."
                required
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder:text-purple-300/45 focus:outline-none focus:border-purple-400"
              />
              <button
                type="submit"
                disabled={checking}
                className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-bold text-white disabled:opacity-60"
              >
                {checking ? 'Checking...' : 'Load'}
              </button>
            </div>
            <p className="mt-1.5 text-[10px] text-purple-300/70">
              Supports youtube.com/watch, youtu.be, youtube.com/live, shorts, and embed links.
            </p>
          </div>
        </form>

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {preview && (
          <div className="rounded-2xl bg-[#1A132D] border border-purple-400/25 p-3 space-y-3">
            <div className="flex items-center gap-3">
              <img
                src={preview.thumbnailUrl}
                alt={preview.title}
                className="w-24 h-14 rounded-xl object-cover bg-black shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-white line-clamp-2">{preview.title}</p>
                <p className="text-[11px] text-purple-200/75 truncate mt-0.5">
                  {preview.authorName} · ID: {preview.videoId}
                </p>
              </div>
            </div>

            {preview.embedRestricted && (
              <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 p-2.5 text-[11px] text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  This video may have embedding disabled by its uploader. You can still test playback or open directly on YouTube.
                </span>
              </div>
            )}

            <label className="flex items-center justify-between gap-2 rounded-xl bg-black/30 px-3 py-2 text-xs text-purple-100 cursor-pointer">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-purple-300" />
                Allow room moderators to control playback
              </span>
              <input
                type="checkbox"
                checked={allowMods}
                onChange={(e) => setAllowMods(e.target.checked)}
                className="accent-purple-500 w-4 h-4"
              />
            </label>

            <button
              type="button"
              disabled={starting}
              onClick={() => void handleStartCinema()}
              className="w-full min-h-[44px] rounded-full bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#2563EB] text-xs font-bold text-white shadow-lg disabled:opacity-60"
            >
              {starting ? 'Starting Cinema Mode...' : 'Start Watch Together'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

interface YouTubeCinemaPanelProps {
  roomId: string;
  cinema: CinemaState;
  actor: UserProfile;
  isOwner: boolean;
  isModerator: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenChangeVideo: () => void;
}

export const YouTubeCinemaPanel: React.FC<YouTubeCinemaPanelProps> = ({
  roomId,
  cinema,
  actor,
  isOwner,
  isModerator,
  isFullscreen,
  onToggleFullscreen,
  onOpenChangeVideo,
}) => {
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const currentLoadedVideoRef = useRef<string>('');
  const syncIgnoreRef = useRef(false);

  const [playerReady, setPlayerReady] = useState(false);
  const [embedErrorCode, setEmbedErrorCode] = useState<number | null>(null);
  const [localMuted, setLocalMuted] = useState(false);
  const [localVolume, setLocalVolume] = useState(85);
  const [currentTime, setCurrentTime] = useState(cinema.positionSec || 0);
  const [duration, setDuration] = useState(0);

  const canControl = isOwner || (isModerator && cinema.allowModeratorControl);

  const expectedServerTime = useMemo(() => {
    if (cinema.status === 'playing') {
      const elapsed = Math.max(0, (Date.now() - (cinema.playbackUpdatedAtMs || Date.now())) / 1000);
      return Math.max(0, (cinema.positionSec || 0) + elapsed);
    }
    return Math.max(0, cinema.positionSec || 0);
  }, [cinema.playbackUpdatedAtMs, cinema.positionSec, cinema.status]);

  // Initialize official YouTube IFrame Player API
  useEffect(() => {
    let cancelled = false;
    setEmbedErrorCode(null);

    void loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !playerContainerRef.current) return;
        if (playerRef.current) {
          try {
            playerRef.current.destroy();
          } catch {
            // Ignore cleanup error
          }
          playerRef.current = null;
        }

        currentLoadedVideoRef.current = cinema.videoId;
        const player = new YT.Player(playerContainerRef.current, {
          videoId: cinema.videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: cinema.status === 'playing' ? 1 : 0,
            controls: 1,
            rel: 0,
            playsinline: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              setPlayerReady(true);
              ev.target.setVolume(localVolume);
              if (localMuted) ev.target.mute();
              const startSec = expectedServerTime;
              if (startSec > 1) {
                ev.target.seekTo(startSec, true);
              }
              if (cinema.status === 'playing') {
                ev.target.playVideo();
              } else {
                ev.target.pauseVideo();
              }
              setDuration(ev.target.getDuration() || 0);
            },
            onStateChange: (ev) => {
              if (cancelled || syncIgnoreRef.current) return;
              setDuration(ev.target.getDuration() || 0);
            },
            onError: (ev) => {
              if (cancelled) return;
              setEmbedErrorCode(ev.data);
            },
          },
        });
        playerRef.current = player;
      })
      .catch(() => {
        if (!cancelled) {
          setEmbedErrorCode(150);
        }
      });

    return () => {
      cancelled = true;
      setPlayerReady(false);
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore destroy error
        }
        playerRef.current = null;
      }
    };
    // Re-init cleanly only when cinema videoId changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cinema.videoId]);

  // Synchronize remote playback changes (status + position) across all connected room users
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !playerReady || embedErrorCode !== null) return;

    syncIgnoreRef.current = true;
    try {
      const targetPos = expectedServerTime;
      const actualPos = player.getCurrentTime?.() || 0;
      if (Math.abs(actualPos - targetPos) > 1.8) {
        player.seekTo(targetPos, true);
      }
      if (cinema.status === 'playing') {
        player.playVideo();
      } else {
        player.pauseVideo();
      }
    } catch {
      // Ignore transient YT API call error
    } finally {
      window.setTimeout(() => {
        syncIgnoreRef.current = false;
      }, 350);
    }
  }, [cinema.status, cinema.positionSec, cinema.playbackUpdatedAtMs, expectedServerTime, playerReady, embedErrorCode]);

  // Keep UI time ticker updated while playing
  useEffect(() => {
    const interval = window.setInterval(() => {
      const player = playerRef.current;
      if (player && playerReady) {
        try {
          const cur = player.getCurrentTime?.();
          const dur = player.getDuration?.();
          if (typeof cur === 'number' && !Number.isNaN(cur)) setCurrentTime(cur);
          if (typeof dur === 'number' && dur > 0) setDuration(dur);
        } catch {
          // Ignore polling error
        }
      }
    }, 800);
    return () => window.clearInterval(interval);
  }, [playerReady]);

  const handleHostPlaybackUpdate = async (nextStatus: 'playing' | 'paused', nextPositionSec?: number) => {
    if (!canControl) return;
    const pos =
      typeof nextPositionSec === 'number'
        ? Math.max(0, nextPositionSec)
        : Math.max(0, playerRef.current?.getCurrentTime?.() || currentTime || 0);
    await setPartyCinemaState({
      roomId,
      actor,
      state: {
        enabled: true,
        videoId: cinema.videoId,
        title: cinema.title,
        status: nextStatus,
        positionSec: pos,
        playbackUpdatedAtMs: Date.now(),
        allowModeratorControl: cinema.allowModeratorControl,
      },
    });
  };

  const handleEndCinema = async () => {
    if (!canControl) return;
    await setPartyCinemaState({
      roomId,
      actor,
      state: {
        enabled: false,
        videoId: '',
        title: '',
        status: 'ended',
        positionSec: 0,
        playbackUpdatedAtMs: Date.now(),
        allowModeratorControl: cinema.allowModeratorControl,
      },
      announceText: 'ended YouTube Cinema Mode',
    });
  };

  const handleLocalVolumeChange = (val: number) => {
    setLocalVolume(val);
    setLocalMuted(val === 0);
    if (playerRef.current) {
      playerRef.current.setVolume(val);
      if (val === 0) playerRef.current.mute();
      else playerRef.current.unMute();
    }
  };

  const handleToggleLocalMute = () => {
    const next = !localMuted;
    setLocalMuted(next);
    if (playerRef.current) {
      if (next) playerRef.current.mute();
      else {
        playerRef.current.unMute();
        playerRef.current.setVolume(localVolume || 80);
      }
    }
  };

  const youtubeWatchUrl = `https://www.youtube.com/watch?v=${cinema.videoId}`;

  return (
    <div className="w-full rounded-2xl bg-[#0D0819]/95 border border-purple-500/35 overflow-hidden shadow-[0_8px_30px_rgba(124,58,237,0.28)] flex flex-col">
      {/* Cinema Top Status Strip */}
      <div className="px-3 py-2 bg-[#160F29] border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600/25 border border-rose-400/35 text-[10px] font-bold text-rose-200 shrink-0">
            <Youtube className="w-3 h-3" />
            CINEMA
          </span>
          <p className="text-xs font-semibold text-white truncate">{cinema.title || 'YouTube Cinema'}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
            aria-label={isFullscreen ? 'Exit fullscreen cinema' : 'Fullscreen cinema'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          {canControl && (
            <button
              type="button"
              onClick={() => void handleEndCinema()}
              className="px-2.5 py-1 rounded-full bg-rose-600/80 hover:bg-rose-600 text-[10px] font-bold text-white"
            >
              Exit Cinema
            </button>
          )}
        </div>
      </div>

      {/* Official YouTube Player Stage or Embed-Restricted Fallback */}
      <div className={`relative w-full bg-black ${isFullscreen ? 'aspect-video max-h-[60vh]' : 'aspect-video max-h-[240px] sm:max-h-[300px]'}`}>
        {embedErrorCode !== null ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-gradient-to-b from-[#160F29] to-[#080511] space-y-2.5">
            <AlertTriangle className="w-8 h-8 text-amber-400" />
            <p className="text-xs font-bold text-white">
              Embedded playback unavailable for this YouTube video (Code {embedErrorCode})
            </p>
            <p className="text-[11px] text-purple-200/75 max-w-xs">
              The video owner disabled embedded playback or the video is unavailable. You can open it directly on YouTube.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <a
                href={youtubeWatchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-full bg-rose-600 text-xs font-bold text-white inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open on YouTube
              </a>
              {canControl && (
                <button
                  type="button"
                  onClick={onOpenChangeVideo}
                  className="px-3.5 py-2 rounded-full bg-white/10 text-xs font-semibold text-white"
                >
                  Change Video
                </button>
              )}
            </div>
          </div>
        ) : (
          <div ref={playerContainerRef} className="w-full h-full" />
        )}
      </div>

      {/* Synchronized Host Controls + Local Audio Controls */}
      <div className="px-3 py-2 bg-[#140E26] border-t border-white/10 space-y-2">
        {duration > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono tabular-nums text-purple-200/80 w-10">
              {formatMediaTime(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(1, Math.floor(duration))}
              value={Math.min(Math.floor(duration), Math.floor(currentTime))}
              disabled={!canControl}
              onChange={(e) => {
                const nextSec = Number(e.target.value);
                setCurrentTime(nextSec);
                void handleHostPlaybackUpdate(cinema.status === 'playing' ? 'playing' : 'paused', nextSec);
              }}
              className="flex-1 accent-purple-500 h-1.5 cursor-pointer disabled:opacity-60"
            />
            <span className="text-[10px] font-mono tabular-nums text-purple-200/80 w-10 text-right">
              {formatMediaTime(duration)}
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 flex-wrap">
          {canControl ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleHostPlaybackUpdate(cinema.status === 'playing' ? 'paused' : 'playing')}
                className="px-3 py-1.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-[11px] font-bold text-white inline-flex items-center gap-1"
              >
                {cinema.status === 'playing' ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {cinema.status === 'playing' ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => void handleHostPlaybackUpdate('playing', Math.max(0, currentTime - 10))}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/15 text-white flex items-center justify-center"
                title="Back 10s"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleHostPlaybackUpdate('playing', currentTime + 10)}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/15 text-white flex items-center justify-center"
                title="Forward 10s"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleHostPlaybackUpdate('playing', 0)}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/15 text-white flex items-center justify-center"
                title="Restart video"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onOpenChangeVideo}
                className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/15 text-[10px] font-semibold text-purple-100"
              >
                Change
              </button>
            </div>
          ) : (
            <div className="text-[11px] text-purple-200/80 flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${cinema.status === 'playing' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
              <span>Synced with {cinema.updatedByName || 'Host'} ({cinema.status})</span>
            </div>
          )}

          {/* Client local video audio control */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleLocalMute}
              className="w-7 h-7 rounded-full bg-white/10 text-purple-100 flex items-center justify-center"
              aria-label={localMuted ? 'Unmute cinema audio' : 'Mute cinema audio'}
            >
              {localMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-300" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={localMuted ? 0 : localVolume}
              onChange={(e) => handleLocalVolumeChange(Number(e.target.value))}
              className="w-16 accent-pink-500 h-1 cursor-pointer"
              aria-label="Cinema video volume"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
