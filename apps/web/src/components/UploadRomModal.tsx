import React, { useState } from 'react';
import {
  cleanRomTitle,
  detectPlatformFromFile,
  PLATFORMS,
  type PlatformId,
  type RomRecord,
} from '@retro-arcade/shared';
import { FolderOpen, ImagePlus, Play, Upload, X } from 'lucide-react';
import { api } from '../lib/api';

interface UploadRomModalProps {
  onUploaded: (rom: RomRecord) => void;
  onPlayLocalFile: (file: File, platform: PlatformId) => void;
  onClose: () => void;
}

export const UploadRomModal: React.FC<UploadRomModalProps> = ({
  onUploaded,
  onPlayLocalFile,
  onClose,
}) => {
  const [romFile, setRomFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState<PlatformId>('nes');
  const [region, setRegion] = useState('中文汉化');
  const [year, setYear] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const handleRomSelected = (file: File | undefined) => {
    if (!file) return;
    setRomFile(file);
    setPlatform(detectPlatformFromFile(file.name));
    setTitle(cleanRomTitle(file.name));
    setError('');
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!romFile) return setError('请先选择 ROM 文件');
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('rom', romFile);
      if (coverFile) fd.append('cover', coverFile);
      fd.append('title', title.trim() || cleanRomTitle(romFile.name));
      fd.append('platform', platform);
      fd.append('region', region.trim() || '通用');
      if (year.trim()) fd.append('year', year.trim());
      const { rom } = await api.uploadRom(fd);
      onUploaded(rom);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传失败');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-obsidian/85 backdrop-blur-md p-3"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl glass-card p-5 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-headline text-base font-bold text-on-surface">导入怀旧 ROM 卡带</h2>
            <p className="text-[11px] text-on-surface-variant">上传至 NAS 云库永久珍藏，或免上传即刻试玩</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl bg-surface-container-high text-on-surface-variant">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleUpload} className="space-y-3.5">
          {/* ROM File Dropzone */}
          <label className="block rounded-2xl border border-dashed border-secondary/40 bg-surface-container-lowest/80 p-4 text-center cursor-pointer hover:border-secondary transition">
            <input
              type="file"
              className="hidden"
              accept=".nes,.fds,.sfc,.smc,.gb,.gbc,.gba,.md,.gen,.smd,.sms,.gg,.zip,.bin,.cue,.chd,.pbp,.iso"
              onChange={(e) => handleRomSelected(e.target.files?.[0])}
            />
            <FolderOpen className="w-7 h-7 text-secondary mx-auto mb-1.5" />
            <div className="text-xs font-bold text-on-surface truncate">
              {romFile ? romFile.name : '点击选择 ROM 文件 (.nes / .sfc / .gba / .md / .zip / .bin)'}
            </div>
            <div className="font-label text-[10px] text-outline mt-1">
              {romFile ? `${(romFile.size / 1024).toFixed(1)} KB · 已自动识别平台` : '支持全 10 大怀旧主机与街机 ROM'}
            </div>
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-on-surface-variant mb-1">游戏名称</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="如：合金弹头 3"
                className="w-full rounded-xl bg-surface-container-lowest border border-outline-variant/40 px-3 py-2 text-xs text-on-surface focus:border-secondary focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-on-surface-variant mb-1">主机平台</label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as PlatformId)}
                className="w-full rounded-xl bg-surface-container-lowest border border-outline-variant/40 px-3 py-2 text-xs text-on-surface focus:border-secondary focus:outline-none"
              >
                {PLATFORMS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-on-surface-variant mb-1">版本 / 地区</label>
              <input
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="中文汉化 / 日版 / 美版"
                className="w-full rounded-xl bg-surface-container-lowest border border-outline-variant/40 px-3 py-2 text-xs text-on-surface"
              />
            </div>
            <div>
              <label className="block text-[11px] text-on-surface-variant mb-1">发行年份（可选）</label>
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="1996"
                className="w-full rounded-xl bg-surface-container-lowest border border-outline-variant/40 px-3 py-2 text-xs text-on-surface font-label"
              />
            </div>
          </div>

          {/* Optional Cover Art */}
          <label className="flex items-center justify-between rounded-xl bg-surface-container-lowest/70 border border-outline-variant/35 px-3.5 py-2.5 cursor-pointer">
            <span className="inline-flex items-center gap-2 text-xs text-on-surface-variant truncate">
              <ImagePlus className="w-4 h-4 text-tertiary shrink-0" />
              {coverFile ? `封面：${coverFile.name}` : '上传自定义封面图（可选 JPG/PNG/WebP）'}
            </span>
            <input
              type="file"
              className="hidden"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
            />
            <span className="text-[11px] font-semibold text-secondary shrink-0 ml-2">选择</span>
          </label>

          {error && <p className="text-xs text-error text-center">{error}</p>}

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={!romFile}
              onClick={() => {
                if (!romFile) return;
                onPlayLocalFile(romFile, platform);
                onClose();
              }}
              className="btn-press inline-flex items-center justify-center gap-1.5 rounded-xl bg-surface-container-high border border-secondary/40 py-3 text-xs font-bold text-secondary disabled:opacity-40"
            >
              <Play className="w-4 h-4" />
              本地免上传直玩
            </button>
            <button
              type="submit"
              disabled={!romFile || uploading}
              className="btn-press inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-brand to-primary-container py-3 text-xs font-bold text-white shadow-lg shadow-indigo-brand/25 disabled:opacity-40"
            >
              <Upload className="w-4 h-4" />
              {uploading ? '上传中...' : '入库到 NAS'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
