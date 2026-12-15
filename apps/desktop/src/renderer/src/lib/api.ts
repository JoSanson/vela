import type { CoreAction } from '@velair/core';
import type { IpcInvokeChannel, IpcInvokeMap, VelairBridge } from '@velair/shared';

const noopBridge: VelairBridge = {
  platform: 'darwin',
  invoke: () => Promise.reject(new Error('velair bridge unavailable')),
  send: () => undefined,
  on: () => () => undefined,
};

export const velair: VelairBridge =
  typeof window !== 'undefined' && window.velair ? window.velair : noopBridge;

export function dispatch(action: CoreAction): void {
  void velair.invoke('state/dispatch', action);
}

export function invoke<K extends IpcInvokeChannel>(
  ch: K,
  req: IpcInvokeMap[K]['req'],
): Promise<IpcInvokeMap[K]['res']> {
  return velair.invoke(ch, req);
}

export const isMac = velair.platform === 'darwin';
export const modKey = isMac ? '⌘' : 'Ctrl';
