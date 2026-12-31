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
 * Négociation : un seul des deux pairs propose (le plus petit identifiant), l'autre répond. Des offres croisées
 * laissaient Chrome sans candidat réseau après l'annulation de l'une d'elles : « connexion… » sans fin, surtout quand
 * les joueurs sont reliés à deux instances du serveur. Un message perdu est rattrapé par `hello` et par la relance.
 */

interface Peer {
  id: string;
  pc: RTCPeerConnection;
  caller: boolean; // c'est nous qui proposons
  queue: Promise<void>; // messages de ce pair, traités un par un
  pending: RTCIceCandidateInit[]; // candidats arrivés avant la description
  audio: HTMLAudioElement;
  analyser: AnalyserNode | null;
  state: RTCPeerConnectionState;
  playbackBlocked: boolean;
  retryTimer?: number;
}

interface Signal {
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  hello?: boolean; // « je suis prêt, envoie-moi ton offre »
}
const RETRY = 8000;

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
    socket.on('voice:signal', (m: { from: string; data: Signal }) => {
      this.onSignal(m.from, m.data);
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
    const peer: Peer = { id: info.id, pc, caller: myId < info.id, queue: Promise.resolve(), pending: [], audio, analyser: null, state: pc.connectionState, playbackBlocked: false };
    this.peers.set(info.id, peer);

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
    pc.onconnectionstatechange = () => {
      peer.state = pc.connectionState;
      if (pc.connectionState === 'connected') window.clearTimeout(peer.retryTimer);
      else if (pc.connectionState === 'failed') this.negotiate(peer, true);
      // Coupure réseau passagère : on relance la recherche de chemin si ça ne revient pas tout seul
      else if (pc.connectionState === 'disconnected') this.retryLater(peer, 4000);
      this.emit();
    };
    this.negotiate(peer);
  }

  /** Le pair qui propose envoie son offre ; l'autre la demande. Relancé tant que la connexion n'est pas établie. */
  private negotiate(peer: Peer, restart = false) {
    this.retryLater(peer);
    if (!peer.caller) return this.send(peer.id, { hello: true });
    this.enqueue(peer, async () => {
      const { pc } = peer;
      if (!pc.getTransceivers().length) {
        const track = this.local?.getAudioTracks()[0];
        if (track && this.local) pc.addTrack(track, this.local);
        else pc.addTransceiver('audio', { direction: 'recvonly' });
      }
      await pc.setLocalDescription(await pc.createOffer({ iceRestart: restart }));
      this.sendDescription(peer);
    });
  }

  private retryLater(peer: Peer, delay = RETRY) {
    window.clearTimeout(peer.retryTimer);
    peer.retryTimer = window.setTimeout(() => {
      if (peer.pc.connectionState !== 'connected') this.negotiate(peer, true);
    }, delay);
  }

  private enqueue(peer: Peer, job: () => Promise<void>) {
    peer.queue = peer.queue.then(async () => {
      if (this.peers.get(peer.id) === peer) await job();
    }).catch((err) => console.warn('[vocal]', err));
  }

  private sendDescription(peer: Peer) {
    if (peer.pc.localDescription) this.send(peer.id, { description: peer.pc.localDescription.toJSON() });
  }

  private onSignal(from: string, data: Signal) {
    if (!this.wanted || !data) return;
    if (!this.peers.has(from)) {
      const info = this.peerInfo(from);
      if (!info) return; // pas (encore) dans notre canal selon le serveur : on demandera l'offre en l'apprenant
      this.createPeer(info);
    }
    const peer = this.peers.get(from)!;
    this.enqueue(peer, () => this.handle(peer, data));
  }

  private async handle(peer: Peer, { description, candidate, hello }: Signal) {
    const { pc } = peer;
    if (hello) {
      if (!peer.caller || pc.connectionState === 'connected') return;
      // Offre sans réponse : elle a pu se perdre, on la renvoie avec les candidats déjà trouvés
      if (pc.signalingState === 'have-local-offer') this.sendDescription(peer);
      else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') this.negotiate(peer, true);
    } else if (description) {
      // Une offre va toujours dans le même sens ; une réponse en double est ignorée
      if (peer.caller ? description.type !== 'answer' || pc.signalingState !== 'have-local-offer' : description.type !== 'offer') return;
      await pc.setRemoteDescription(description);
      if (!peer.caller) {
        const track = this.local?.getAudioTracks()[0];
        if (track && this.local && !pc.getSenders().some((s) => s.track)) pc.addTrack(track, this.local);
        await pc.setLocalDescription();
        this.sendDescription(peer);
      }
      for (const c of peer.pending.splice(0)) await this.addCandidate(pc, c);
    } else if (candidate) {
      if (pc.remoteDescription) await this.addCandidate(pc, candidate);
      else peer.pending.push(candidate);
    }
  }

  private async addCandidate(pc: RTCPeerConnection, candidate: RTCIceCandidateInit) {
    try {
      await pc.addIceCandidate(candidate);
    } catch (err) {
      console.warn('[vocal] ICE', err); // candidat d'une tentative précédente
    }
  }

  private send(to: string, data: Signal) {
    socket.emit('voice:signal', { to, data });
  }

  private closePeer(id: string) {
    const peer = this.peers.get(id);
    if (!peer) return;
    window.clearTimeout(peer.retryTimer);
    peer.pc.ontrack = peer.pc.onicecandidate = peer.pc.onconnectionstatechange = null;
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
