import React, { useState } from 'react';
import type { PlayerProfile } from '@retro-arcade/shared';
import { Sparkles, X } from 'lucide-react';
import { api } from '../lib/api';

const AVATARS = ['🕹️', '👾', '🎮', '🦊', '🐱', '🐼', '🐉', '🤖', '⚡', '🔥', '🚀', '👑'];

interface ProfileModalProps {
  initialProfile: PlayerProfile | null;
  dismissible: boolean;
  onSaved: (profile: PlayerProfile) => void;
  onClose?: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  initialProfile,
  dismissible,
  onSaved,
  onClose,
}) => {
  const [nickname, setNickname] = useState(
    initialProfile?.nickname || `街机玩家${Math.floor(100 + Math.random() * 899)}`
  );
  const [avatar, setAvatar] = useState(initialProfile?.avatar || AVATARS[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nickname.trim()) return setError('请起一个昵称');
    setSaving(true);
    setError('');
    try {
      const p = await api.saveProfile(nickname.trim(), avatar);
      onSaved(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-obsidian/85 backdrop-blur-md p-4">
      <div className="w-full max-w-sm rounded-2xl glass-card p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-headline text-lg font-bold text-on-surface">玩家档案卡</h2>
            <p className="text-[11px] text-on-surface-variant">用于隔离你的 4 槽云存档与联机名片</p>
          </div>
          {dismissible && onClose && (
            <button onClick={onClose} className="p-2 rounded-xl bg-surface-container-high text-on-surface-variant">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs text-on-surface-variant">玩家昵称</label>
              <button
                type="button"
                onClick={() => setNickname(`童年高手${Math.floor(10 + Math.random() * 89)}`)}
                className="inline-flex items-center gap-1 text-[11px] text-secondary"
              >
                <Sparkles className="w-3 h-3" /> 随机昵称
              </button>
            </div>
            <input
              type="text"
              maxLength={16}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              className="w-full rounded-xl bg-surface-container-lowest border border-outline-variant/50 px-3.5 py-2.5 text-sm text-on-surface focus:border-secondary focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs text-on-surface-variant mb-2">选择复古徽章</label>
            <div className="grid grid-cols-6 gap-2">
              {AVATARS.map((emo) => (
                <button
                  key={emo}
                  type="button"
                  onClick={() => setAvatar(emo)}
                  className={`aspect-square rounded-xl flex items-center justify-center text-xl transition ${
                    avatar === emo
                      ? 'bg-indigo-brand/30 ring-2 ring-secondary scale-105'
                      : 'bg-surface-container-high/80 opacity-75 hover:opacity-100'
                  }`}
                >
                  {emo}
                </button>
              ))}
            </div>
          </div>

          {error && <p className="text-xs text-error text-center">{error}</p>}

          <button
            type="submit"
            disabled={saving}
            className="w-full btn-press rounded-xl bg-gradient-to-r from-indigo-brand to-primary-container py-3 text-sm font-bold text-white shadow-lg shadow-indigo-brand/25 disabled:opacity-50"
          >
            {saving ? '保存中...' : '确认并开始投币'}
          </button>
        </form>
      </div>
    </div>
  );
};
