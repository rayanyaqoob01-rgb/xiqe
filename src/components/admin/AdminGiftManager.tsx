import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  Edit3,
  Film,
  Gift,
  Image as ImageIcon,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  bulkUpdateGifts,
  deleteGiftCatalogItem,
  generateId,
  saveGiftCatalogItem,
  uploadGiftAssets,
} from '../../lib/firestoreService';
import type { GiftCategory, GiftItem } from '../../types/xeqi';
import { GiftThumbnailVisual } from '../GiftEffects';

const GIFT_CATEGORIES: GiftCategory[] = [
  'Popular',
  'Romance',
  'Luxury',
  'Royal',
  'Animals',
  'Vehicles',
  'Culture',
  'Universe',
  'Premium',
];

const ICON_KEYS = [
  'rose',
  'heart',
  'crown',
  'car',
  'pegasus',
  'castle',
  'coffee',
  'cheers',
  'watch',
  'lion',
  'yacht',
  'lantern',
  'moon',
  'galaxy',
  'confetti',
] as const;

interface AdminGiftManagerProps {
  adminUid: string;
  adminEmail: string;
  gifts: GiftItem[];
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminGiftManager: React.FC<AdminGiftManagerProps> = ({
  adminUid,
  adminEmail,
  gifts,
  onFeedback,
  onError,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [giftIdSlug, setGiftIdSlug] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<GiftCategory>('Popular');
  const [price, setPrice] = useState('500');
  const [giftType, setGiftType] = useState<'normal' | 'fullscreen'>('normal');
  const [durationSec, setDurationSec] = useState('3.5');
  const [iconKey, setIconKey] = useState<string>('crown');
  const [sortOrder, setSortOrder] = useState('1');
  const [isActive, setIsActive] = useState(true);

  const [pngFile, setPngFile] = useState<File | null>(null);
  const [pngPreview, setPngPreview] = useState<string>('');
  const [webmFile, setWebmFile] = useState<File | null>(null);
  const [webmPreview, setWebmPreview] = useState<string>('');
  const [existingThumbnailUrl, setExistingThumbnailUrl] = useState<string>('');
  const [existingAnimationUrl, setExistingAnimationUrl] = useState<string>('');
  const [existingThumbPath, setExistingThumbPath] = useState<string>('');
  const [existingAnimPath, setExistingAnimPath] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<'priority' | 'price_asc' | 'price_desc' | 'name'>('priority');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmDeleteGift, setConfirmDeleteGift] = useState<GiftItem | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setGiftIdSlug('');
    setName('');
    setCategory('Popular');
    setPrice('500');
    setGiftType('normal');
    setDurationSec('3.5');
    setIconKey('crown');
    setSortOrder(String(gifts.length + 1));
    setIsActive(true);
    setPngFile(null);
    setPngPreview('');
    setWebmFile(null);
    setWebmPreview('');
    setExistingThumbnailUrl('');
    setExistingAnimationUrl('');
    setExistingThumbPath('');
    setExistingAnimPath('');
  };

  const startEdit = (gift: GiftItem) => {
    setEditingId(gift.id);
    setGiftIdSlug(gift.id);
    setName(gift.name);
    setCategory(gift.category);
    setPrice(String(gift.price));
    const t = gift.giftType || gift.animationType;
    setGiftType(t);
    setDurationSec(String(gift.animationDurationSec ?? (t === 'fullscreen' ? 4.2 : 3.4)));
    setIconKey(gift.iconKey || 'crown');
    setSortOrder(String(gift.sortOrder ?? 0));
    setIsActive(Boolean(gift.isActive));
    setPngFile(null);
    setWebmFile(null);
    setPngPreview(gift.thumbnailUrl || gift.imageUrl || '');
    setWebmPreview(gift.animationUrl || '');
    setExistingThumbnailUrl(gift.thumbnailUrl || '');
    setExistingAnimationUrl(gift.animationUrl || '');
    setExistingThumbPath(gift.thumbnailStoragePath || '');
    setExistingAnimPath(gift.animationStoragePath || '');
  };

  const handlePngSelect = (file?: File) => {
    if (!file) return;
    if (file.type !== 'image/png' && !file.name.toLowerCase().endsWith('.png')) {
      onError('Gift thumbnail must be a .png image file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onError('Gift thumbnail PNG must be 5MB or smaller.');
      return;
    }
    setPngFile(file);
    setPngPreview(URL.createObjectURL(file));
  };

  const handleWebmSelect = (file?: File) => {
    if (!file) return;
    if (file.type !== 'video/webm' && !file.name.toLowerCase().endsWith('.webm')) {
      onError('Gift animation must be a .webm video file.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      onError('Gift WEBM animation must be 15MB or smaller.');
      return;
    }
    setWebmFile(file);
    setWebmPreview(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    onError('');
    try {
      const cleanId =
        editingId ||
        (giftIdSlug.trim()
          ? giftIdSlug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 48)
          : generateId('gift'));

      const uploaded = await uploadGiftAssets({
        giftId: cleanId,
        pngFile,
        webmFile,
      });

      const giftItem: GiftItem = {
        id: cleanId,
        name: name.trim(),
        category,
        price: Math.max(1, Math.min(10_000_000, Math.round(Number(price) || 1))),
        animationType: giftType,
        giftType,
        animationDurationSec: Math.max(0.5, Math.min(60, Number(durationSec) || 3.5)),
        iconKey,
        isActive,
        sortOrder: Math.max(0, Math.round(Number(sortOrder) || 0)),
        ...(uploaded.thumbnailUrl || existingThumbnailUrl
          ? { thumbnailUrl: uploaded.thumbnailUrl || existingThumbnailUrl }
          : {}),
        ...(uploaded.thumbnailStoragePath || existingThumbPath
          ? { thumbnailStoragePath: uploaded.thumbnailStoragePath || existingThumbPath }
          : {}),
        ...(uploaded.animationUrl || existingAnimationUrl
          ? { animationUrl: uploaded.animationUrl || existingAnimationUrl }
          : {}),
        ...(uploaded.animationStoragePath || existingAnimPath
          ? { animationStoragePath: uploaded.animationStoragePath || existingAnimPath }
          : {}),
      };

      await saveGiftCatalogItem({
        adminUid,
        adminEmail,
        gift: giftItem,
        isNew: !editingId,
      });
      onFeedback(`${editingId ? 'Updated' : 'Published'} gift "${giftItem.name}" to live catalog.`);
      resetForm();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save gift.');
    } finally {
      setSaving(false);
    }
  };

  const visibleGifts = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const filtered = gifts.filter(
      (g) =>
        !needle ||
        g.name.toLowerCase().includes(needle) ||
        g.category.toLowerCase().includes(needle) ||
        g.id.toLowerCase().includes(needle)
    );
    return [...filtered].sort((a, b) => {
      if (sortMode === 'price_asc') return a.price - b.price;
      if (sortMode === 'price_desc') return b.price - a.price;
      if (sortMode === 'name') return a.name.localeCompare(b.name);
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    });
  }, [gifts, search, sortMode]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulk = async (operation: 'enable' | 'disable' | 'delete') => {
    const chosen = gifts.filter((g) => selectedIds.has(g.id));
    if (chosen.length === 0) return;
    setSaving(true);
    onError('');
    try {
      await bulkUpdateGifts({
        adminUid,
        adminEmail,
        gifts: chosen,
        operation,
      });
      setSelectedIds(new Set());
      onFeedback(`Bulk ${operation} applied to ${chosen.length} gift(s).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Bulk action failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Publish / Edit Gift Form with WEBM + PNG Uploads */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-2xl bg-[#110C1E] border border-white/10 p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gift className="w-4 h-4 text-pink-400" />
            <h2 className="text-sm font-display font-bold text-white">
              {editingId ? `Edit Gift (${editingId})` : 'Publish New Animated Gift (PNG + WEBM)'}
            </h2>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1 rounded-lg bg-white/10 text-xs text-purple-200 hover:bg-white/15"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-[11px] text-purple-200/75 mb-1">Gift Name *</label>
            <input
              type="text"
              required
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Royal Falcon"
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] text-purple-200/75 mb-1">Gift ID (Optional Slug)</label>
            <input
              type="text"
              disabled={Boolean(editingId)}
              maxLength={48}
              value={giftIdSlug}
              onChange={(e) => setGiftIdSlug(e.target.value)}
              placeholder="auto-generated if empty"
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white font-mono disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-[11px] text-purple-200/75 mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as GiftCategory)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white"
            >
              {GIFT_CATEGORIES.map((c) => (
                <option key={c} value={c} className="bg-[#110C1E]">
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-purple-200/75 mb-1">Price (Coins)</label>
            <input
              type="number"
              min={1}
              max={10000000}
              required
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white font-mono tabular-nums"
            />
          </div>

          <div>
            <label className="block text-[11px] text-purple-200/75 mb-1">Gift Effect Type</label>
            <select
              value={giftType}
              onChange={(e) => setGiftType(e.target.value as 'normal' | 'fullscreen')}
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white"
            >
              <option value="normal" className="bg-[#110C1E]">
                Standard Toast / Corner
              </option>
              <option value="fullscreen" className="bg-[#110C1E]">
                Fullscreen Spectacle
              </option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-purple-200/75 mb-1">Duration (sec, 0.5–60)</label>
            <input
              type="number"
              step="0.5"
              min={0.5}
              max={60}
              value={durationSec}
              onChange={(e) => setDurationSec(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white font-mono tabular-nums"
            />
          </div>

          <div>
            <label className="block text-[11px] text-purple-200/75 mb-1">Display Priority (Sort Order)</label>
            <input
              type="number"
              min={0}
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white font-mono tabular-nums"
            />
          </div>

          <div>
            <label className="block text-[11px] text-purple-200/75 mb-1">Fallback Vector Icon</label>
            <select
              value={iconKey}
              onChange={(e) => setIconKey(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white"
            >
              {ICON_KEYS.map((k) => (
                <option key={k} value={k} className="bg-[#110C1E]">
                  {k}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Media Uploaders + Live Previews */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl bg-black/30 border border-white/10 p-4 flex items-center gap-4">
            <div className="w-16 h-16 rounded-xl bg-[#1A132B] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
              {pngPreview ? (
                <img src={pngPreview} alt="PNG preview" className="w-14 h-14 object-contain" />
              ) : (
                <ImageIcon className="w-6 h-6 text-purple-300/60" />
              )}
            </div>
            <div className="flex-1 min-w-0 space-y-1.5">
              <p className="text-xs font-semibold text-white">Gift Thumbnail (.png, max 5MB)</p>
              <p className="text-[11px] text-purple-200/70 truncate">
                {pngFile ? pngFile.name : existingThumbnailUrl ? 'Custom PNG attached' : 'Uses vector icon if omitted'}
              </p>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600/30 hover:bg-purple-600/45 border border-purple-400/30 text-[11px] font-semibold text-white cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Select PNG
                <input
                  type="file"
                  accept="image/png,.png"
                  className="hidden"
                  onChange={(e) => handlePngSelect(e.target.files?.[0])}
                />
              </label>
            </div>
          </div>

          <div className="rounded-xl bg-black/30 border border-white/10 p-4 flex items-center gap-4">
            <div className="w-16 h-16 rounded-xl bg-[#1A132B] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
              {webmPreview ? (
                <video src={webmPreview} autoPlay loop muted playsInline className="w-14 h-14 object-contain" />
              ) : (
                <Film className="w-6 h-6 text-pink-300/60" />
              )}
            </div>
            <div className="flex-1 min-w-0 space-y-1.5">
              <p className="text-xs font-semibold text-white">Animated Effect (.webm, max 15MB)</p>
              <p className="text-[11px] text-purple-200/70 truncate">
                {webmFile ? webmFile.name : existingAnimationUrl ? 'Custom WEBM attached' : 'Optional alpha WEBM animation'}
              </p>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-pink-600/30 hover:bg-pink-600/45 border border-pink-400/30 text-[11px] font-semibold text-white cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Select WEBM
                <input
                  type="file"
                  accept="video/webm,.webm"
                  className="hidden"
                  onChange={(e) => handleWebmSelect(e.target.files?.[0])}
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-purple-100 cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="w-4 h-4 accent-purple-500"
            />
            Publish active in Store &amp; Live/Party Gift Sheets
          </label>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[40px] px-5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Uploading & Publishing...' : editingId ? 'Save Gift Changes' : 'Publish Gift'}
          </button>
        </div>
      </form>

      {/* Catalog Toolbar & Bulk Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-purple-300/60 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search gift name, ID, category..."
              className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-[#110C1E] border border-white/10 text-xs text-white"
            />
          </div>
          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as typeof sortMode)}
            className="min-h-[38px] px-3 rounded-xl bg-[#110C1E] border border-white/10 text-xs text-purple-100"
          >
            <option value="priority">Sort: Priority</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="name">Name (A-Z)</option>
          </select>
        </div>

        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-purple-200 font-mono">{selectedIds.size} selected</span>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleBulk('enable')}
              className="px-3 py-1.5 rounded-lg bg-emerald-600/25 border border-emerald-400/30 text-emerald-200 font-semibold"
            >
              Bulk Enable
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleBulk('disable')}
              className="px-3 py-1.5 rounded-lg bg-amber-600/25 border border-amber-400/30 text-amber-200 font-semibold"
            >
              Bulk Disable
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleBulk('delete')}
              className="px-3 py-1.5 rounded-lg bg-rose-600/25 border border-rose-400/30 text-rose-200 font-semibold"
            >
              Bulk Delete
            </button>
          </div>
        )}
      </div>

      {/* Gift Grid */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {visibleGifts.map((g) => {
          const checked = selectedIds.has(g.id);
          return (
            <div
              key={g.id}
              className={`rounded-2xl bg-[#110C1E] border p-4 flex flex-col justify-between gap-3 ${
                checked ? 'border-purple-400' : 'border-white/10'
              }`}
            >
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => toggleSelect(g.id)}
                  aria-label={`Select ${g.name}`}
                  className={`mt-1 w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                    checked
                      ? 'bg-purple-600 border-purple-400 text-white'
                      : 'border-white/25 bg-black/30 text-transparent'
                  }`}
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                </button>
                <div className="w-12 h-12 rounded-xl bg-black/30 border border-white/10 flex items-center justify-center shrink-0">
                  <GiftThumbnailVisual gift={g} className="w-9 h-9" />
                </div>
                <div className="min-w-0 flex-1 text-xs">
                  <div className="flex items-center gap-1.5">
                    <p className="font-bold text-white truncate">{g.name}</p>
                    {g.animationUrl && (
                      <span className="px-1.5 py-0.5 rounded bg-pink-500/20 text-[10px] font-semibold text-pink-200">
                        WEBM
                      </span>
                    )}
                  </div>
                  <p className="text-purple-200/75 font-mono tabular-nums mt-0.5">
                    {g.category} · {g.price.toLocaleString()} coins
                  </p>
                  <p className="text-[11px] text-purple-300/60 mt-0.5 flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    {g.giftType || g.animationType} · #{g.sortOrder ?? 0}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06] text-xs">
                <button
                  type="button"
                  onClick={() =>
                    void saveGiftCatalogItem({
                      adminUid,
                      adminEmail,
                      gift: { ...g, isActive: !g.isActive },
                      isNew: false,
                    })
                      .then(() => onFeedback(`${g.name} is now ${!g.isActive ? 'Active' : 'Disabled'}.`))
                      .catch((err) => onError(err instanceof Error ? err.message : 'Toggle failed.'))
                  }
                  className={`px-2.5 py-1 rounded-lg font-semibold ${
                    g.isActive
                      ? 'bg-emerald-500/20 text-emerald-200'
                      : 'bg-white/10 text-purple-300'
                  }`}
                >
                  {g.isActive ? 'Active' : 'Disabled'}
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => startEdit(g)}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-white inline-flex items-center gap-1"
                  >
                    <Edit3 className="w-3 h-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteGift(g)}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDeleteGift && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-w-sm w-full rounded-2xl bg-[#140F22] border border-rose-500/35 p-5 space-y-4">
            <h3 className="text-base font-display font-bold text-white">Delete Gift?</h3>
            <p className="text-xs text-purple-200/80">
              Permanently remove <strong>{confirmDeleteGift.name}</strong> and its uploaded PNG/WEBM assets from catalog?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteGift(null)}
                className="px-4 py-2 rounded-xl bg-white/10 text-xs text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = confirmDeleteGift;
                  setConfirmDeleteGift(null);
                  try {
                    await deleteGiftCatalogItem({ adminUid, adminEmail, gift: target });
                    onFeedback(`Deleted gift "${target.name}".`);
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Delete failed.');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-xs font-semibold text-white"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
