import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ROOM_PATH } from './pages/shared';
import { voice } from './voice';
import { clearToken, emit, getToken, saveToken, socket } from './socket';
import type { GameState } from './types';

export type RoomStatus = 'connecting' | 'need-join' | 'not-found' | 'kicked' | 'closed' | 'ok';

export interface RoomEvents {
  resume: string;
  state: string;
  watch?: string;
}
const SALADIER: RoomEvents = { resume: 'room:resume', state: 'state', watch: 'room:watch' };

/** Connexion au salon + reconnexion automatique (le jeton est gardé dans le navigateur). */
export function useRoom(code: string, mode: 'member' | 'screen' = 'member') {
  return useGameRoom<GameState>(code, SALADIER, mode);
}

export function useGameRoom<T extends { serverNow: number }>(code: string, events: RoomEvents, mode: 'member' | 'screen' = 'member') {
  const nav = useNavigate();
  const [state, setState] = useState<T | null>(null);
  const [status, setStatus] = useState<RoomStatus>('connecting');
  const [offset, setOffset] = useState(0);
  const [online, setOnline] = useState(socket.connected);
  const tries = useRef(0);
  const retry = useRef<number>(undefined);

  const enter = useCallback(async () => {
    if (mode === 'screen') {
      const r = await emit(events.watch ?? 'room:watch', { code });
      setStatus(r.ok ? 'ok' : 'not-found');
      return;
    }
    // Sans jeton local, la session peut suffire : autre appareil, navigateur vidé…
    const token = getToken(code);
    const r = await emit(events.resume, { code, token });
    if (r.ok) {
      if (r.token) saveToken(code, r.token);
      tries.current = 0;
      setStatus('ok');
    } else if (r.error === 'TOKEN_INVALID') {
      clearToken(code);
      setStatus('need-join');
    } else if (r.error === 'ROOM_NOT_FOUND') {
      // Le salon a peut-être changé de jeu pendant l'absence : même code, autre page
      const found = (await emit('room:lookup', { code })) as { ok: boolean; game?: string };
      const path = found.ok && found.game ? ROOM_PATH[found.game as keyof typeof ROOM_PATH] : null;
      if (path && !location.pathname.startsWith(path)) return nav(`${path}${code}`, { replace: true });
      // Après une coupure, on peut tomber sur un serveur qui vient de démarrer : quelques essais avant de conclure.
      // Le jeton est gardé : la place reste valable si le salon réapparaît.
      if (token && tries.current++ < 4) retry.current = window.setTimeout(() => socket.disconnect().connect(), 700 * tries.current);
      else setStatus(token ? 'not-found' : 'need-join');
    }
  }, [code, mode, events.resume, nav]);

  useEffect(() => {
    const onState = (s: T) => {
      setOffset(s.serverNow - Date.now());
      setState(s);
    };
    const onConnect = () => {
      setOnline(true);
      enter();
    };
    const onDisconnect = () => setOnline(false);
    const onKicked = (why?: { reason?: string }) => {
      clearToken(code);
      setStatus(why?.reason === 'closed' ? 'closed' : 'kicked');
      setState(null);
    };
    // L'hôte a choisi un autre jeu : tout le monde suit, sans quitter le vocal
    const onMoved = (m: { code: string; kind: string }) => {
      const path = ROOM_PATH[m.kind as keyof typeof ROOM_PATH];
      if (m.code !== code || !path) return;
      if (mode === 'screen') return setStatus('not-found');
      if (location.pathname.startsWith(path)) return void enter();
      voice.keep();
      nav(`${path}${code}`, { replace: true });
    };
    socket.on('room:moved', onMoved);
    socket.on(events.state, onState);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('kicked', onKicked);
    // La connexion a pu s'ouvrir entre l'affichage et cet effet
    setOnline(socket.connected);
    if (socket.connected) enter();
    return () => {
      clearTimeout(retry.current);
      socket.off('room:moved', onMoved);
      socket.off(events.state, onState);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('kicked', onKicked);
    };
  }, [code, enter, mode, nav, events.state]);

  return { state, status, setStatus, offset, online };
}
