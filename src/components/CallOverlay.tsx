import React, { useEffect, useRef, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import type { IAgoraRTCRemoteUser } from 'agora-rtc-sdk-ng';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Coins,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  Volume2,
  VolumeX,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { agoraController } from '../lib/agoraService';
import { db } from '../lib/firebase';
import {
  acceptCallSessionAtomic,
  endActiveCallSession,
  rejectOrMissCallSession,
} from '../lib/firestoreService';
import { AUDIO_CALL_POINT_COST, formatDurationClock } from '../lib/formatters';
import type { CallSession, CallType, UserProfile } from '../types/xeqi';

interface CallConfirmModalProps {
  target: Pick<UserProfile, 'uid' | 'username' | 'avatarUrl'>;
  callType: CallType;
  currentPoints: number;
  loading?: boolean;
  error?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export const CallConfirmModal: React.FC<CallConfirmModalProps> = ({
  target,
  callType,
  currentPoints,
  loading,
  error,
  onConfirm,
  onCancel,
}) => {
  const isAudio = callType === 'audio';
  const hasEnoughPoints = !isAudio || currentPoints >= AUDIO_CALL_POINT_COST;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="max-w-sm w-full rounded-3xl bg-[#140F22] border border-purple-400/30 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center ${
                isAudio ? 'bg-purple-600/30 text-purple-200' : 'bg-sky-500/25 text-sky-200'
              }`}
            >
              {isAudio ? <Phone className="w-5 h-5" /> : <Video className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="text-base font-display font-bold text-white">
                {isAudio ? 'Confirm Audio Call' : 'Start Video Call'}
              </h3>
              <p className="text-xs text-purple-200/75">Calling {target.username}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isAudio ? (
          <div className="rounded-2xl bg-[#1D1531] border border-amber-400/30 p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-purple-200/80">Audio Call Fee</span>
              <span className="font-mono font-bold text-amber-300 flex items-center gap-1">
                <Coins className="w-3.5 h-3.5" />
                {AUDIO_CALL_POINT_COST} Points
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-purple-200/80">Your Point Balance</span>
              <span className={`font-mono font-bold ${hasEnoughPoints ? 'text-emerald-300' : 'text-rose-300'}`}>
                {currentPoints.toLocaleString()} pts
              </span>
            </div>
            <p className="text-[11px] text-purple-200/75 pt-1 border-t border-white/10">
              50 points will be deducted from your balance <strong>only if</strong> {target.username} accepts.
              Rejected, missed, or failed calls cost 0 points.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#152036] border border-sky-400/30 p-4 text-xs text-sky-100">
            1-to-1 Video Calls are <strong>free</strong> (0 points charged). Make sure camera &amp; microphone
            permissions are allowed.
          </div>
        )}

        {!hasEnoughPoints && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2.5 text-xs text-rose-200">
            Insufficient points. You need at least {AUDIO_CALL_POINT_COST} points to initiate an Audio Call.
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-full bg-white/10 text-xs font-semibold text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!hasEnoughPoints || loading}
            onClick={onConfirm}
            className="min-h-[44px] rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] disabled:opacity-45 text-xs font-bold text-white"
          >
            {loading ? 'Connecting...' : isAudio ? 'Call (50 pts on accept)' : 'Call Now'}
          </button>
        </div>
      </div>
    </div>
  );
};

export const CallOverlay: React.FC = () => {
  const { authReady, firebaseUser } = useAuth();
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [agoraConnected, setAgoraConnected] = useState(false);
  const [connectionState, setConnectionState] = useState('DISCONNECTED');
  const [callError, setCallError] = useState('');
  const [remoteUsers, setRemoteUsers] = useState<IAgoraRTCRemoteUser[]>([]);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [cameraCount, setCameraCount] = useState(0);
  const [speakerVolume, setSpeakerVolume] = useState(100);
  const [durationSec, setDurationSec] = useState(0);

  const localVideoRef = useRef<HTMLDivElement | null>(null);
  const remoteVideoRef = useRef<HTMLDivElement | null>(null);
  const joinedCallIdRef = useRef<string | null>(null);

  // Listen for ringing or active 1-to-1 calls involving current user
  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setActiveCall(null);
      return;
    }
    const q = query(
      collection(db, 'calls'),
      where('participantIds', 'array-contains', firebaseUser.uid),
      limit(20)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs
        .map((d) => d.data() as CallSession)
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      const live = list.find((c) => c.status === 'accepted' || c.status === 'ringing') || null;
      setActiveCall(live);
    });
    return unsub;
  }, [authReady, firebaseUser]);

  // Missed-call timeout after 45s of ringing
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'ringing' || !firebaseUser) return;
    if (activeCall.callerId !== firebaseUser.uid) return;
    const timer = window.setTimeout(() => {
      void rejectOrMissCallSession({
        callId: activeCall.id,
        outcome: 'missed',
        reason: 'No answer after 45s',
      });
    }, 45_000);
    return () => window.clearTimeout(timer);
  }, [activeCall, firebaseUser]);

  // Duration ticker while accepted
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'accepted') {
      setDurationSec(0);
      return;
    }
    const interval = window.setInterval(() => {
      setDurationSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [activeCall?.id, activeCall?.status]);

  // Connect to Agora RTC channel once call status transitions to 'accepted'
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'accepted') {
      if (joinedCallIdRef.current) {
        joinedCallIdRef.current = null;
        setAgoraConnected(false);
        setRemoteUsers([]);
        void agoraController.leaveActiveChannel();
      }
      return;
    }

    if (joinedCallIdRef.current === activeCall.id) return;
    joinedCallIdRef.current = activeCall.id;
    let cancelled = false;

    (async () => {
      setConnecting(true);
      setCallError('');
      try {
        const res = await agoraController.joinCallChannel({
          callId: activeCall.id,
          channelName: activeCall.channelName,
          callType: activeCall.callType,
          localVideoContainer: localVideoRef.current,
          callbacks: {
            onRemoteUsersChanged: (users) => setRemoteUsers(users),
            onConnectionStateChanged: (st) => setConnectionState(st),
            onError: (msg) => setCallError(msg),
          },
        });
        if (!cancelled) {
          setAgoraConnected(res.connected);
          setCameraCount(res.cameraCount);
          if (res.micUnavailableReason) setCallError(res.micUnavailableReason);
        }
      } catch (err) {
        if (!cancelled) {
          setCallError(err instanceof Error ? err.message : 'Unable to connect Agora media.');
        }
      } finally {
        if (!cancelled) setConnecting(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeCall?.id, activeCall?.status, activeCall?.channelName, activeCall?.callType]);

  // Play remote video when subscribed
  useEffect(() => {
    const remoteWithVideo = remoteUsers.find((u) => u.hasVideo && u.videoTrack);
    if (remoteWithVideo?.videoTrack && remoteVideoRef.current) {
      remoteWithVideo.videoTrack.play(remoteVideoRef.current);
    }
    if (activeCall?.callType === 'video' && localVideoRef.current && agoraConnected && !cameraOff) {
      agoraController.playLocalVideo(localVideoRef.current);
    }
  }, [remoteUsers, activeCall?.callType, agoraConnected, cameraOff]);

  if (!activeCall || !firebaseUser) return null;

  const isCaller = activeCall.callerId === firebaseUser.uid;
  const peerName = isCaller ? activeCall.receiverName : activeCall.callerName;
  const peerAvatar = isCaller ? activeCall.receiverAvatar : activeCall.callerAvatar;
  const isVideo = activeCall.callType === 'video';
  const hasRemoteVideo = remoteUsers.some((u) => u.hasVideo && u.videoTrack);

  const handleAccept = async () => {
    setConnecting(true);
    setCallError('');
    try {
      await acceptCallSessionAtomic({
        callId: activeCall.id,
        receiverUid: firebaseUser.uid,
      });
    } catch (err) {
      setCallError(err instanceof Error ? err.message : 'Could not accept call.');
    } finally {
      setConnecting(false);
    }
  };

  const handleReject = async () => {
    await rejectOrMissCallSession({
      callId: activeCall.id,
      outcome: 'rejected',
      reason: 'Declined by receiver',
    });
  };

  const handleHangup = async () => {
    await agoraController.leaveActiveChannel();
    await endActiveCallSession({
      callId: activeCall.id,
      durationSec,
    });
  };

  return (
    <div className="fixed inset-0 z-[70] bg-[#07040F] flex flex-col justify-between p-6 text-white overflow-hidden">
      {/* Background Video / Cosmic Backdrop */}
      {isVideo && activeCall.status === 'accepted' ? (
        <div className="absolute inset-0 bg-black">
          <div ref={remoteVideoRef} className="w-full h-full" />
          {!hasRemoteVideo && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#090514]/90">
              <div className="w-24 h-24 rounded-full bg-purple-700/50 border-2 border-purple-400/50 overflow-hidden flex items-center justify-center text-2xl font-display font-bold">
                {peerAvatar ? (
                  <img src={peerAvatar} alt={peerName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  peerName.slice(0, 2).toUpperCase()
                )}
              </div>
              <p className="mt-3 text-sm text-purple-200/80">Waiting for {peerName}&apos;s video...</p>
            </div>
          )}
          {/* Local Camera Floating Preview */}
          <div className="absolute top-20 right-4 w-28 h-40 rounded-2xl overflow-hidden border border-white/25 bg-[#120D20] shadow-xl">
            <div ref={localVideoRef} className={`w-full h-full ${cameraOff ? 'hidden' : ''}`} />
            {cameraOff && (
              <div className="w-full h-full flex items-center justify-center text-purple-300/70">
                <VideoOff className="w-6 h-6" />
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-purple-600/30 blur-3xl" />
          <div className="absolute bottom-0 right-0 w-96 h-96 rounded-full bg-blue-600/25 blur-3xl" />
        </div>
      )}

      {/* Top Call Status Header */}
      <div className="relative z-10 flex items-center justify-between pt-4">
        <div className="px-3.5 py-1.5 rounded-full bg-black/50 backdrop-blur-md border border-white/15 text-xs font-medium flex items-center gap-2">
          {isVideo ? <Video className="w-3.5 h-3.5 text-sky-300" /> : <Phone className="w-3.5 h-3.5 text-purple-300" />}
          <span>{isVideo ? 'Video Call · Free' : 'Private Audio Call'}</span>
          {activeCall.callType === 'audio' && activeCall.chargeProcessed && (
            <span className="text-[10px] font-mono text-amber-300">· 50 pts billed</span>
          )}
        </div>

        {activeCall.status === 'accepted' && (
          <div className="px-3.5 py-1.5 rounded-full bg-black/50 backdrop-blur-md border border-white/15 text-xs font-mono font-bold text-emerald-300">
            {formatDurationClock(durationSec)}
          </div>
        )}
      </div>

      {/* Reconnecting Banner */}
      {connectionState === 'RECONNECTING' && (
        <div className="relative z-10 mx-auto px-4 py-2 rounded-full bg-amber-500/25 border border-amber-400/50 text-xs text-amber-100 flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          Reconnecting network...
        </div>
      )}

      {/* Center Caller Info (visible when audio call or ringing) */}
      {(activeCall.status === 'ringing' || !isVideo) && (
        <div className="relative z-10 flex flex-col items-center text-center space-y-4 my-auto">
          <div className="relative">
            {activeCall.status === 'ringing' && (
              <span className="absolute -inset-3 rounded-full border-2 border-purple-400/50 animate-ping" />
            )}
            <div className="w-28 h-28 rounded-full p-1 bg-gradient-to-tr from-[#8B5CF6] via-fuchsia-500 to-amber-400">
              {peerAvatar ? (
                <img
                  src={peerAvatar}
                  alt={peerName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-cover bg-[#130A29]"
                />
              ) : (
                <div className="w-full h-full rounded-full bg-[#130A29] flex items-center justify-center text-2xl font-display font-bold">
                  {peerName.slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>
          </div>

          <div>
            <h2 className="text-2xl font-display font-bold text-white">{peerName}</h2>
            <p className="text-sm text-purple-200/80 mt-1">
              {activeCall.status === 'ringing'
                ? isCaller
                  ? 'Ringing...'
                  : isVideo
                  ? 'Incoming Free Video Call'
                  : 'Incoming Private Audio Call'
                : connecting
                ? 'Connecting Agora media...'
                : agoraConnected
                ? 'Connected'
                : 'Audio connected'}
            </p>
          </div>
        </div>
      )}

      {/* Bottom Controls */}
      <div className="relative z-10 space-y-4 pb-6">
        {callError && (
          <div className="max-w-md mx-auto rounded-2xl bg-rose-500/20 border border-rose-500/40 px-4 py-2.5 text-xs text-rose-100 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{callError}</span>
          </div>
        )}

        {activeCall.status === 'ringing' ? (
          isCaller ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => void handleHangup()}
                className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center shadow-lg"
                aria-label="Cancel call"
              >
                <PhoneOff className="w-7 h-7 text-white" />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-10">
              <button
                type="button"
                onClick={() => void handleReject()}
                className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center shadow-lg"
                aria-label="Reject call"
              >
                <PhoneOff className="w-7 h-7 text-white" />
              </button>
              <button
                type="button"
                disabled={connecting}
                onClick={() => void handleAccept()}
                className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-400 flex items-center justify-center shadow-lg disabled:opacity-60"
                aria-label="Accept call"
              >
                {isVideo ? <Video className="w-7 h-7 text-slate-950" /> : <Phone className="w-7 h-7 text-slate-950" />}
              </button>
            </div>
          )
        ) : (
          <div className="max-w-md mx-auto space-y-3">
            {/* Speaker Volume Slider */}
            <div className="rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 px-4 py-2.5 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  const next = speakerVolume === 0 ? 100 : 0;
                  setSpeakerVolume(next);
                  agoraController.setSpeakerVolume(next);
                }}
                className="text-purple-200 hover:text-white"
              >
                {speakerVolume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={speakerVolume}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setSpeakerVolume(next);
                  agoraController.setSpeakerVolume(next);
                }}
                className="flex-1 accent-purple-500"
              />
              <span className="text-[11px] font-mono text-purple-200/80 w-9 text-right">{speakerVolume}%</span>
            </div>

            <div className="flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={async () => {
                  const next = !micMuted;
                  setMicMuted(next);
                  await agoraController.toggleMicrophone(next);
                }}
                className={`w-14 h-14 rounded-full flex items-center justify-center border ${
                  micMuted
                    ? 'bg-rose-500/25 border-rose-400/50 text-rose-200'
                    : 'bg-white/15 border-white/20 text-white'
                }`}
                aria-label="Toggle microphone"
              >
                {micMuted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
              </button>

              {isVideo && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = !cameraOff;
                      setCameraOff(next);
                      await agoraController.toggleCamera(next);
                    }}
                    className={`w-14 h-14 rounded-full flex items-center justify-center border ${
                      cameraOff
                        ? 'bg-rose-500/25 border-rose-400/50 text-rose-200'
                        : 'bg-white/15 border-white/20 text-white'
                    }`}
                    aria-label="Toggle camera"
                  >
                    {cameraOff ? <CameraOff className="w-6 h-6" /> : <Camera className="w-6 h-6" />}
                  </button>

                  {cameraCount >= 2 && (
                    <button
                      type="button"
                      onClick={() => void agoraController.switchCamera()}
                      className="w-14 h-14 rounded-full bg-white/15 border border-white/20 text-white flex items-center justify-center"
                      aria-label="Switch front/rear camera"
                    >
                      <RefreshCw className="w-5 h-5" />
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => void handleHangup()}
                className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center shadow-lg"
                aria-label="End call"
              >
                <PhoneOff className="w-6 h-6 text-white" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
