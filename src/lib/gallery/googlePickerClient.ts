'use client';

declare global {
  interface Window {
    gapi?: any;
    google?: any;
  }
}

let gapiLoadPromise: Promise<void> | null = null;

function loadGoogleApiScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Picker is only available in the browser.'));
  }

  if (window.google?.picker) {
    return Promise.resolve();
  }

  if (gapiLoadPromise) return gapiLoadPromise;

  gapiLoadPromise = new Promise<void>((resolve, reject) => {
    const initPicker = () => {
      if (!window.gapi) {
        reject(new Error('Google API script failed to load.'));
        return;
      }
      window.gapi.load('picker', {
        callback: () => resolve(),
        onerror: () => reject(new Error('Failed to load Google Picker module.')),
      });
    };

    if (window.gapi) {
      initPicker();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>('script[src="https://apis.google.com/js/api.js"]');
    if (existing) {
      existing.addEventListener('load', initPicker);
      existing.addEventListener('error', () => reject(new Error('Failed to load Google API script.')));
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.defer = true;
    script.onload = initPicker;
    script.onerror = () => reject(new Error('Failed to load Google API script.'));
    document.head.appendChild(script);
  });

  return gapiLoadPromise;
}

export interface PickedDriveFolder {
  id: string;
  name: string;
}

/**
 * Opens Google's official Picker dialog scoped to Drive Folders.
 * Selecting a folder grants StudioCore `drive.file` access to that folder
 * without ever requesting restricted `drive.readonly` scopes!
 */
export async function openGoogleDriveFolderPicker(accountId: string): Promise<PickedDriveFolder | null> {
  const cfgRes = await fetch(`/api/storage/google/picker-config?account_id=${encodeURIComponent(accountId)}`);
  const cfg = await cfgRes.json();

  if (!cfgRes.ok || !cfg.success) {
    throw new Error(cfg.error || 'Could not initialize Google Drive Picker.');
  }

  await loadGoogleApiScript();

  const google = window.google;
  if (!google?.picker) {
    throw new Error('Google Picker is unavailable. Please disable ad blockers or try again.');
  }

  return new Promise<PickedDriveFolder | null>((resolve) => {
    const view = new google.picker.DocsView(google.picker.ViewId.FOLDERS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(true)
      .setMimeTypes('application/vnd.google-apps.folder');

    const builder = new google.picker.PickerBuilder()
      .setOAuthToken(cfg.accessToken)
      .setDeveloperKey(cfg.apiKey)
      .addView(view)
      .setTitle('Select a Wedding Folder from Google Drive')
      .setCallback((data: any) => {
        if (data.action === google.picker.Action.PICKED && Array.isArray(data.docs) && data.docs[0]) {
          const doc = data.docs[0];
          resolve({
            id: doc.id,
            name: doc.name || 'Selected Folder',
          });
        } else if (data.action === google.picker.Action.CANCEL) {
          resolve(null);
        }
      });

    if (cfg.appId) {
      builder.setAppId(cfg.appId);
    }

    const picker = builder.build();
    picker.setVisible(true);
  });
}

/**
 * Multi-select variant of Google Drive Folder Picker so studio owners can
 * grant StudioCore `drive.file` access to multiple existing folders at once.
 */
export async function openGoogleDriveFolderMultiPicker(accountId: string): Promise<PickedDriveFolder[]> {
  const cfgRes = await fetch(`/api/storage/google/picker-config?account_id=${encodeURIComponent(accountId)}`);
  const cfg = await cfgRes.json();

  if (!cfgRes.ok || !cfg.success) {
    throw new Error(cfg.error || 'Could not initialize Google Drive Picker.');
  }

  await loadGoogleApiScript();

  const google = window.google;
  if (!google?.picker) {
    throw new Error('Google Picker is unavailable. Please disable ad blockers or try again.');
  }

  return new Promise<PickedDriveFolder[]>((resolve) => {
    const view = new google.picker.DocsView(google.picker.ViewId.FOLDERS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(true)
      .setMimeTypes('application/vnd.google-apps.folder');

    const builder = new google.picker.PickerBuilder()
      .setOAuthToken(cfg.accessToken)
      .setDeveloperKey(cfg.apiKey)
      .addView(view)
      .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
      .setTitle('Select Folders from Google Drive (Multi-select)')
      .setCallback((data: any) => {
        if (data.action === google.picker.Action.PICKED && Array.isArray(data.docs) && data.docs.length > 0) {
          resolve(
            data.docs.map((doc: any) => ({
              id: doc.id,
              name: doc.name || 'Selected Folder',
            }))
          );
        } else if (data.action === google.picker.Action.CANCEL) {
          resolve([]);
        }
      });

    if (cfg.appId) {
      builder.setAppId(String(cfg.appId));
    }
    if (cfg.accountEmail && typeof builder.setAuthUser === 'function') {
      builder.setAuthUser(String(cfg.accountEmail));
    }

    const picker = builder.build();
    picker.setVisible(true);
  });
}
