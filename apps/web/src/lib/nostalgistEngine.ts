import { Nostalgist } from 'nostalgist';
import { fetchWithBlobCache } from './blobCache';
import { api, fetchAuthorizedBlob } from './api';

export interface LaunchEmulatorParams {
  core: string;
  romFileName: string;
  romBlob: Blob;
  element?: HTMLCanvasElement;
  rewind?: boolean;
  shader?: string;
}

const BASE_RETROARCH_CONFIG = {
  fastforward_ratio: 6,
  input_player1_analog_dpad_mode: 1,
  input_player2_analog_dpad_mode: 1,
  input_player3_analog_dpad_mode: 1,
  input_player4_analog_dpad_mode: 1,
  rewind_enable: true,
  rewind_granularity: 4,
  run_ahead_enabled: true,
  run_ahead_frames: 1,
  audio_sync: true,
};

export async function launchNostalgist(params: LaunchEmulatorParams): Promise<Nostalgist> {
  const biosList: Array<{ fileName: string; fileContent: Blob }> = [];
  if (params.core === 'fbneo' || params.core === 'mame2003_plus' || params.core === 'pcsx_rearmed') {
    try {
      const { files } = await api.listBios();
      for (const f of files.slice(0, 8)) {
        const blob = await fetchWithBlobCache(
          `bios:${f.name}`,
          `/api/bios/${encodeURIComponent(f.name)}`,
          'core',
          `BIOS · ${f.name}`
        );
        biosList.push({ fileName: f.name, fileContent: blob });
      }
    } catch {
      // BIOS optional
    }
  }

  const coreJsBlob = await fetchWithBlobCache(
    `core:${params.core}.js`,
    `/api/cores/${params.core}.js`,
    'core',
    `${params.core} 核心 (JS)`
  );
  const coreWasmBlob = await fetchWithBlobCache(
    `core:${params.core}.wasm`,
    `/api/cores/${params.core}.wasm`,
    'core',
    `${params.core} 核心 (WASM)`
  );

  const coreJsUrl = URL.createObjectURL(coreJsBlob);
  const coreWasmUrl = URL.createObjectURL(coreWasmBlob);

  const nostalgist = await Nostalgist.prepare({
    element: params.element,
    style: params.element
      ? {
          position: 'static',
          width: '100%',
          height: '100%',
          display: 'block',
          objectFit: 'contain',
          backgroundColor: '#000000',
        }
      : undefined,
    core: {
      name: params.core,
      js: coreJsUrl,
      wasm: coreWasmUrl,
    },
    rom: {
      fileName: params.romFileName,
      fileContent: params.romBlob,
    },
    bios: biosList.length > 0 ? biosList : undefined,
    shader: params.shader || undefined,
    retroarchConfig: {
      ...BASE_RETROARCH_CONFIG,
      rewind_enable: params.rewind !== false,
    },
  });

  // Revoke temporary object URLs after start
  const originalExit = nostalgist.exit.bind(nostalgist);
  nostalgist.exit = (opts?: { removeCanvas?: boolean }) => {
    URL.revokeObjectURL(coreJsUrl);
    URL.revokeObjectURL(coreWasmUrl);
    return originalExit(opts);
  };

  return nostalgist;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export async function downloadSaveStateBlob(saveId: string): Promise<Blob> {
  return fetchAuthorizedBlob(`/api/saves/download/${encodeURIComponent(saveId)}`);
}
