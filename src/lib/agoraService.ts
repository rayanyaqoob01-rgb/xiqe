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
  private activeRoomType: 'live' | 'party' | null = null;
  private activeRole: 'publisher' | 'subscriber' = 'subscriber';
  private localAudioTrack: IMicrophoneAudioTrack | null = null;
  private localVideoTrack: ICameraVideoTrack | null = null;
  private remoteUsers: Map<string | number, IAgoraRTCRemoteUser> = new Map();
  private cameras: MediaDeviceInfo[] = [];
  private activeCameraIndex = 0;
  private sessionEpoch = 0;
  private callbacks: AgoraSessionCallbacks | undefined;
  private micRoleChain: Promise<void> = Promise.resolve();

  constructor() {
    AgoraRTC.onAutoplayFailed = () => {
      this.callbacks?.onAutoplayBlocked?.();
    };
  }

  public getActiveRoomId(): string | null {
    return this.activeRoomId;
  }

  public async fetchServerToken(params: {
    channelName: string;
    roomType: 'live' | 'party';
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
      user.audioTrack.play();
    } catch {
      this.callbacks?.onAutoplayBlocked?.();
    }
  }

  private attachCommonClientListeners(
    client: IAgoraRTCClient,
    roomId: string,
    channelName: string,
    roomType: 'live' | 'party',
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

    const renewHandler = async () => {
      if (this.activeRoomId !== roomId) return;
      try {
        const refreshed = await this.fetchServerToken({
          channelName,
          roomType,
          role: this.activeRole,
        });
        if (this.activeRoomId === roomId && this.client === client) {
          await client.renewToken(refreshed.token);
        }
      } catch (err) {
        callbacks?.onError?.(err instanceof Error ? err.message : 'Failed to renew Agora session token.');
      }
    };

    client.on('token-privilege-will-expire', () => {
      void renewHandler();
    });
    client.on('token-privilege-did-expire', () => {
      void renewHandler();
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
  }): Promise<{ connected: boolean; audioOnly?: boolean; reason?: string }> {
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
          throw new Error(
            micErr instanceof Error
              ? `Microphone access failed: ${micErr.message}`
              : 'Microphone permission denied or unavailable.'
          );
        }
      }
    }

    return { connected: true, audioOnly };
  }

  public async joinPartyChannel(params: {
    roomId: string;
    channelName: string;
    canPublish: boolean;
    callbacks?: AgoraSessionCallbacks;
  }): Promise<{ connected: boolean }> {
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
        throw new Error(
          micErr instanceof Error
            ? `Microphone access failed: ${micErr.message}`
            : 'Microphone permission denied or unavailable.'
        );
      }
    }

    return { connected: true };
  }

  public setPartyMicRole(canPublish: boolean): Promise<void> {
    const run = async () => {
      if (!this.client || !this.activeRoomId || !this.activeChannelName) return;
      const targetRoomId = this.activeRoomId;
      const targetChannel = this.activeChannelName;
      const client = this.client;

      if (canPublish) {
        this.activeRole = 'publisher';
        const tokenData = await this.fetchServerToken({
          channelName: targetChannel,
          roomType: this.activeRoomType || 'party',
          role: 'publisher',
        });
        if (this.activeRoomId !== targetRoomId || this.client !== client) return;
        await client.renewToken(tokenData.token);
        await client.setClientRole('host');
        if (!this.localAudioTrack) {
          this.localAudioTrack = await AgoraRTC.createMicrophoneAudioTrack();
        }
        await this.localAudioTrack.setEnabled(true);
        await client.publish([this.localAudioTrack]);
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
