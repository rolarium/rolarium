import type { AccountBridge, AccountState, WorkflowAnswer } from "@rolarium/client/account";

import * as Channels from "./channels.ts";

interface PreloadElectron {
  readonly contextBridge: { exposeInMainWorld(key: string, api: unknown): void };
  readonly ipcRenderer: {
    invoke(channel: string, ...values: Array<unknown>): Promise<unknown>;
    on(channel: string, listener: (event: unknown, state: AccountState) => void): unknown;
    removeListener(
      channel: string,
      listener: (event: unknown, state: AccountState) => void,
    ): unknown;
  };
}

export function exposeCompanyAccount({ contextBridge, ipcRenderer }: PreloadElectron): void {
  const bridge: AccountBridge = {
    getState: () => ipcRenderer.invoke(Channels.GET_STATE) as Promise<AccountState>,
    signIn: () => ipcRenderer.invoke(Channels.SIGN_IN) as Promise<void>,
    cancelSignIn: () => ipcRenderer.invoke(Channels.CANCEL_SIGN_IN) as Promise<void>,
    signOut: () => ipcRenderer.invoke(Channels.SIGN_OUT) as Promise<void>,
    setActiveRole: (id) => ipcRenderer.invoke(Channels.SET_ACTIVE_ROLE, id) as Promise<void>,
    callWorkflows: (call) =>
      ipcRenderer.invoke(Channels.CALL_WORKFLOWS, call) as Promise<WorkflowAnswer>,
    onChange: (listener) => {
      const handle = (_event: unknown, state: AccountState) => listener(state);
      ipcRenderer.on(Channels.CHANGED, handle);
      return () => {
        ipcRenderer.removeListener(Channels.CHANGED, handle);
      };
    },
  };
  contextBridge.exposeInMainWorld("rolariumAccount", bridge);
}
