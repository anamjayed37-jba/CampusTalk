import React, { useState } from 'react';
import {
  Check,
  Eye,
  Loader2,
  Mic,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { INTEREST_GROUPS, MAX_TOTAL_INTERESTS } from '../shared/interests';
import { DEPARTMENTS, UNIVERSITY_DIRECTORY } from '../shared/universities';
import { checkSlang } from '../shared/slangFilter';
import type { PublicProfile, SessionInfo } from '../types';

interface ProfilePanelProps {
  profile: PublicProfile;
  sessionInfo: SessionInfo;
  onProfileUpdated: (next: PublicProfile) => void;
  onResetSession: () => Promise<void>;
}

export const ProfilePanel: React.FC<ProfilePanelProps> = ({
  profile,
  sessionInfo,
  onProfileUpdated,
  onResetSession,
}) => {
  const [nickname, setNickname] = useState(profile.nickname);
  const [university, setUniversity] = useState(profile.university);
  const [department, setDepartment] = useState(profile.department);
  const [bio, setBio] = useState(profile.bio);
  const initialCustom = (profile.customInterests || []).slice(0, MAX_TOTAL_INTERESTS);
  const initialPresets = (profile.interests || [])
    .filter((tag) => !initialCustom.some((c) => c.toLowerCase() === tag.toLowerCase()))
    .slice(0, Math.max(0, MAX_TOTAL_INTERESTS - initialCustom.length));
  const [interests, setInterests] = useState<string[]>(initialPresets);
  const [customInterests, setCustomInterests] = useState<string[]>(initialCustom);
  const [showUniversityInGlobal, setShowUniversityInGlobal] = useState<boolean>(
    Boolean(profile.showUniversityInGlobal)
  );
  const [showInterestsInGlobal, setShowInterestsInGlobal] = useState<boolean>(
    Boolean(profile.showInterestsInGlobal)
  );
  const [showUniversityInVoice, setShowUniversityInVoice] = useState<boolean>(
    Boolean(profile.showUniversityInVoice)
  );
  const [showDepartmentInVoice, setShowDepartmentInVoice] = useState<boolean>(
    Boolean(profile.showDepartmentInVoice)
  );
  const [showInterestsInVoice, setShowInterestsInVoice] = useState<boolean>(
    Boolean(profile.showInterestsInVoice)
  );
  const [customInput, setCustomInput] = useState('');
  const [customError, setCustomError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  const totalSelected = interests.length + customInterests.length;
  const atInterestLimit = totalSelected >= MAX_TOTAL_INTERESTS;

  const togglePreset = (tag: string) => {
    setSavedNotice(false);
    setCustomError('');
    setInterests((prev) => {
      if (prev.includes(tag)) {
        return prev.filter((item) => item !== tag);
      }
      if (prev.length + customInterests.length >= MAX_TOTAL_INTERESTS) {
        setCustomError(`You can select up to ${MAX_TOTAL_INTERESTS} interests total (preset + custom combined).`);
        return prev;
      }
      if (customInterests.some((c) => c.toLowerCase() === tag.toLowerCase())) {
        return prev;
      }
      return [...prev, tag];
    });
  };

  const addCustomTag = () => {
    setCustomError('');
    setSavedNotice(false);
    const raw = customInput.trim();
    if (!raw) return;

    const pieces = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const next = [...customInterests];
    for (const p of pieces) {
      if (interests.length + next.length >= MAX_TOTAL_INTERESTS) {
        setCustomError(`You can select up to ${MAX_TOTAL_INTERESTS} interests total (preset + custom combined).`);
        break;
      }
      const check = checkSlang(p);
      if (check.blocked) {
        setCustomError('Custom hobby contains restricted language and cannot be added.');
        return;
      }
      const clean = p.slice(0, 32);
      const existsInCustom = next.some((x) => x.toLowerCase() === clean.toLowerCase());
      const existsInPreset = interests.some((x) => x.toLowerCase() === clean.toLowerCase());
      if (!existsInCustom && !existsInPreset) {
        next.push(clean);
      }
    }
    setCustomInterests(next);
    setCustomInput('');
  };

  const removeCustomTag = (tag: string) => {
    setSavedNotice(false);
    setCustomInterests((prev) => prev.filter((item) => item !== tag));
  };

  const nickCheck = checkSlang(nickname);
  const bioCheck = checkSlang(bio);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSavedNotice(false);

    if (nickCheck.blocked || bioCheck.blocked) {
      setErrorMsg('Please remove restricted language before saving your profile.');
      return;
    }
    const cleanNick = nickname.trim();
    if (cleanNick.length < 2 || cleanNick.length > 24) {
      setErrorMsg('Anonymous nickname must be between 2 and 24 characters.');
      return;
    }

    setSaving(true);
    try {
      const clampedCustom = customInterests.slice(0, MAX_TOTAL_INTERESTS);
      const clampedPresets = interests.slice(0, Math.max(0, MAX_TOTAL_INTERESTS - clampedCustom.length));
      const data = await api.updateProfile({
        nickname: cleanNick,
        university: university.slice(0, 120),
        department: department.slice(0, 100),
        bio: bio.trim().slice(0, 280),
        interests: clampedPresets,
        customInterests: clampedCustom,
        showUniversityInGlobal,
        showInterestsInGlobal,
        showUniversityInVoice,
        showDepartmentInVoice,
        showInterestsInVoice,
      });
      onProfileUpdated(data.profile);
      setSavedNotice(true);
    } catch (err) {
      setErrorMsg((err as Error)?.message || 'Could not save your changes right now.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReset = async () => {
    setResetting(true);
    try {
      await onResetSession();
    } finally {
      setResetting(false);
      setConfirmReset(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-white">Profile</h1>
        <p className="text-sm sm:text-[15px] text-[#b3bfd8] mt-1">
          Customize your anonymous name, university, department, and interests. Everything saves right on this browser.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        <div className="ct-card ct-stage-swap ct-stagger-1 rounded-3xl p-5 sm:p-7 space-y-6">
          <div className="flex items-center gap-4 sm:gap-5">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-[#b9a7ff]/75 bg-gradient-to-br from-[#ae96ff] to-[#56c5e8] flex items-center justify-center text-[#090f1f] font-display font-extrabold text-2xl sm:text-3xl shadow-[0_0_0_6px_rgba(145,122,255,0.12)] shrink-0">
              {nickname.trim().slice(0, 1).toUpperCase() || <Sparkles className="w-7 h-7" />}
            </div>
            <div>
              <h2 className="font-display font-bold text-xl text-white">
                {nickname.trim() || 'Anonymous student'}
              </h2>
              <p className="text-xs sm:text-sm text-[#9ef3d5] mt-1">
                Verified active student · {sessionInfo.studyPeriod || `Class of ${sessionInfo.graduationYear}`}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-bold text-[#dce3f5] mb-1.5">
                Anonymous nickname
              </label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => {
                  setNickname(e.target.value);
                  setSavedNotice(false);
                }}
                maxLength={24}
                placeholder="e.g. Moonlight27"
                className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3 text-base text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff]"
              />
              {nickCheck.blocked && (
                <p className="text-xs text-[#ff8eb2] mt-1 flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5" /> {nickCheck.reason}
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-bold text-[#dce3f5] mb-1.5">Department</label>
              <select
                value={department}
                onChange={(e) => {
                  setDepartment(e.target.value);
                  setSavedNotice(false);
                }}
                className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3 text-base text-white focus:outline-none focus:border-[#9278ff]"
              >
                <option value="">Select department</option>
                {DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-[#dce3f5] mb-1.5">University</label>
            <select
              value={university}
              onChange={(e) => {
                setUniversity(e.target.value);
                setSavedNotice(false);
              }}
              className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3 text-base text-white focus:outline-none focus:border-[#9278ff]"
            >
              {UNIVERSITY_DIRECTORY.map((u) => (
                <option key={u.slug} value={u.name}>
                  {u.name} ({u.type})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-bold text-[#dce3f5] mb-1.5">
              About you (optional)
            </label>
            <textarea
              value={bio}
              onChange={(e) => {
                setBio(e.target.value);
                setSavedNotice(false);
              }}
              maxLength={280}
              rows={3}
              placeholder="Share a quick tagline about what you love talking about…"
              className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3 text-base text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff] resize-none"
            />
            {bioCheck.blocked && (
              <p className="text-xs text-[#ff8eb2] mt-1 flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5" /> {bioCheck.reason}
              </p>
            )}
          </div>
        </div>

        {/* Stranger Chat Privacy Controls */}
        <div className="ct-card rounded-3xl p-5 sm:p-7 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#54b8ff]/15 border border-[#54b8ff]/30 text-[#9ad9ff] flex items-center justify-center shrink-0">
              <Eye className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-lg text-white">Stranger Chat Privacy</h2>
              <p className="text-xs sm:text-sm text-[#a8b2ca] mt-0.5 leading-relaxed">
                In Stranger Chat, only your anonymous nickname is visible by default. Toggle either option if you want partners to see more.
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <label className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/[0.03] border border-white/10 hover:border-[#9278ff]/45 transition-colors cursor-pointer">
              <input
                type="checkbox"
                checked={showUniversityInGlobal}
                onChange={(e) => {
                  setShowUniversityInGlobal(e.target.checked);
                  setSavedNotice(false);
                }}
                className="mt-1 h-4 w-4 rounded accent-[#9278ff] cursor-pointer shrink-0"
              />
              <div>
                <div className="text-sm sm:text-[15px] font-bold text-white">
                  Show my university in Stranger Chat
                </div>
                <p className="text-xs sm:text-sm text-[#a8b2ca] mt-0.5">
                  When unchecked, strangers in Stranger Chat won’t see your university.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/[0.03] border border-white/10 hover:border-[#9278ff]/45 transition-colors cursor-pointer">
              <input
                type="checkbox"
                checked={showInterestsInGlobal}
                onChange={(e) => {
                  setShowInterestsInGlobal(e.target.checked);
                  setSavedNotice(false);
                }}
                className="mt-1 h-4 w-4 rounded accent-[#9278ff] cursor-pointer shrink-0"
              />
              <div>
                <div className="text-sm sm:text-[15px] font-bold text-white">
                  Show my interests in Stranger Chat
                </div>
                <p className="text-xs sm:text-sm text-[#a8b2ca] mt-0.5">
                  When unchecked, your hobbies remain hidden during Stranger Chat sessions.
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Voice Chat Privacy Controls */}
        <div className="ct-card rounded-3xl p-5 sm:p-7 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#6ee7c2]/15 border border-[#6ee7c2]/30 text-[#9ef3d5] flex items-center justify-center shrink-0">
              <Mic className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-lg text-white">Voice Chat Privacy</h2>
              <p className="text-xs sm:text-sm text-[#a8b2ca] mt-0.5 leading-relaxed">
                Only your anonymous nickname is shown in Voice Chat by default. Choose which details your call partner can see.
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <label className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/[0.03] border border-white/10 hover:border-[#6ee7c2]/45 transition-colors cursor-pointer">
              <input
                type="checkbox"
                checked={showUniversityInVoice}
                onChange={(e) => {
                  setShowUniversityInVoice(e.target.checked);
                  setSavedNotice(false);
                }}
                className="mt-1 h-4 w-4 rounded accent-[#6ee7c2] cursor-pointer shrink-0"
              />
              <div>
                <div className="text-sm sm:text-[15px] font-bold text-white">
                  Show my university in Voice Chat
                </div>
                <p className="text-xs sm:text-sm text-[#a8b2ca] mt-0.5">
                  When unchecked, your university stays hidden during live voice calls.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/[0.03] border border-white/10 hover:border-[#6ee7c2]/45 transition-colors cursor-pointer">
              <input
                type="checkbox"
                checked={showDepartmentInVoice}
                onChange={(e) => {
                  setShowDepartmentInVoice(e.target.checked);
                  setSavedNotice(false);
                }}
                className="mt-1 h-4 w-4 rounded accent-[#6ee7c2] cursor-pointer shrink-0"
              />
              <div>
                <div className="text-sm sm:text-[15px] font-bold text-white">
                  Show my department in Voice Chat
                </div>
                <p className="text-xs sm:text-sm text-[#a8b2ca] mt-0.5">
                  When unchecked, your department stays hidden during live voice calls.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/[0.03] border border-white/10 hover:border-[#6ee7c2]/45 transition-colors cursor-pointer">
              <input
                type="checkbox"
                checked={showInterestsInVoice}
                onChange={(e) => {
                  setShowInterestsInVoice(e.target.checked);
                  setSavedNotice(false);
                }}
                className="mt-1 h-4 w-4 rounded accent-[#6ee7c2] cursor-pointer shrink-0"
              />
              <div>
                <div className="text-sm sm:text-[15px] font-bold text-white">
                  Show my interests in Voice Chat
                </div>
                <p className="text-xs sm:text-sm text-[#a8b2ca] mt-0.5">
                  When unchecked, your saved hobbies and shared interests won’t be shown in Voice Chat.
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Hobbies & Interests Selector */}
        <div className="ct-card rounded-3xl p-5 sm:p-7 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-lg text-white">Hobbies & Interests</h2>
              <p className="text-xs sm:text-sm text-[#a8b2ca] mt-0.5">
                Pick up to {MAX_TOTAL_INTERESTS} interests total — combining presets and your own custom hobbies.
              </p>
            </div>
            <span
              className={`text-xs font-bold tabular-nums px-3 py-1 rounded-full border ${
                atInterestLimit
                  ? 'bg-[#ff8eb2]/15 border-[#ff8eb2]/40 text-[#ffc4d6]'
                  : 'bg-[#9278ff]/15 border-[#9278ff]/35 text-[#d7cbff]'
              }`}
            >
              {totalSelected} / {MAX_TOTAL_INTERESTS} selected
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
            <label className="block text-sm font-bold text-[#dce3f5]">
              Add your own custom hobby ({MAX_TOTAL_INTERESTS - totalSelected} slot{MAX_TOTAL_INTERESTS - totalSelected === 1 ? '' : 's'} left)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={customInput}
                onChange={(e) => {
                  setCustomInput(e.target.value);
                  setCustomError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomTag();
                  }
                }}
                maxLength={40}
                disabled={atInterestLimit}
                placeholder={
                  atInterestLimit
                    ? `Limit reached (${MAX_TOTAL_INTERESTS}/${MAX_TOTAL_INTERESTS}). Remove one to add another.`
                    : 'e.g. Stargazing, Lo-fi beats'
                }
                className="flex-1 min-w-0 rounded-xl bg-[#070d1d] border border-white/15 px-4 py-2.5 text-base text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff] disabled:opacity-50"
              />
              <button
                type="button"
                onClick={addCustomTag}
                disabled={atInterestLimit || !customInput.trim()}
                className="ct-btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Plus className="w-4 h-4" />
                <span>Add</span>
              </button>
            </div>

            {customError && (
              <div className="text-xs text-[#ff8eb2] flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>{customError}</span>
              </div>
            )}

            {customInterests.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {customInterests.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => removeCustomTag(tag)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-bold bg-gradient-to-r from-[#54b8ff]/25 to-[#6ee7c2]/25 border border-[#6ee7c2]/60 text-[#d8fff0] cursor-pointer"
                  >
                    <span>{tag}</span>
                    <X className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-5">
            {Object.entries(INTEREST_GROUPS).map(([group, tags]) => (
              <div key={group}>
                <div className="text-xs sm:text-sm font-bold text-[#b9aaff] mb-2.5">{group}</div>
                <div className="flex flex-wrap gap-2">
                  {tags.map((tag) => {
                    const active = interests.includes(tag);
                    const disabled = !active && atInterestLimit;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => togglePreset(tag)}
                        disabled={disabled}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold border transition-all ${
                          active
                            ? 'bg-gradient-to-r from-[#9278ff] to-[#627eff] border-[#b9aaff] text-white shadow-[0_4px_18px_rgba(146,120,255,0.35)] cursor-pointer'
                            : disabled
                            ? 'bg-white/[0.02] border-white/8 text-[#64718f] opacity-50 cursor-not-allowed'
                            : 'bg-white/[0.05] border-white/14 text-[#dbe2f5] hover:border-[#9278ff]/60 hover:bg-white/[0.09] cursor-pointer'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5" />}
                        <span>{tag}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {errorMsg && (
          <div className="p-4 rounded-2xl bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 text-sm text-[#ffc4d6] flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {savedNotice && (
          <div className="p-4 rounded-2xl bg-[#6ee7c2]/12 border border-[#6ee7c2]/30 text-sm text-[#9ef3d5] flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>Your profile and interests have been saved on this browser.</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving || nickCheck.blocked || bioCheck.blocked}
            className="ct-btn-primary w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-2xl text-base font-bold cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>Save profile</span>
          </button>
        </div>
      </form>

      {/* Browser-Saved Data & Quick Reset */}
      <div className="ct-card rounded-3xl p-5 sm:p-7 space-y-4 border border-white/12">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#9278ff]/18 border border-[#9278ff]/35 text-[#c8baff] flex items-center justify-center shrink-0">
            <RotateCcw className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display font-bold text-lg text-white">Saved on this browser</h2>
            <p className="text-xs sm:text-sm text-[#a8b2ca] mt-0.5 leading-relaxed">
              No email or password is stored. Your profile, friends, and friend chats stay saved in this browser until you clear cookies or history (or tap Reset below). To join on another device, just scan your Student ID card again.
            </p>
          </div>
        </div>

        <div className="pt-1 flex flex-wrap items-center justify-end gap-2.5">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-[#ff8eb2] bg-[#ff8eb2]/10 border border-[#ff8eb2]/25 hover:bg-[#ff8eb2]/20 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear browser data & reset</span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5 p-3 rounded-xl bg-[#ff8eb2]/12 border border-[#ff8eb2]/35">
              <span className="text-xs sm:text-sm font-semibold text-[#ffc4d6]">
                Erase your profile, friends, and chats from this browser?
              </span>
              <button
                type="button"
                onClick={() => void handleConfirmReset()}
                disabled={resetting}
                className="px-3.5 py-1.5 rounded-lg text-xs font-extrabold text-white bg-[#ff5c8a] hover:bg-[#ff4378] cursor-pointer"
              >
                {resetting ? 'Clearing…' : 'Yes, clear all'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-bold text-[#dce3f5] bg-white/10 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
