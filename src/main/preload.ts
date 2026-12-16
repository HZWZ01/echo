import { contextBridge, ipcRenderer } from 'electron';
import type { EchoAPI } from '../shared/types';

const api: EchoAPI = {
  openSource: (d, e) => ipcRenderer.invoke('openSource', d, e),
  listDocs: () => ipcRenderer.invoke('listDocs'),
  listGroups: () => ipcRenderer.invoke('listGroups'),
  createGroup: (name) => ipcRenderer.invoke('createGroup', name),
  renameGroup: (id, name) => ipcRenderer.invoke('renameGroup', id, name),
  deleteGroup: (id) => ipcRenderer.invoke('deleteGroup', id),
  setDocGroup: (docId, groupId) => ipcRenderer.invoke('setDocGroup', docId, groupId),
  openDoc: (id) => ipcRenderer.invoke('openDoc', id),
  newDoc: () => ipcRenderer.invoke('newDoc'),
  leaveDoc: (id) => ipcRenderer.invoke('leaveDoc', id),
  trashDoc: (id) => ipcRenderer.invoke('trashDoc', id),
  restoreDoc: (id) => ipcRenderer.invoke('restoreDoc', id),
  saveBeforeClose: (id, text) => ipcRenderer.sendSync('saveBeforeClose', id, text),
  saveDoc: (id, text) => ipcRenderer.invoke('saveDoc', id, text),
  snapshot: (s) => ipcRenderer.send('snapshot', s),
  keepEcho: (d, e, k, dismiss) => ipcRenderer.invoke('keepEcho', d, e, k, dismiss),
  systemLanguage: () => ipcRenderer.invoke('systemLanguage'),
  getSettings: () => ipcRenderer.invoke('getSettings'),
  setSettings: (p) => ipcRenderer.invoke('setSettings', p),
  providerStatus: () => ipcRenderer.invoke('providerStatus'),
  listModels: (p) => ipcRenderer.invoke('listModels', p),
  chatgptSignIn: approved => ipcRenderer.invoke('chatgptSignIn', approved),
  chatgptSignOut: () => ipcRenderer.invoke('chatgptSignOut'),
  setApiKey: (k, provider, base) => ipcRenderer.invoke('setApiKey', k, provider, base),
  diagnosticReport: () => ipcRenderer.invoke('diagnosticReport'),
  faded: rewritten => ipcRenderer.send('faded', rewritten),
  lastConsiderations: () => ipcRenderer.invoke('lastConsiderations'),
  revealDocsFolder: () => ipcRenderer.invoke('revealDocsFolder'),
  onEcho: (cb) => {
    const h = (_: unknown, e: any) => cb(e);
    ipcRenderer.on('echo', h);
    return () => ipcRenderer.removeListener('echo', h);
  },
  onState: (cb) => {
    const h = (_: unknown, s: any) => cb(s);
    ipcRenderer.on('state', h);
    return () => ipcRenderer.removeListener('state', h);
  },
};

contextBridge.exposeInMainWorld('echo', api);
