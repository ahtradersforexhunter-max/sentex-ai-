import { useState } from 'react';
import {
  Brain,
  Plus,
  Search,
  Pin,
  Trash2,
  Edit3,
  Download,
  Check,
  X,
} from 'lucide-react';
import type { MemoryItem } from '../types/sentex';

interface MemoryCenterProps {
  memories: MemoryItem[];
  onAddMemory: (item: Omit<MemoryItem, 'id' | 'userId'>) => Promise<void>;
  onUpdateMemory: (id: string, patch: Partial<MemoryItem>) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
}

const CATEGORIES: Array<{ id: MemoryItem['category']; label: string }> = [
  { id: 'personal', label: 'Personal Info' },
  { id: 'preference', label: 'Preferences' },
  { id: 'project', label: 'Projects' },
  { id: 'instruction', label: 'Instructions' },
  { id: 'work_history', label: 'Work History' },
  { id: 'file_ref', label: 'Saved Files' },
];

export function MemoryCenter({
  memories,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
}: MemoryCenterProps) {
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | 'long_term' | 'short_term'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryItem['category']>('instruction');
  const [tier, setTier] = useState<MemoryItem['tier']>('long_term');
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');

  const filtered = memories.filter((m) => {
    if (tierFilter !== 'all' && m.tier !== tierFilter) return false;
    if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setSaving(true);
    try {
      await onAddMemory({
        title: title.trim(),
        content: content.trim(),
        category,
        tier,
        pinned: tier === 'long_term',
      });
      setTitle('');
      setContent('');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(memories, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentex_memory_export_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Header + Export */}
      <div className="sentex-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#00A3FF]/15 border border-[#00A3FF]/40 flex items-center justify-center text-[#38BDF8]">
            <Brain className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              SENTEX Memory Center
            </h2>
            <p className="text-xs text-slate-400">
              Long-term &amp; short-term context injected into SENTEX reasoning ·{' '}
              <span className="font-mono-tabular text-sky-300">{memories.length}</span> records
            </p>
          </div>
        </div>

        <button
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-sky-700/50 bg-[#041028] hover:border-[#00A3FF] text-xs font-medium text-sky-200 transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          Export Memory JSON
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Remember This Form */}
        <form
          onSubmit={handleCreate}
          className="xl:col-span-4 sentex-panel rounded-2xl p-4 space-y-3 h-fit"
        >
          <h3 className="font-display text-sm font-semibold text-white">
            Remember This
          </h3>
          <p className="text-xs text-slate-400">
            Save an instruction, preference, or project fact. You can also say &ldquo;SENTEX, remember this&rdquo; in chat.
          </p>

          <input
            type="text"
            placeholder="Memory title (e.g. Company Report Format)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={160}
            className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#00A3FF]"
          />

          <textarea
            rows={4}
            placeholder="Details SENTEX should recall..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={4000}
            className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#00A3FF] resize-none"
          />

          <div className="grid grid-cols-2 gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryItem['category'])}
              className="rounded-lg bg-[#030B1E] border border-sky-900/60 px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-[#00A3FF]"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              value={tier}
              onChange={(e) => setTier(e.target.value as MemoryItem['tier'])}
              className="rounded-lg bg-[#030B1E] border border-sky-900/60 px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-[#00A3FF]"
            >
              <option value="long_term">Long-Term</option>
              <option value="short_term">Short-Term</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={saving || !title.trim() || !content.trim()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#00A3FF] hover:bg-[#38BDF8] text-[#020817] text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save to Memory'}
          </button>
        </form>

        {/* Memory List + Search/Filters */}
        <div className="xl:col-span-8 sentex-panel rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search memories..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#00A3FF]"
              />
            </div>

            <div className="flex items-center gap-1 bg-[#030B1E] p-1 rounded-lg border border-sky-900/50">
              {(['all', 'long_term', 'short_term'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTierFilter(t)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                    tierFilter === t
                      ? 'bg-[#00A3FF] text-[#020817]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t === 'all' ? 'All' : t === 'long_term' ? 'Long-Term' : 'Short-Term'}
                </button>
              ))}
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg bg-[#030B1E] border border-sky-900/60 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#00A3FF]"
            >
              <option value="all">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No matching memories found. Add a memory on the left or tell SENTEX &ldquo;Remember this&rdquo; in chat.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
              {filtered.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl bg-[#030B1E]/90 border border-sky-900/50 p-3 space-y-2"
                >
                  {editingId === m.id ? (
                    <div className="space-y-2">
                      <input
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full rounded bg-[#05122C] border border-sky-700 px-2.5 py-1.5 text-xs text-white"
                      />
                      <textarea
                        rows={3}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="w-full rounded bg-[#05122C] border border-sky-700 px-2.5 py-1.5 text-xs text-slate-100 resize-none"
                      />
                      <div className="flex items-center gap-2 justify-end">
                        <button
                          onClick={() => setEditingId(null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 text-xs text-slate-300"
                        >
                          <X className="w-3 h-3" /> Cancel
                        </button>
                        <button
                          onClick={async () => {
                            await onUpdateMemory(m.id, {
                              title: editTitle,
                              content: editContent,
                            });
                            setEditingId(null);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#00A3FF] text-xs font-semibold text-[#020817]"
                        >
                          <Check className="w-3 h-3" /> Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-semibold text-white">{m.title}</h4>
                          <div className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                            <span className="capitalize">{m.category.replace('_', ' ')}</span>
                            <span aria-hidden="true">·</span>
                            <span>{m.tier === 'long_term' ? 'Long-Term' : 'Short-Term'}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => onUpdateMemory(m.id, { pinned: !m.pinned })}
                            title="Pin memory"
                            className={`p-1.5 rounded hover:bg-sky-900/40 transition-colors ${
                              m.pinned ? 'text-[#38BDF8]' : 'text-slate-500'
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              setEditingId(m.id);
                              setEditTitle(m.title);
                              setEditContent(m.content);
                            }}
                            title="Edit memory"
                            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-sky-900/40 transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onDeleteMemory(m.id)}
                            title="Delete memory"
                            className="p-1.5 rounded text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                        {m.content}
                      </p>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
