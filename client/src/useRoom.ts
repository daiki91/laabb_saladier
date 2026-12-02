import { useCallback, useEffect, useState } from 'react';
import { clearToken, emit, getToken, socket } from './socket';
import type { GameState } from './types';

export type RoomStatus = 'connecting' | 'need-join' | 'not-found' | 'kicked' | 'ok';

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
  const [state, setState] = useState<T | null>(null);
  const [status, setStatus] = useState<RoomStatus>('connecting');
  const [offset, setOffset] = useState(0);
  const [online, setOnline] = useState(socket.connected);

  const enter = useCallback(async () => {
    if (mode === 'screen') {
      const r = await emit(events.watch ?? 'room:watch', { code });
      setStatus(r.ok ? 'ok' : 'not-found');
      return;
    }
    const token = getToken(code);
    if (!token) return setStatus('need-join');
    const r = await emit(events.resume, { code, token });
    if (r.ok) setStatus('ok');
    else if (r.error === 'TOKEN_INVALID') {
      clearToken(code);
      setStatus('need-join');
    } else if (r.error === 'ROOM_NOT_FOUND') {
      clearToken(code);
      setStatus('not-found');
    }
  }, [code, mode, events.resume]);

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
    const onKicked = () => {
      clearToken(code);
      setStatus('kicked');
      setState(null);
    };
    socket.on(events.state, onState);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('kicked', onKicked);
    if (socket.connected) enter();
    return () => {
      socket.off(events.state, onState);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('kicked', onKicked);
    };
  }, [code, enter]);

  return { state, status, setStatus, offset, online };
}
