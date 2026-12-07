import AgoraRTC, {
  type IAgoraRTCClient,
  type IAgoraRTCRemoteUser,
  type ICameraVideoTrack,
  type IMicrophoneAudioTrack,
} from 'agora-rtc-sdk-ng';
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
  onError?: (message: string) => void;
}

class AgoraRoomController {
  private client: IAgoraRTCClient | null = null;
  private activeRoomId: string | null = null;
  private activeChannelName: string | null = null;
  private localAudioTrack: IMicrophoneAudioTrack | null = null;
  private localVideoTrack: ICameraVideoTrack | null = null;
  private remoteUsers: Map<string | number, IAgoraRTCRemoteUser> = new Map();
  private cameras: MediaDeviceInfo[] = [];
  private activeCameraIndex = 0;

  public getActiveRoomId(): string | null {
    return this.activeRoomId;
  }

  public async fetchServerToken(params: {
    channelName: string;
    roomType: 'live' | 'party';
    role: 'publisher' | 'subscriber';
  }): Promise<AgoraTokenResponse> {
    const idToken = await getAuthIdToken();
    const res = await fetch('/api/agora/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(params),
    });

    const rawText = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      throw new Error(`Agora token endpoint returned non-JSON response (HTTP ${res.status}).`);
    }
    if (!res.ok) {
      throw new Error(String(data.message || data.error || `Failed to obtain Agora channel token (HTTP ${res.status}).`));
    }
    return data as unknown as AgoraTokenResponse;
  }

  /**
   * Strict Room Isolation: Always tears down any active channel and stops
   * all remote/local audio tracks before joining a new room so audio never leaks.
   */
  public async leaveActiveChannel(): Promise<void> {
    if (this.localAudioTrack) {
      this.localAudioTrack.stop();
      this.localAudioTrack.close();
      this.localAudioTrack = null;
    }
    if (this.localVideoTrack) {
      this.localVideoTrack.stop();
      this.localVideoTrack.close();
      this.localVideoTrack = null;
    }
    this.remoteUsers.forEach((u) => {
      u.audioTrack?.stop();
      u.videoTrack?.stop();
    });
    this.remoteUsers.clear();

    if (this.client) {
      try {
        this.client.removeAllListeners();
        await this.client.leave();
      } catch {
        // Ignore teardown errors when already disconnected
      }
      this.client = null;
    }

    this.activeRoomId = null;
    this.activeChannelName = null;
  }

  public async joinLiveChannel(params: {
    roomId: string;
    channelName: string;
    role: 'publisher' | 'subscriber';
    localVideoContainer?: HTMLElement | null;
    callbacks?: AgoraSessionCallbacks;
  }): Promise<{ connected: boolean; reason?: string }> {
    await this.leaveActiveChannel();

    const tokenData = await this.fetchServerToken({
      channelName: params.channelName,
      roomType: 'live',
      role: params.role,
    });

    const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
    this.client = client;
    this.activeRoomId = params.roomId;
    this.activeChannelName = params.channelName;

    await client.setClientRole(params.role === 'publisher' ? 'host' : 'audience');

    client.on('connection-state-change', (curState) => {
      params.callbacks?.onConnectionStateChanged?.(curState);
    });

    client.on('user-published', async (user, mediaType) => {
      if (this.activeRoomId !== params.roomId) return;
      await client.subscribe(user, mediaType);
      this.remoteUsers.set(user.uid, user);
      if (mediaType === 'audio') {
        user.audioTrack?.play();
      }
      params.callbacks?.onRemoteUsersChanged?.(Array.from(this.remoteUsers.values()));
    });

    client.on('user-unpublished', (user, mediaType) => {
      if (mediaType === 'audio') {
        user.audioTrack?.stop();
      }
      if (mediaType === 'video') {
        user.videoTrack?.stop();
      }
      this.remoteUsers.set(user.uid, user);
      params.callbacks?.onRemoteUsersChanged?.(Array.from(this.remoteUsers.values()));
    });

    client.on('user-left', (user) => {
      user.audioTrack?.stop();
      user.videoTrack?.stop();
      this.remoteUsers.delete(user.uid);
      params.callbacks?.onRemoteUsersChanged?.(Array.from(this.remoteUsers.values()));
    });

    await client.join(tokenData.appId, tokenData.channelName, tokenData.token, tokenData.uid);

    if (params.role === 'publisher') {
      const [micTrack, camTrack] = await AgoraRTC.createMicrophoneAndCameraTracks();
      this.localAudioTrack = micTrack;
      this.localVideoTrack = camTrack;
      this.cameras = await AgoraRTC.getCameras();
      if (params.localVideoContainer) {
        camTrack.play(params.localVideoContainer);
      }
      await client.publish([micTrack, camTrack]);
    }

    return { connected: true };
  }

  public async joinPartyChannel(params: {
    roomId: string;
    channelName: string;
    canPublish: boolean;
    callbacks?: AgoraSessionCallbacks;
  }): Promise<{ connected: boolean }> {
    await this.leaveActiveChannel();

    const role = params.canPublish ? 'publisher' : 'subscriber';
    const tokenData = await this.fetchServerToken({
      channelName: params.channelName,
      roomType: 'party',
      role,
    });

    const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
    this.client = client;
    this.activeRoomId = params.roomId;
    this.activeChannelName = params.channelName;

    await client.setClientRole(params.canPublish ? 'host' : 'audience');

    client.on('connection-state-change', (curState) => {
      params.callbacks?.onConnectionStateChanged?.(curState);
    });

    client.on('user-published', async (user, mediaType) => {
      // Strictly ensure audio only plays if this is still the currently joined room
      if (this.activeRoomId !== params.roomId) return;
      await client.subscribe(user, mediaType);
      this.remoteUsers.set(user.uid, user);
      if (mediaType === 'audio') {
        user.audioTrack?.play();
      }
      params.callbacks?.onRemoteUsersChanged?.(Array.from(this.remoteUsers.values()));
    });

    client.on('user-unpublished', (user, mediaType) => {
      if (mediaType === 'audio') user.audioTrack?.stop();
      this.remoteUsers.set(user.uid, user);
      params.callbacks?.onRemoteUsersChanged?.(Array.from(this.remoteUsers.values()));
    });

    client.on('user-left', (user) => {
      user.audioTrack?.stop();
      this.remoteUsers.delete(user.uid);
      params.callbacks?.onRemoteUsersChanged?.(Array.from(this.remoteUsers.values()));
    });

    await client.join(tokenData.appId, tokenData.channelName, tokenData.token, tokenData.uid);

    if (params.canPublish) {
      const micTrack = await AgoraRTC.createMicrophoneAudioTrack();
      this.localAudioTrack = micTrack;
      await client.publish([micTrack]);
    }

    return { connected: true };
  }

  public async setPartyMicRole(canPublish: boolean): Promise<void> {
    if (!this.client || !this.activeRoomId || !this.activeChannelName) return;
    if (canPublish) {
      const tokenData = await this.fetchServerToken({
        channelName: this.activeChannelName,
        roomType: 'party',
        role: 'publisher',
      });
      await this.client.renewToken(tokenData.token);
      await this.client.setClientRole('host');
      if (!this.localAudioTrack) {
        this.localAudioTrack = await AgoraRTC.createMicrophoneAudioTrack();
      }
      await this.client.publish([this.localAudioTrack]);
    } else {
      if (this.localAudioTrack) {
        await this.client.unpublish([this.localAudioTrack]);
        this.localAudioTrack.stop();
        this.localAudioTrack.close();
        this.localAudioTrack = null;
      }
      await this.client.setClientRole('audience');
    }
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
