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
      className="fixed inset-0 z-50 bg-[#0F172A]/45 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Tiến trình game đã lưu"
    >
      <div className="min-h-full max-w-2xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden shadow-xl shadow-slate-900/5">
          <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#E5E7EB]">
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-[#111827]">
                Tiến trình đã lưu
              </h2>
              <p className="text-xs text-[#6B7280] truncate">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center w-9 h-9 text-[#374151] bg-[#F3F4F6] hover:bg-[#E5E7EB] rounded-lg cursor-pointer"
              aria-label="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6">
            {loading ? (
              <p className="text-sm text-[#6B7280] text-center py-8">Đang tải...</p>
            ) : error ? (
              <p className="text-sm text-[#DC2626] text-center py-8">{error}</p>
            ) : rows.length === 0 ? (
              <p className="text-sm text-[#6B7280] text-center py-8">
                Chưa có tiến trình nào. Mở một game bất kỳ để bắt đầu lưu.
              </p>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {rows.map((item) => (
                  <div
                    key={item.gameId}
                    className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-display text-sm font-semibold text-[#111827] truncate">
                        {item.gameTitle}
                      </div>
                      <div className="text-xs text-[#6B7280] tabular-nums mt-0.5">
                        Điểm cao: {formatNumber(item.highScore)} · Màn {formatNumber(item.level)} · {formatNumber(item.playCount)} lượt
                      </div>
                      {item.note && (
                        <p className="text-xs text-[#374151] mt-1 truncate">{item.note}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenGame(item.gameId);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Chơi tiếp</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item.gameId)}
                        className="inline-flex items-center justify-center w-8 h-8 text-[#6B7280] hover:text-[#DC2626] bg-[#F3F4F6] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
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
