import React, { useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { ALL_INTERESTS } from '../shared/interests';
import type { LivePresence, PublicProfile, StrangerMessage, StrangerPartner } from '../types';
import { StrangerChatPanel, type ReportReason } from './StrangerChatPanel';

interface InterestChatPanelProps {
  profile: PublicProfile;
  presence: LivePresence;
  isSearching: boolean;
  partner: StrangerPartner | null;
  sharedInterest: string;
  messages: StrangerMessage[];
  partnerTyping: boolean;
  endedNotice: string;
  slangWarning: string;
  friendRequestSent: boolean;
  alreadyFriend: boolean;
  wsConnected?: boolean;
  actionError?: string;
  otherModeNotice?: string;
  onJumpToOtherMode?: () => void;
  onStartQueue: (interest: string) => void;
  onCancelSearch: () => void;
  onSendStrangerMessage: (text: string) => void;
  onTyping: (isTyping: boolean) => void;
  onLeaveChat: () => void;
  onAddFriend: () => void;
  onBlockPartner: () => void;
  onReportPartner: (reason: ReportReason, details: string, alsoBlock: boolean) => Promise<void>;
}

export const InterestChatPanel: React.FC<InterestChatPanelProps> = ({
  profile,
  presence,
  isSearching,
  partner,
  sharedInterest,
  messages,
  partnerTyping,
  endedNotice,
  slangWarning,
  friendRequestSent,
  alreadyFriend,
  wsConnected,
  actionError,
  otherModeNotice,
  onJumpToOtherMode,
  onStartQueue,
  onCancelSearch,
  onSendStrangerMessage,
  onTyping,
  onLeaveChat,
  onAddFriend,
  onBlockPartner,
  onReportPartner,
}) => {
  const [selectedInterest, setSelectedInterest] = useState<string>('Any interest');

  const myOwnTags = Array.from(new Set([...profile.interests, ...profile.customInterests]));
  const selectableTags = Array.from(new Set([...myOwnTags, ...ALL_INTERESTS]));

  return (
    <StrangerChatPanel
      title="Interest Chat"
      subtitle={`Strictly matches only with students from ${profile.university} who share your interest.`}
      mode="interest"
      presence={presence}
      myUid={profile.uid}
      isSearching={isSearching}
      partner={partner}
      sharedInterest={sharedInterest}
      messages={messages}
      partnerTyping={partnerTyping}
      endedNotice={endedNotice}
      slangWarning={slangWarning}
      friendRequestSent={friendRequestSent}
      alreadyFriend={alreadyFriend}
      wsConnected={wsConnected}
      actionError={actionError}
      otherModeNotice={otherModeNotice}
      onJumpToOtherMode={onJumpToOtherMode}
      onStartSearch={() => onStartQueue(selectedInterest)}
      onCancelSearch={onCancelSearch}
      onSendMessage={onSendStrangerMessage}
      onTyping={onTyping}
      onLeaveChat={onLeaveChat}
      onAddFriend={onAddFriend}
      onBlockPartner={onBlockPartner}
      onReportPartner={onReportPartner}
      headerControls={
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#9ef3d5]">
            <GraduationCap className="w-4 h-4 shrink-0" />
            <span>
              Campus locked to <strong>{profile.university}</strong> — students from other universities will never appear here.
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-bold text-[#c6d0e8] mb-1.5">
                Filter by interest
              </label>
              <select
                value={selectedInterest}
                onChange={(e) => setSelectedInterest(e.target.value)}
                className="w-full rounded-xl bg-[#070d1d] border border-white/14 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#9278ff]"
              >
                <option value="Any interest">Any of my saved interests</option>
                {selectableTags.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            </div>

            {myOwnTags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {myOwnTags.slice(0, 5).map((tag) => {
                  const active = selectedInterest === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setSelectedInterest(active ? 'Any interest' : tag)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#9278ff] border-[#b7a7ff] text-white'
                          : 'bg-white/[0.05] border-white/12 text-[#d5dcf0] hover:border-[#9278ff]/50'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="text-[11px] text-[#a8b2ca]">
                Tip: Add your hobbies in Profile to match even faster with students from {profile.university}.
              </div>
            )}
          </div>
        </div>
      }
    />
  );
};
