import AgoraRTC, {
  type IAgoraRTCClient,
  type IAgoraRTCRemoteUser,
  type ICameraVideoTrack,
  type IMicrophoneAudioTrack,
} from 'agora-rtc-sdk-ng';
import { getApiUrl, parseApiJson } from './api';
import { getAuthIdToken } from './firebase';

AgoraRTC.setLogLevel(3); // Warning & error only

export interface AgoraTokenResponse {
  token: string;
  appId: string;
  channelName: string;
  uid: string | number;
  role: 'publisher' | 'subscriber';
  expiresAt: number;
}

export interface AgoraSessionCallbacks {
  onRemoteUsersChanged?: (users: IAgoraRTCRemoteUser[]) => void;
  onConnectionStateChanged?: (state: string) => void;
  onAutoplayBlocked?: () => void;
  onError?: (message: string) => void;
}

class AgoraRoomController {
  private client: IAgoraRTCClient | null = null;
  private activeRoomId: string | null = null;
  private activeChannelName: string | null = null;
  private activeRoomType: 'live' | 'party' | 'call' | null = null;
  private activeRole: 'publisher' | 'subscriber' = 'subscriber';
  private localAudioTrack: IMicrophoneAudioTrack | null = null;
  private localVideoTrack: ICameraVideoTrack | null = null;
  private remoteUsers: Map<string | number, IAgoraRTCRemoteUser> = new Map();
  private cameras: MediaDeviceInfo[] = [];
  private activeCameraIndex = 0;
  private sessionEpoch = 0;
  private callbacks: AgoraSessionCallbacks | undefined;
  private micRoleChain: Promise<void> = Promise.resolve();
  private speakerVolume = 100;

  constructor() {
    AgoraRTC.onAutoplayFailed = () => {
      this.callbacks?.onAutoplayBlocked?.();
    };
  }

  public getActiveRoomId(): string | null {
    return this.activeRoomId;
  }

  public getSpeakerVolume(): number {
    return this.speakerVolume;
  }

  public setSpeakerVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    this.speakerVolume = clamped;
    this.remoteUsers.forEach((user) => {
      if (user.audioTrack) {
        try {
          user.audioTrack.setVolume(clamped);
        } catch {
          // Ignore volume errors on disposing track
        }
      }
    });
  }

  public async fetchServerToken(params: {
    channelName: string;
    roomType: 'live' | 'party' | 'call';
    role: 'publisher' | 'subscriber';
  }): Promise<AgoraTokenResponse> {
    const idToken = await getAuthIdToken();
    const res = await fetch(getApiUrl('/api/agora/token'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(params),
    });

    const data = await parseApiJson<AgoraTokenResponse>(res, 'Agora token endpoint');
    if (!data.token || !data.appId) {
      throw new Error('Agora token endpoint returned an incomplete token payload.');
    }
    return data;
  }

  public resumeAudio(): void {
    try {
      AgoraRTC.resumeAudioContext();
    } catch {
      // Ignore if AudioContext already running
    }
    this.remoteUsers.forEach((user) => {
      if (user.hasAudio && user.audioTrack) {
        try {
          user.audioTrack.setVolume(this.speakerVolume);
          user.audioTrack.play();
        } catch {
          // Ignore playback error until user gesture
        }
      }
    });
  }

  private playRemoteAudioSafely(user: IAgoraRTCRemoteUser) {
    if (!user.audioTrack) return;
    try {
      user.audioTrack.setVolume(this.speakerVolume);
      user.audioTrack.play();
    } catch {
      this.callbacks?.onAutoplayBlocked?.();
    }
  }

  private attachCommonClientListeners(
    client: IAgoraRTCClient,
    roomId: string,
    channelName: string,
    roomType: 'live' | 'party' | 'call',
    callbacks?: AgoraSessionCallbacks
  ) {
    client.on('connection-state-change', (curState, _revState, reason) => {
      if (this.activeRoomId !== roomId) return;
      callbacks?.onConnectionStateChanged?.(curState);
      if (curState === 'DISCONNECTED' && reason === 'UID_BANNED') {
        callbacks?.onError?.('Disconnected from live channel.');
      }
    });

    client.on('user-published', async (user, mediaType) => {
      if (this.activeRoomId !== roomId) return;
      try {
        await client.subscribe(user, mediaType);
        if (this.activeRoomId !== roomId) return;
        this.remoteUsers.set(user.uid, user);
        if (mediaType === 'audio') {
          this.playRemoteAudioSafely(user);
        }
        callbacks?.onRemoteUsersChanged?.(Array.from(this.remoteUsers.values()));
      } catch (err) {
        callbacks?.onError?.(err instanceof Error ? err.message : 'Failed to subscribe to remote media.');
      }
    });

    client.on('user-unpublished', (user, mediaType) => {
      if (this.activeRoomId !== roomId) return;
      if (mediaType === 'audio') {
        user.audioTrack?.stop();
      }
      if (mediaType === 'video') {
        user.videoTrack?.stop();
      }
      this.remoteUsers.set(user.uid, user);
      callbacks?.onRemoteUsersChanged?.(Array.from(this.remoteUsers.values()));
    });

    client.on('user-left', (user) => {
      if (this.activeRoomId !== roomId) return;
      user.audioTrack?.stop();
      user.videoTrack?.stop();
      this.remoteUsers.delete(user.uid);
      callbacks?.onRemoteUsersChanged?.(Array.from(this.remoteUsers.values()));
    });

    const renewHandler = async (didExpire: boolean) => {
      if (this.activeRoomId !== roomId) return;
      try {
        const refreshed = await this.fetchServerToken({
          channelName,
          roomType,
          role: this.activeRole,
        });
        if (this.activeRoomId !== roomId || this.client !== client) return;
        if (didExpire && client.connectionState === 'DISCONNECTED') {
          if (roomType !== 'call') {
            await client.setClientRole(this.activeRole === 'publisher' ? 'host' : 'audience');
          }
          await client.join(refreshed.appId, refreshed.channelName, refreshed.token, refreshed.uid);
          if (this.activeRole === 'publisher') {
            const tracksToPublish = [this.localAudioTrack, this.localVideoTrack].filter(
              (t): t is IMicrophoneAudioTrack | ICameraVideoTrack => Boolean(t)
            );
            if (tracksToPublish.length > 0) {
              await client.publish(tracksToPublish);
            }
          }
        } else {
          await client.renewToken(refreshed.token);
        }
      } catch (err) {
        callbacks?.onError?.(err instanceof Error ? err.message : 'Failed to renew Agora session token.');
      }
    };

    client.on('token-privilege-will-expire', () => {
      void renewHandler(false);
    });
    client.on('token-privilege-did-expire', () => {
      void renewHandler(true);
    });
  }

  private async subscribeExistingRemoteUsers(
    client: IAgoraRTCClient,
    roomId: string,
    callbacks?: AgoraSessionCallbacks
  ) {
    for (const user of client.remoteUsers) {
      if (this.activeRoomId !== roomId) return;
      try {
        if (user.hasAudio) {
          await client.subscribe(user, 'audio');
          this.playRemoteAudioSafely(user);
        }
        if (user.hasVideo) {
          await client.subscribe(user, 'video');
        }
        this.remoteUsers.set(user.uid, user);
      } catch {
        // Ignore transient subscribe error for leaving user
      }
    }
    if (this.remoteUsers.size > 0) {
      callbacks?.onRemoteUsersChanged?.(Array.from(this.remoteUsers.values()));
    }
  }

  /**
   * Strict Room Isolation: Always tears down any active channel and stops
   * all remote/local audio tracks before joining a new room so audio never leaks.
   */
  public async leaveActiveChannel(): Promise<void> {
    this.sessionEpoch += 1;
    this.callbacks = undefined;

    if (this.localAudioTrack) {
      try {
        this.localAudioTrack.stop();
        this.localAudioTrack.close();
      } catch {
        // Ignore cleanup errors
      }
      this.localAudioTrack = null;
    }
    if (this.localVideoTrack) {
      try {
        this.localVideoTrack.stop();
        this.localVideoTrack.close();
      } catch {
        // Ignore cleanup errors
      }
      this.localVideoTrack = null;
    }
    this.remoteUsers.forEach((u) => {
      u.audioTrack?.stop();
      u.videoTrack?.stop();
    });
    this.remoteUsers.clear();

    if (this.client) {
      const prevClient = this.client;
      this.client = null;
      try {
        prevClient.removeAllListeners();
        await prevClient.leave();
      } catch {
        // Ignore teardown errors when already disconnected
      }
    }

    this.activeRoomId = null;
    this.activeChannelName = null;
    this.activeRoomType = null;
    this.activeRole = 'subscriber';
  }

  public async joinLiveChannel(params: {
    roomId: string;
    channelName: string;
    role: 'publisher' | 'subscriber';
    localVideoContainer?: HTMLElement | null;
    callbacks?: AgoraSessionCallbacks;
  }): Promise<{ connected: boolean; audioOnly?: boolean; micUnavailableReason?: string; reason?: string }> {
    await this.leaveActiveChannel();
    const epoch = this.sessionEpoch;
    this.callbacks = params.callbacks;

    const tokenData = await this.fetchServerToken({
      channelName: params.channelName,
      roomType: 'live',
      role: params.role,
    });
    if (epoch !== this.sessionEpoch) {
      return { connected: false, reason: 'Superseded by newer room switch' };
    }

    const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
    this.client = client;
    this.activeRoomId = params.roomId;
    this.activeChannelName = params.channelName;
    this.activeRoomType = 'live';
    this.activeRole = params.role;

    await client.setClientRole(params.role === 'publisher' ? 'host' : 'audience');
    this.attachCommonClientListeners(client, params.roomId, params.channelName, 'live', params.callbacks);

    await client.join(tokenData.appId, tokenData.channelName, tokenData.token, tokenData.uid);
    if (epoch !== this.sessionEpoch) {
      await this.leaveActiveChannel();
      return { connected: false, reason: 'Superseded during channel join' };
    }

    await this.subscribeExistingRemoteUsers(client, params.roomId, params.callbacks);

    let audioOnly = false;
    let micUnavailableReason: string | undefined;
    if (params.role === 'publisher') {
      try {
        const [micTrack, camTrack] = await AgoraRTC.createMicrophoneAndCameraTracks();
        if (epoch !== this.sessionEpoch) {
          micTrack.stop();
          micTrack.close();
          camTrack.stop();
          camTrack.close();
          return { connected: false };
        }
        this.localAudioTrack = micTrack;
        this.localVideoTrack = camTrack;
        this.cameras = await AgoraRTC.getCameras();
        if (params.localVideoContainer) {
          camTrack.play(params.localVideoContainer);
        }
        await client.publish([micTrack, camTrack]);
      } catch {
        // Fallback to audio-only broadcast if camera device is missing/denied
        try {
          const micTrack = await AgoraRTC.createMicrophoneAudioTrack();
          if (epoch !== this.sessionEpoch) {
            micTrack.stop();
            micTrack.close();
            return { connected: false };
          }
          this.localAudioTrack = micTrack;
          await client.publish([micTrack]);
          audioOnly = true;
        } catch (micErr) {
          // Keep connected as subscriber so host session stays alive and can retry mic on unmute
          audioOnly = true;
          this.activeRole = 'subscriber';
          try {
            await client.setClientRole('audience');
          } catch {
            // Ignore fallback role error
          }
          micUnavailableReason =
            micErr instanceof Error
              ? `Microphone permission required to broadcast audio (${micErr.message}).`
              : 'Microphone permission denied or unavailable.';
        }
      }
    }

    return { connected: true, audioOnly, micUnavailableReason };
  }

  public async joinPartyChannel(params: {
    roomId: string;
    channelName: string;
    canPublish: boolean;
    callbacks?: AgoraSessionCallbacks;
  }): Promise<{ connected: boolean; micUnavailableReason?: string }> {
    await this.leaveActiveChannel();
    const epoch = this.sessionEpoch;
    this.callbacks = params.callbacks;

    const role = params.canPublish ? 'publisher' : 'subscriber';
    const tokenData = await this.fetchServerToken({
      channelName: params.channelName,
      roomType: 'party',
      role,
    });
    if (epoch !== this.sessionEpoch) {
      return { connected: false };
    }

    const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
    this.client = client;
    this.activeRoomId = params.roomId;
    this.activeChannelName = params.channelName;
    this.activeRoomType = 'party';
    this.activeRole = role;

    await client.setClientRole(params.canPublish ? 'host' : 'audience');
    this.attachCommonClientListeners(client, params.roomId, params.channelName, 'party', params.callbacks);

    await client.join(tokenData.appId, tokenData.channelName, tokenData.token, tokenData.uid);
    if (epoch !== this.sessionEpoch) {
      await this.leaveActiveChannel();
      return { connected: false };
    }

    await this.subscribeExistingRemoteUsers(client, params.roomId, params.callbacks);

    let micUnavailableReason: string | undefined;
    if (params.canPublish) {
      try {
        const micTrack = await AgoraRTC.createMicrophoneAudioTrack();
        if (epoch !== this.sessionEpoch) {
          micTrack.stop();
          micTrack.close();
          return { connected: false };
        }
        this.localAudioTrack = micTrack;
        await client.publish([micTrack]);
      } catch (micErr) {
        // Stay connected as listener so room audio still plays cleanly even without mic permission
        this.activeRole = 'subscriber';
        try {
          await client.setClientRole('audience');
        } catch {
          // Ignore fallback role error
        }
        micUnavailableReason =
          micErr instanceof Error
            ? `Microphone access needed to speak (${micErr.message}).`
            : 'Microphone permission denied or unavailable.';
      }
    }

    return { connected: true, micUnavailableReason };
  }

  public async joinCallChannel(params: {
    callId: string;
    channelName: string;
    callType: 'audio' | 'video';
    localVideoContainer?: HTMLElement | null;
    callbacks?: AgoraSessionCallbacks;
  }): Promise<{ connected: boolean; cameraCount: number; micUnavailableReason?: string }> {
    await this.leaveActiveChannel();
    const epoch = this.sessionEpoch;
    this.callbacks = params.callbacks;

    const tokenData = await this.fetchServerToken({
      channelName: params.channelName,
      roomType: 'call',
      role: 'publisher',
    });
    if (epoch !== this.sessionEpoch) {
      return { connected: false, cameraCount: 0 };
    }

    const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    this.client = client;
    this.activeRoomId = params.callId;
    this.activeChannelName = params.channelName;
    this.activeRoomType = 'call';
    this.activeRole = 'publisher';

    this.attachCommonClientListeners(client, params.callId, params.channelName, 'call', params.callbacks);
    await client.join(tokenData.appId, tokenData.channelName, tokenData.token, tokenData.uid);
    if (epoch !== this.sessionEpoch) {
      await this.leaveActiveChannel();
      return { connected: false, cameraCount: 0 };
    }

    await this.subscribeExistingRemoteUsers(client, params.callId, params.callbacks);

    let cameraCount = 0;
    let micUnavailableReason: string | undefined;

    if (params.callType === 'video') {
      try {
        const [micTrack, camTrack] = await AgoraRTC.createMicrophoneAndCameraTracks();
        if (epoch !== this.sessionEpoch) {
          micTrack.stop();
          micTrack.close();
          camTrack.stop();
          camTrack.close();
          return { connected: false, cameraCount: 0 };
        }
        this.localAudioTrack = micTrack;
        this.localVideoTrack = camTrack;
        this.cameras = await AgoraRTC.getCameras();
        cameraCount = this.cameras.length;
        if (params.localVideoContainer) {
          camTrack.play(params.localVideoContainer);
        }
        await client.publish([micTrack, camTrack]);
        return { connected: true, cameraCount };
      } catch {
        // Fallback to audio-only if camera device is missing/denied
      }
    }

    try {
      const micTrack = await AgoraRTC.createMicrophoneAudioTrack();
      if (epoch !== this.sessionEpoch) {
        micTrack.stop();
        micTrack.close();
        return { connected: false, cameraCount: 0 };
      }
      this.localAudioTrack = micTrack;
      await client.publish([micTrack]);
    } catch (micErr) {
      this.activeRole = 'subscriber';
      micUnavailableReason =
        micErr instanceof Error
          ? `Microphone permission required (${micErr.message}).`
          : 'Microphone permission denied or unavailable.';
    }

    return { connected: true, cameraCount, micUnavailableReason };
  }

  public setPartyMicRole(canPublish: boolean): Promise<void> {
    const run = async () => {
      if (!this.client || !this.activeRoomId || !this.activeChannelName) return;
      const targetRoomId = this.activeRoomId;
      const targetChannel = this.activeChannelName;
      const client = this.client;

      if (canPublish) {
        const alreadyPublished =
          this.activeRole === 'publisher' &&
          this.localAudioTrack !== null &&
          client.localTracks.includes(this.localAudioTrack);

        if (alreadyPublished && this.localAudioTrack) {
          await this.localAudioTrack.setEnabled(true);
          return;
        }

        const tokenData = await this.fetchServerToken({
          channelName: targetChannel,
          roomType: this.activeRoomType || 'party',
          role: 'publisher',
        });
        if (this.activeRoomId !== targetRoomId || this.client !== client) return;

        try {
          await client.renewToken(tokenData.token);
          await client.setClientRole('host');
          if (!this.localAudioTrack) {
            this.localAudioTrack = await AgoraRTC.createMicrophoneAudioTrack();
          }
          await this.localAudioTrack.setEnabled(true);
          if (!client.localTracks.includes(this.localAudioTrack)) {
            await client.publish([this.localAudioTrack]);
          }
          this.activeRole = 'publisher';
        } catch (err) {
          this.activeRole = 'subscriber';
          if (this.localAudioTrack && !client.localTracks.includes(this.localAudioTrack)) {
            try {
              this.localAudioTrack.stop();
              this.localAudioTrack.close();
            } catch {
              // Ignore track cleanup error
            }
            this.localAudioTrack = null;
          }
          try {
            await client.setClientRole('audience');
          } catch {
            // Ignore rollback error
          }
          throw err;
        }
      } else {
        this.activeRole = 'subscriber';
        if (this.localAudioTrack) {
          try {
            await client.unpublish([this.localAudioTrack]);
          } catch {
            // Ignore if already unpublished
          }
          this.localAudioTrack.stop();
          this.localAudioTrack.close();
          this.localAudioTrack = null;
        }
        await client.setClientRole('audience');
      }
    };

    const next = this.micRoleChain.then(run, run);
    this.micRoleChain = next.catch(() => undefined);
    return next;
  }

  public async toggleMicrophone(muted: boolean): Promise<void> {
    if (this.localAudioTrack) {
      await this.localAudioTrack.setEnabled(!muted);
      return;
    }
    if (!muted && this.client && this.activeRoomId && this.activeChannelName) {
      await this.setPartyMicRole(true);
    }
  }

  public async toggleCamera(off: boolean): Promise<void> {
    if (this.localVideoTrack) {
      await this.localVideoTrack.setEnabled(!off);
    }
  }

  public async switchCamera(): Promise<boolean> {
    if (!this.localVideoTrack) return false;
    if (this.cameras.length === 0) {
      this.cameras = await AgoraRTC.getCameras();
    }
    if (this.cameras.length < 2) return false;
    this.activeCameraIndex = (this.activeCameraIndex + 1) % this.cameras.length;
    await this.localVideoTrack.setDevice(this.cameras[this.activeCameraIndex].deviceId);
    return true;
  }

  public playLocalVideo(container: HTMLElement | null) {
    if (this.localVideoTrack && container) {
      this.localVideoTrack.play(container);
    }
  }

  public getRemoteUsers(): IAgoraRTCRemoteUser[] {
    return Array.from(this.remoteUsers.values());
  }
}

export const agoraController = new AgoraRoomController();
