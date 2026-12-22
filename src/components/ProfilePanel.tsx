import React, { useState } from 'react';
import { Check, Eye, Loader2, Plus, ShieldAlert, X, Sparkles } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { INTEREST_GROUPS, MAX_CUSTOM_INTERESTS } from '../shared/interests';
import { DEPARTMENTS, UNIVERSITY_DIRECTORY } from '../shared/universities';
import { checkSlang } from '../shared/slangFilter';
import type { PublicProfile } from '../types';

interface ProfilePanelProps {
  profile: PublicProfile;
  onProfileUpdated: (next: PublicProfile) => void;
}

export const ProfilePanel: React.FC<ProfilePanelProps> = ({ profile, onProfileUpdated }) => {
  const [nickname, setNickname] = useState(profile.nickname);
  const [university, setUniversity] = useState(profile.university);
  const [department, setDepartment] = useState(profile.department);
  const [bio, setBio] = useState(profile.bio);
  const [interests, setInterests] = useState<string[]>(profile.interests || []);
  const [customInterests, setCustomInterests] = useState<string[]>(profile.customInterests || []);
  const [showUniversityInGlobal, setShowUniversityInGlobal] = useState<boolean>(
    Boolean(profile.showUniversityInGlobal)
  );
  const [showInterestsInGlobal, setShowInterestsInGlobal] = useState<boolean>(
    Boolean(profile.showInterestsInGlobal)
  );
  const [customInput, setCustomInput] = useState('');
  const [customError, setCustomError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const togglePreset = (tag: string) => {
    setSavedNotice(false);
    setInterests((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : prev.length < 40 ? [...prev, tag] : prev
    );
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
      if (next.length >= MAX_CUSTOM_INTERESTS) {
        setCustomError(`You can add up to ${MAX_CUSTOM_INTERESTS} custom hobbies.`);
        break;
      }
      const check = checkSlang(p);
      if (check.blocked) {
        setCustomError('Custom hobby contains restricted language and cannot be added.');
        return;
      }
      const clean = p.slice(0, 32);
      if (!next.some((x) => x.toLowerCase() === clean.toLowerCase())) {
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
      const updatedFields = {
        nickname: cleanNick,
        university: university.slice(0, 120),
        department: department.slice(0, 100),
        bio: bio.trim().slice(0, 280),
        interests: interests.slice(0, 40),
        customInterests: customInterests.slice(0, MAX_CUSTOM_INTERESTS),
        showUniversityInGlobal,
        showInterestsInGlobal,
        updatedAt: serverTimestamp(),
      };
      await updateDoc(doc(db, 'profiles', profile.uid), updatedFields);
      onProfileUpdated({
        ...profile,
        nickname: cleanNick,
        university: university.slice(0, 120),
        department: department.slice(0, 100),
        bio: bio.trim().slice(0, 280),
        interests: interests.slice(0, 40),
        customInterests: customInterests.slice(0, MAX_CUSTOM_INTERESTS),
        showUniversityInGlobal,
        showInterestsInGlobal,
      });
      setSavedNotice(true);
    } catch (err) {
      console.error('Could not save profile:', err);
      setErrorMsg('Could not save your changes right now. Please check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6 ct-enter">
      <div>
        <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-white">Profile</h1>
        <p className="text-sm text-[#a8b2ca] mt-1">
          No photos required — customize your anonymous name, university, department, and interests.
        </p>
      </div>

      {/* Anonymous Identity Header */}
      <div className="ct-card rounded-3xl p-6 sm:p-7 space-y-6">
        <div className="flex items-center gap-5">
          <div className="w-20 h-20 rounded-full border-2 border-[#b9a7ff]/75 bg-gradient-to-br from-[#ae96ff] to-[#56c5e8] flex items-center justify-center text-[#090f1f] font-display font-extrabold text-3xl shadow-[0_0_0_6px_rgba(145,122,255,0.12)] shrink-0">
            {nickname.trim().slice(0, 1).toUpperCase() || <Sparkles className="w-7 h-7" />}
          </div>
          <div>
            <h2 className="font-display font-bold text-xl text-white">
              {nickname.trim() || 'Anonymous student'}
            </h2>
            <p className="text-xs text-[#a8b2ca] mt-1">
              Email and student ID remain strictly private and never appear to anyone else.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-[#dce3f5] mb-1.5">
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
              className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3 text-sm text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff]"
            />
            {nickCheck.blocked && (
              <p className="text-xs text-[#ff8eb2] mt-1 flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5" /> {nickCheck.reason}
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-[#dce3f5] mb-1.5">Department</label>
            <select
              value={department}
              onChange={(e) => {
                setDepartment(e.target.value);
                setSavedNotice(false);
              }}
              className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3 text-sm text-white focus:outline-none focus:border-[#9278ff]"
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
          <label className="block text-xs font-bold text-[#dce3f5] mb-1.5">University</label>
          <select
            value={university}
            onChange={(e) => {
              setUniversity(e.target.value);
              setSavedNotice(false);
            }}
            className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3 text-sm text-white focus:outline-none focus:border-[#9278ff]"
          >
            {UNIVERSITY_DIRECTORY.map((u) => (
              <option key={u.slug} value={u.name}>
                {u.name} ({u.type})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#dce3f5] mb-1.5">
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
            className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3 text-sm text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff] resize-none"
          />
          {bioCheck.blocked && (
            <p className="text-xs text-[#ff8eb2] mt-1 flex items-center gap-1">
              <ShieldAlert className="w-3.5 h-3.5" /> {bioCheck.reason}
            </p>
          )}
        </div>
      </div>

      {/* Global Chat Privacy Controls */}
      <div className="ct-card rounded-3xl p-6 sm:p-7 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#54b8ff]/15 border border-[#54b8ff]/30 text-[#9ad9ff] flex items-center justify-center shrink-0">
            <Eye className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display font-bold text-lg text-white">Global Chat Privacy</h2>
            <p className="text-xs text-[#a8b2ca] mt-0.5 leading-relaxed">
              In Global Chat, only your anonymous nickname is visible by default. Check either option below if you want partners to see more. Interest Chat always matches strictly within your own university.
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
              className="mt-0.5 h-4 w-4 rounded border-white/25 bg-[#070d1d] text-[#9278ff] focus:ring-[#9278ff] accent-[#9278ff] cursor-pointer shrink-0"
            />
            <div>
              <div className="text-sm font-bold text-white">
                Show my university in Global Chat
              </div>
              <p className="text-xs text-[#a8b2ca] mt-0.5">
                When unchecked, strangers in Global Chat will not see which university you attend.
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
              className="mt-0.5 h-4 w-4 rounded border-white/25 bg-[#070d1d] text-[#9278ff] focus:ring-[#9278ff] accent-[#9278ff] cursor-pointer shrink-0"
            />
            <div>
              <div className="text-sm font-bold text-white">
                Show my interests in Global Chat
              </div>
              <p className="text-xs text-[#a8b2ca] mt-0.5">
                When unchecked, your shared hobbies and tags remain hidden during Global Chat sessions.
              </p>
            </div>
          </label>
        </div>
      </div>

      {/* Hobbies & Interests Selector */}
      <div className="ct-card rounded-3xl p-6 sm:p-7 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-bold text-lg text-white">Hobbies & Interests</h2>
            <p className="text-xs text-[#a8b2ca] mt-0.5">
              Tap rounded hobby pills to select them — selected hobbies light up with your accent color.
            </p>
          </div>
          <span className="text-xs font-bold text-[#c8baff] tabular-nums">
            {interests.length} selected · {customInterests.length}/{MAX_CUSTOM_INTERESTS} custom
          </span>
        </div>

        {/* Custom Hobby Tagline Input */}
        <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
          <label className="block text-xs font-bold text-[#dce3f5]">
            Add your own custom hobbies (max {MAX_CUSTOM_INTERESTS})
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
              disabled={customInterests.length >= MAX_CUSTOM_INTERESTS}
              placeholder="e.g. Stargazing, Lo-fi beats, Tea walks"
              className="flex-1 min-w-0 rounded-xl bg-[#070d1d] border border-white/15 px-4 py-2.5 text-sm text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff] disabled:opacity-50"
            />
            <button
              type="button"
              onClick={addCustomTag}
              disabled={customInterests.length >= MAX_CUSTOM_INTERESTS || !customInput.trim()}
              className="ct-btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer shrink-0"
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold bg-gradient-to-r from-[#54b8ff]/25 to-[#6ee7c2]/25 border border-[#6ee7c2]/60 text-[#d8fff0] hover:brightness-110 transition-all cursor-pointer"
                >
                  <span>{tag}</span>
                  <X className="w-3.5 h-3.5" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Grouped Preset Rounded Hobbies */}
        <div className="space-y-5">
          {Object.entries(INTEREST_GROUPS).map(([group, tags]) => (
            <div key={group}>
              <div className="text-xs font-bold text-[#b9aaff] mb-2.5">{group}</div>
              <div className="flex flex-wrap gap-2">
                {tags.map((tag) => {
                  const active = interests.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => togglePreset(tag)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                        active
                          ? 'bg-gradient-to-r from-[#9278ff] to-[#627eff] border-[#b9aaff] text-white shadow-[0_4px_18px_rgba(146,120,255,0.35)]'
                          : 'bg-white/[0.05] border-white/14 text-[#dbe2f5] hover:border-[#9278ff]/60 hover:bg-white/[0.09]'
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
        <div className="p-4 rounded-2xl bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 text-xs text-[#ffc4d6] flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {savedNotice && (
        <div className="p-4 rounded-2xl bg-[#6ee7c2]/12 border border-[#6ee7c2]/30 text-xs text-[#9ef3d5] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>Your profile and interests have been saved.</span>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving || nickCheck.blocked || bioCheck.blocked}
          className="ct-btn-primary inline-flex items-center gap-2 px-7 py-3.5 rounded-2xl text-sm font-bold cursor-pointer"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
          <span>Save changes</span>
        </button>
      </div>
    </form>
  );
};
