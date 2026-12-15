import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';

interface PasscodeGateProps {
  onUnlocked: () => void;
}

export const PasscodeGate: React.FC<PasscodeGateProps> = ({ onUnlocked }) => {
  const [passcode, setPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim()) {
      setError('请输入游戏厅暗号');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await api.unlockPasscode(passcode.trim());
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : '暗号验证失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-full relative flex items-center justify-center p-5 bg-surface-container-lowest overflow-hidden">
      <div className="pointer-events-none fixed inset-0">
        <div className="absolute -top-24 -left-24 w-80 h-80 rounded-full bg-primary-container/20 blur-3xl" />
        <div className="absolute -bottom-24 -right-24 w-80 h-80 rounded-full bg-secondary-container/15 blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-sm rounded-2xl glass-card p-7 shadow-2xl">
        <div className="w-16 h-16 mx-auto mb-5 rounded-2xl bg-gradient-to-br from-indigo-brand via-primary-container to-cyan-arcade flex items-center justify-center shadow-lg shadow-indigo-brand/30">
          <Lock className="w-8 h-8 text-white" />
        </div>
        <h1 className="font-headline text-2xl font-bold text-center text-on-surface tracking-tight">
          NAS Retro Arcade
        </h1>
        <p className="font-label text-[11px] uppercase tracking-[0.2em] text-secondary text-center mt-1">
          INSERT COIN · OBSIDIAN CLOUD
        </p>
        <p className="text-xs text-on-surface-variant text-center mt-3 leading-relaxed">
          输入 NAS 访问暗号进入私人怀旧游戏厅，一次验证本机持久记住
        </p>

        <form onSubmit={submit} className="mt-6 space-y-4">
          <input
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder="输入访问暗号"
            autoFocus
            className="w-full rounded-xl bg-surface-container-lowest border border-outline-variant/50 px-4 py-3.5 text-center font-label text-base tracking-[0.2em] text-on-surface placeholder:text-outline focus:border-secondary focus:outline-none"
          />
          {error && (
            <div className="rounded-xl bg-error-container/50 border border-error/30 px-3 py-2 text-xs text-error text-center">
              {error}
            </div>
          )}
          <button
            type="submit"
            disabled={loading}
            className="w-full btn-press flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-brand to-primary-container py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-brand/30 disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            {loading ? '正在校验...' : '解锁进入游戏厅'}
          </button>
        </form>
      </div>
    </div>
  );
};
