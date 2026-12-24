import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Search, MapPin, ArrowUpRight, GraduationCap } from 'lucide-react';
import {
  UNIVERSITY_DIRECTORY,
  type FeaturedUniversity,
  type UniversityType,
} from '../shared/universities';

interface UniversityDetailModalProps {
  university: FeaturedUniversity | null;
  onClose: () => void;
  onJoin: () => void;
}

export const UniversityDetailModal: React.FC<UniversityDetailModalProps> = ({
  university,
  onClose,
  onJoin,
}) => {
  useEffect(() => {
    if (!university) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [university, onClose]);

  if (!university) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={university.name}
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#050914]/84 ct-backdrop-fade"
      onClick={onClose}
    >
      <div
        className="ct-popup-fade ct-glass-panel w-full max-w-lg max-h-[88dvh] overflow-y-auto ct-scroll rounded-3xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative h-56 overflow-hidden">
          {university.image ? (
            <img
              src={university.image}
              alt={university.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className={`w-full h-full bg-gradient-to-br ${university.gradient} flex items-center justify-center`}>
              <span className="font-display text-5xl font-extrabold tracking-tight text-white/25">
                {university.shortName}
              </span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#101930] via-[#101930]/40 to-transparent" />
          <button
            onClick={onClose}
            aria-label="Close popup"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-[#090f1f]/75 border border-white/15 text-white flex items-center justify-center hover:bg-[#090f1f] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="absolute bottom-4 left-6 right-6">
            <div className="flex items-center gap-2 text-xs text-[#d6daf0] mb-1.5">
              <span>{university.type} university</span>
              <span aria-hidden="true">·</span>
              <span>{university.shortName}</span>
            </div>
            <h3 className="text-2xl font-extrabold text-white leading-tight">{university.name}</h3>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-center gap-2 text-sm text-[#a8b2ca]">
            <MapPin className="w-4 h-4 text-[#9278ff]" />
            <span>{university.location}</span>
          </div>
          <p className="text-sm leading-relaxed text-[#c6d0e8]">{university.description}</p>
          <p className="text-xs text-[#a8b2ca] border-t border-white/10 pt-4">
            Verify your active {university.shortName} student ID to enter this campus circle, join discussions, and match anonymously with fellow students.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => {
                onClose();
                onJoin();
              }}
              className="ct-btn-primary flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-bold cursor-pointer whitespace-nowrap"
            >
              <span>Join {university.shortName} Circle</span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              className="px-5 py-3 rounded-xl text-sm font-semibold text-[#e6eaff] bg-white/5 border border-white/12 hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

interface DirectoryModalProps {
  open: boolean;
  onClose: () => void;
  onJoin: () => void;
}

export const DirectoryModal: React.FC<DirectoryModalProps> = ({ open, onClose, onJoin }) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'All' | UniversityType>('All');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return UNIVERSITY_DIRECTORY.filter((u) => {
      const matchType =
        filter === 'All' ||
        (filter === 'Special' ? u.type === 'Special' || u.type === 'International' : u.type === filter);
      const matchQuery = !q || u.name.toLowerCase().includes(q);
      return matchType && matchQuery;
    });
  }, [search, filter]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bangladesh University Directory"
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-[#050914]/86 ct-backdrop-fade"
      onClick={onClose}
    >
      <div
        className="ct-popup-fade ct-glass-panel w-full max-w-4xl max-h-[86dvh] flex flex-col rounded-3xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 border-b border-white/10 flex items-start justify-between gap-4">
          <div>
            <h3 className="text-2xl font-extrabold text-white">Bangladesh University Directory</h3>
            <p className="text-sm text-[#a8b2ca] mt-1">
              {UNIVERSITY_DIRECTORY.length} recognized public, private, special, and international institutions supported for Student ID verification.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close directory"
            className="w-10 h-10 rounded-full bg-white/5 border border-white/12 text-white flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 border-b border-white/10 space-y-3 bg-[#0c1328]">
          <div className="relative">
            <Search className="w-4 h-4 text-[#a8b2ca] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search university name..."
              className="w-full pl-11 pr-4 py-3 rounded-xl bg-[#070d1d] border border-white/14 text-sm text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['All', 'Public', 'Private', 'Special'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setFilter(tab)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  filter === tab
                    ? 'bg-[#9278ff] text-white'
                    : 'bg-white/5 text-[#c6d0e8] border border-white/10 hover:bg-white/10'
                }`}
              >
                {tab === 'Special' ? 'Special / International' : tab}
              </button>
            ))}
            <span className="ml-auto text-xs text-[#a8b2ca] tabular-nums">
              {filtered.length} institutions
            </span>
          </div>
        </div>

        <div className="p-5 overflow-y-auto ct-scroll grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((uni) => {
            const initials = uni.name
              .split(' ')
              .filter((w) => w.length > 1)
              .slice(0, 2)
              .map((w) => w[0])
              .join('')
              .toUpperCase();

            return (
              <button
                key={uni.slug}
                onClick={() => {
                  onClose();
                  onJoin();
                }}
                className="text-left flex items-center gap-3 p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 hover:border-[#9278ff]/50 hover:bg-[#9278ff]/10 transition-all cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-[#9278ff]/20 text-[#d5caff] font-bold text-xs flex items-center justify-center shrink-0">
                  {initials || <GraduationCap className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#f5f7ff] truncate">{uni.name}</div>
                  <div className="text-[11px] text-[#a8b2ca] mt-0.5">{uni.type} institution</div>
                </div>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="col-span-full py-12 text-center text-sm text-[#a8b2ca]">
              No matching universities found.
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
