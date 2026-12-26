import { useEffect, useState } from 'react';
import { Play, Trash2, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  deleteGameProgress,
  listUserProgress,
  type UserProgressRecord,
} from '../firebase';
import { formatNumber } from '../utils/format';

interface ProgressModalProps {
  user: User;
  onClose: () => void;
  onOpenGame: (gameId: string) => void;
}

export function ProgressModal({ user, onClose, onOpenGame }: ProgressModalProps) {
  const [rows, setRows] = useState<UserProgressRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    listUserProgress(user.uid)
      .then((data) => {
        if (mounted) {
          setRows(data);
          setError('');
        }
      })
      .catch(() => {
        if (mounted) {
          setError('Không thể tải tiến trình lúc này.');
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [user.uid]);

  const handleDelete = async (gameId: string) => {
    try {
      await deleteGameProgress(user.uid, gameId);
      setRows((prev) => prev.filter((r) => r.gameId !== gameId));
    } catch {
      setError('Không thể xóa bản lưu.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Tiến trình game đã lưu"
    >
      <div className="min-h-full max-w-2xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-[#121926] border border-[#222E44] rounded-2xl overflow-hidden shadow-2xl shadow-black/50">
          <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#222E44]">
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-[#F1F5F9]">
                Tiến trình đã lưu
              </h2>
              <p className="text-xs text-[#94A3B8] truncate">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center w-9 h-9 text-[#CBD5E1] bg-[#182234] hover:bg-[#222E44] rounded-lg transition-colors cursor-pointer"
              aria-label="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6">
            {loading ? (
              <p className="text-sm text-[#94A3B8] text-center py-8">Đang tải...</p>
            ) : error ? (
              <p className="text-sm text-[#F87171] text-center py-8">{error}</p>
            ) : rows.length === 0 ? (
              <p className="text-sm text-[#94A3B8] text-center py-8">
                Chưa có tiến trình nào. Mở một game bất kỳ để bắt đầu lưu.
              </p>
            ) : (
              <div className="divide-y divide-[#1E2A3F]">
                {rows.map((item) => (
                  <div
                    key={item.gameId}
                    className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-display text-sm font-semibold text-[#F1F5F9] truncate">
                        {item.gameTitle}
                      </div>
                      <div className="text-xs text-[#94A3B8] tabular-nums mt-0.5">
                        Điểm cao: {formatNumber(item.highScore)} · Màn {formatNumber(item.level)} · {formatNumber(item.playCount)} lượt
                      </div>
                      {item.note && (
                        <p className="text-xs text-[#CBD5E1] mt-1 truncate">{item.note}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenGame(item.gameId);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#3B82F6] text-white rounded-lg transition-colors cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Chơi tiếp</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item.gameId)}
                        className="inline-flex items-center justify-center w-8 h-8 text-[#94A3B8] hover:text-[#F87171] bg-[#182234] hover:bg-[#3F1D24] rounded-lg transition-colors cursor-pointer"
                        aria-label={`Xóa bản lưu ${item.gameTitle}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
