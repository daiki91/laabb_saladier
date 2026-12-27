import { useSyncExternalStore } from 'react';
import { SERVER_URL, socket } from './socket';
import type { VoicePeer, VoiceState } from './types';

/*
 * Chat vocal en direct, commun à tous les salons.
 *
 * WebRTC pair à pair (une connexion audio par joueur du même canal), signalisation par Socket.IO.
 * Le serveur décide du canal et du droit de parole de chacun (voir server/src/voice.js) :
 *  - on ne se connecte qu'aux pairs que le serveur nous donne ;
 *  - notre micro est coupé quand le serveur dit `canSpeak: false` ;
 *  - l'audio d'un pair que le serveur a rendu muet est coupé chez nous aussi.
 * Négociation « perfect negotiation » (W3C) : robuste aux offres croisées et aux reconnexions.
 */

interface Peer {
  id: string;
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  audio: HTMLAudioElement;
  analyser: AnalyserNode | null;
  state: RTCPeerConnectionState;
  playbackBlocked: boolean;
  failTimer?: number;
}

export interface VoiceSnapshot {
  state: VoiceState;
  roster: string[];
  wanted: boolean;
  connecting: boolean;
  withMic: boolean;
  selfMuted: boolean;
  speaking: string[]; // ids des pairs qui parlent ('me' pour soi)
  volumes: Record<string, number>; // par pseudo (clé), 0 → 1
  mutedPeers: Record<string, boolean>;
  peerStates: Record<string, RTCPeerConnectionState>;
  playbackBlocked: boolean;
  error: string | null;
}

const LS_VOL = 'comlaab:voice:volumes';
const loadVolumes = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(LS_VOL) ?? '{}');
  } catch {
    return {};
  }
};

class VoiceEngine {
  private state: VoiceState = { joined: false, peers: [] };
  private roster: string[] = [];
  private wanted = false;
  private connecting = false;
  private withMic = true;
  private selfMuted = false;
  private local: MediaStream | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private peers = new Map<string, Peer>();
  private speaking = new Set<string>();
  private volumes = loadVolumes();
  private mutedPeers: Record<string, boolean> = {};
  private error: string | null = null;
  private ice: RTCIceServer[] | null = null;
  private ctx: AudioContext | null = null;
  private loop: number | undefined;
  private box: HTMLDivElement | null = null;
  private listeners = new Set<() => void>();
  private snap: VoiceSnapshot;
  private keepUntil = 0;

  constructor() {
    this.snap = this.build();
    socket.on('voice:state', (st: VoiceState) => this.onState(st));
    socket.on('voice:roster', (r: { names: string[] }) => {
      this.roster = r.names ?? [];
      this.emit();
    });
    socket.on('voice:signal', (m: { from: string; data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit } }) => {
      this.onSignal(m.from, m.data).catch((err) => console.warn('[vocal]', err));
    });
    // Reconnexion automatique : le serveur a oublié ce socket, on rejoint à nouveau dès que le salon est retrouvé.
    socket.on('disconnect', () => {
      this.closeAllPeers();
      this.state = { joined: false, peers: [] };
      this.roster = [];
      this.emit();
    });
    socket.on('connect', () => {
      if (this.wanted) this.requestJoin();
    });
  }

  /* ---------- abonnement React ---------- */
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = () => this.snap;
  private build(): VoiceSnapshot {
    return {
      state: this.state,
      roster: this.roster,
      wanted: this.wanted,
      connecting: this.connecting,
      withMic: this.withMic && Boolean(this.local),
      selfMuted: this.selfMuted,
      speaking: [...this.speaking],
      volumes: { ...this.volumes },
      mutedPeers: { ...this.mutedPeers },
      peerStates: Object.fromEntries([...this.peers.values()].map((p) => [p.id, p.state])),
      playbackBlocked: [...this.peers.values()].some((p) => p.playbackBlocked),
      error: this.error,
    };
  }
  private emit() {
    this.snap = this.build();
    for (const fn of this.listeners) fn();
  }

  /* ---------- actions ---------- */

  async join(withMic = true) {
    if (this.wanted) return;
    this.wanted = true;
    this.connecting = true;
    this.error = null;
    this.emit();
    if (typeof RTCPeerConnection === 'undefined') {
      this.wanted = false;
      this.connecting = false;
      this.error = 'Ton navigateur ne gère pas le chat vocal.';
      return this.emit();
    }
    this.ensureAudio();
    if (!this.ice) {
      try {
        const cfg = await fetch(`${SERVER_URL}/api/config`).then((r) => r.json());
        this.ice = Array.isArray(cfg.iceServers) && cfg.iceServers.length ? cfg.iceServers : null;
      } catch {
        /* valeurs par défaut */
      }
      this.ice ??= [{ urls: 'stun:stun.l.google.com:19302' }];
    }
    this.withMic = withMic;
    if (withMic) {
      if (!navigator.mediaDevices?.getUserMedia) {
        this.error = 'Micro indisponible : le site doit être ouvert en HTTPS (ou sur localhost). Tu peux écouter sans micro.';
      } else {
        try {
          this.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
          this.localAnalyser = this.analyse(this.local);
        } catch (err) {
          const name = (err as DOMException)?.name;
          this.error =
            name === 'NotAllowedError' || name === 'SecurityError'
              ? 'Micro refusé. Autorise-le dans les réglages du navigateur (icône 🔒 à côté de l’adresse). En attendant, tu écoutes sans micro.'
              : name === 'NotFoundError'
                ? 'Aucun micro détecté. Tu écoutes sans micro.'
                : 'Impossible d’ouvrir le micro. Tu écoutes sans micro.';
        }
      }
    }
    if (!this.wanted) return this.stopLocal(); // quitté pendant la demande d'autorisation
    this.requestJoin();
    this.loop ??= window.setInterval(() => this.tick(), 140);
  }

  private requestJoin(attempt = 0) {
    if (!this.wanted || !socket.connected) return;
    socket.timeout(5000).emit('voice:join', {}, (err: Error | null, res: { ok: boolean; error?: string }) => {
      if (!this.wanted) return;
      if (err || !res?.ok) {
        // Le salon n'est peut-être pas encore retrouvé après une reconnexion : on réessaie.
        if (attempt < 10) window.setTimeout(() => this.requestJoin(attempt + 1), 600 + attempt * 300);
        else {
          this.connecting = false;
          this.error = 'Impossible de rejoindre le vocal pour l’instant.';
          this.emit();
        }
        return;
      }
      this.connecting = false;
      this.emit();
    });
  }

  /** Changement de jeu dans le même salon : le prochain changement de page ne coupe pas le vocal. */
  keep() {
    this.keepUntil = Date.now() + 3000;
  }

  leavePage() {
    if (Date.now() < this.keepUntil) this.keepUntil = 0;
    else this.leave();
  }

  leave() {
    if (!this.wanted && !this.state.joined) return;
    this.wanted = false;
    this.connecting = false;
    if (socket.connected) socket.emit('voice:leave', {});
    this.closeAllPeers();
    this.stopLocal();
    window.clearInterval(this.loop);
    this.loop = undefined;
    this.speaking.clear();
    this.state = { joined: false, peers: [] };
    this.emit();
  }

  toggleMute() {
    this.selfMuted = !this.selfMuted;
    this.applyLocal();
    this.emit();
  }

  /** Activer le micro après avoir rejoint en écoute seule. */
  async enableMic() {
    this.leave();
    await this.join(true);
  }

  async activateAudio() {
    this.ensureAudio();
    await Promise.all([...this.peers.values()].map(async (peer) => {
      try {
        await peer.audio.play();
        peer.playbackBlocked = false;
      } catch {
        peer.playbackBlocked = true;
      }
    }));
    this.emit();
  }

  setVolume(key: string, v: number) {
    this.volumes[key] = Math.max(0, Math.min(1, v));
    try {
      localStorage.setItem(LS_VOL, JSON.stringify(this.volumes));
    } catch {
      /* stockage indisponible */
    }
    this.applyRemote();
    this.emit();
  }

  togglePeer(key: string) {
    this.mutedPeers[key] = !this.mutedPeers[key];
    this.applyRemote();
    this.emit();
  }

  dismissError() {
    this.error = null;
    this.emit();
  }

  /* ---------- état envoyé par le serveur ---------- */

  private onState(st: VoiceState) {
    if (!this.wanted) {
      if (st.joined && socket.connected) socket.emit('voice:leave', {}); // quitté entre-temps
      return;
    }
    this.state = st;
    if (!st.joined) {
      this.closeAllPeers();
      // Retiré par le serveur (ex. le salon a été rechargé) : on rejoint à nouveau tant que le joueur le souhaite.
      this.connecting = true;
      window.setTimeout(() => this.requestJoin(), 500);
      return this.emit();
    }
    const wantedIds = new Set(st.peers.map((p) => p.id));
    for (const id of [...this.peers.keys()]) if (!wantedIds.has(id)) this.closePeer(id);
    for (const p of st.peers) if (!this.peers.has(p.id)) this.createPeer(p);
    this.applyLocal();
    this.applyRemote();
    this.emit();
  }

  private peerInfo(id: string): VoicePeer | undefined {
    return this.state.peers.find((p) => p.id === id);
  }

  private applyLocal() {
    const on = Boolean(this.state.canSpeak) && !this.selfMuted;
    this.local?.getAudioTracks().forEach((t) => (t.enabled = on));
  }

  private applyRemote() {
    for (const peer of this.peers.values()) {
      const info = this.peerInfo(peer.id);
      if (!info) continue;
      peer.audio.muted = !info.canSpeak || Boolean(this.mutedPeers[info.key]);
      peer.audio.volume = this.volumes[info.key] ?? 1;
    }
  }

  /* ---------- connexions WebRTC ---------- */

  private createPeer(info: VoicePeer) {
    const myId = this.state.id ?? socket.id ?? '';
    const pc = new RTCPeerConnection({ iceServers: this.ice ?? undefined });
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.setAttribute('playsinline', '');
    this.container().appendChild(audio);
    const peer: Peer = { id: info.id, pc, polite: myId > info.id, makingOffer: false, ignoreOffer: false, audio, analyser: null, state: pc.connectionState, playbackBlocked: false };
    this.peers.set(info.id, peer);

    const track = this.local?.getAudioTracks()[0];
    if (track && this.local) pc.addTrack(track, this.local);
    else pc.addTransceiver('audio', { direction: 'recvonly' });

    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      audio.srcObject = stream;
      audio.play().then(
        () => {
          peer.playbackBlocked = false;
          this.emit();
        },
        () => {
          peer.playbackBlocked = true;
          this.emit();
        },
      );
      peer.analyser = this.analyse(stream);
      this.applyRemote();
    };
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) this.send(info.id, { candidate: candidate.toJSON() });
    };
    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) this.send(info.id, { description: pc.localDescription.toJSON() });
      } catch (err) {
        console.warn('[vocal] offre', err);
      } finally {
        peer.makingOffer = false;
      }
    };
    pc.onconnectionstatechange = () => {
      peer.state = pc.connectionState;
      window.clearTimeout(peer.failTimer);
      if (pc.connectionState === 'failed') pc.restartIce();
      if (pc.connectionState === 'disconnected') {
        // Coupure réseau passagère : on relance la recherche de chemin si ça ne revient pas tout seul
        peer.failTimer = window.setTimeout(() => pc.connectionState === 'disconnected' && pc.restartIce(), 4000);
      }
      this.emit();
    };
  }

  private async onSignal(from: string, data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
    if (!this.wanted || !data) return;
    let peer = this.peers.get(from);
    if (!peer) {
      const info = this.peerInfo(from);
      if (!info) return; // pas (encore) dans notre canal selon le serveur
      this.createPeer(info);
      peer = this.peers.get(from)!;
    }
    const { pc } = peer;
    if (data.description) {
      const collision = data.description.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
      peer.ignoreOffer = !peer.polite && collision;
      if (peer.ignoreOffer) return;
      await pc.setRemoteDescription(data.description);
      if (data.description.type === 'offer') {
        await pc.setLocalDescription();
        if (pc.localDescription) this.send(from, { description: pc.localDescription.toJSON() });
      }
    } else if (data.candidate) {
      try {
        await pc.addIceCandidate(data.candidate);
      } catch (err) {
        if (!peer.ignoreOffer) console.warn('[vocal] ICE', err);
      }
    }
  }

  private send(to: string, data: unknown) {
    socket.emit('voice:signal', { to, data });
  }

  private closePeer(id: string) {
    const peer = this.peers.get(id);
    if (!peer) return;
    window.clearTimeout(peer.failTimer);
    peer.pc.ontrack = peer.pc.onicecandidate = peer.pc.onnegotiationneeded = peer.pc.onconnectionstatechange = null;
    peer.pc.close();
    peer.audio.srcObject = null;
    peer.audio.remove();
    this.peers.delete(id);
    this.speaking.delete(id);
  }

  private closeAllPeers() {
    for (const id of [...this.peers.keys()]) this.closePeer(id);
  }

  private stopLocal() {
    this.local?.getTracks().forEach((t) => t.stop());
    this.local = null;
    this.localAnalyser = null;
  }

  /* ---------- indicateur « qui parle » ---------- */

  private ensureAudio() {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) this.ctx = new Ctx();
    }
    this.ctx?.resume().catch(() => {});
  }

  private analyse(stream: MediaStream): AnalyserNode | null {
    if (!this.ctx) return null;
    try {
      const src = this.ctx.createMediaStreamSource(stream);
      const an = this.ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an); // pas relié aux haut-parleurs : la lecture passe par l'élément <audio>
      return an;
    } catch {
      return null;
    }
  }

  private level(an: AnalyserNode | null) {
    if (!an) return 0;
    const buf = new Uint8Array(an.fftSize);
    an.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += ((v - 128) / 128) ** 2;
    return Math.sqrt(sum / buf.length);
  }

  private tick() {
    const next = new Set<string>();
    const meOn = Boolean(this.local) && !this.selfMuted && Boolean(this.state.canSpeak);
    if (meOn && this.level(this.localAnalyser) > 0.04) next.add('me');
    for (const peer of this.peers.values()) {
      const info = this.peerInfo(peer.id);
      if (info?.canSpeak && this.level(peer.analyser) > 0.03) next.add(peer.id);
    }
    const changed = next.size !== this.speaking.size || [...next].some((id) => !this.speaking.has(id));
    this.speaking = next;
    if (changed) this.emit();
  }

  private container() {
    if (!this.box) {
      this.box = document.createElement('div');
      this.box.style.display = 'none';
      this.box.setAttribute('aria-hidden', 'true');
      document.body.appendChild(this.box);
    }
    return this.box;
  }
}

export const voice = new VoiceEngine();

export function useVoice() {
  return useSyncExternalStore(voice.subscribe, voice.getSnapshot);
}
