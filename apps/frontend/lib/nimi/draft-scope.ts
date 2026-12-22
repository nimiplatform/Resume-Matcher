/** Use the same PC workspace for browser edits across reconnects and restarts. */
const WORKSPACE_STORAGE_PREFIX = 'resume-workspace:';
let prefix = '';

export function selectDraftWorkspace(id: string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))
    throw new Error('Invalid resume workspace.');
  prefix = `${WORKSPACE_STORAGE_PREFIX}${id}:`;
}

export function clearDraftWorkspace(options?: { purgeStorage?: boolean }) {
  prefix = '';
  if (!options?.purgeStorage) return;
  try {
    const keysToRemove = Object.keys(localStorage).filter((key) =>
      key.startsWith(WORKSPACE_STORAGE_PREFIX)
    );
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    // Storage may be unavailable in restricted browser contexts.
  }
}

export const workspaceKey = (key: string) => prefix + key;
export const workspaceKeys = () =>
  Object.keys(localStorage)
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length));
