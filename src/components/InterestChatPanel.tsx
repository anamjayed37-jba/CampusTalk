import React from 'react';
import { Globe, Sparkles, UserCog } from 'lucide-react';
import type { LivePresence, PublicProfile, StrangerMessage, StrangerPartner } from '../types';
import { StrangerChatPanel } from './StrangerChatPanel';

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
  onEditProfile?: () => void;
  onStartQueue: (interest: string) => void;
  onCancelSearch: () => void;
  onSendStrangerMessage: (text: string) => void;
  onTyping: (isTyping: boolean) => void;
  onLeaveChat: () => void;
  onAddFriend: () => void;
  onBlockPartner: () => void;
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
  onEditProfile,
  onStartQueue,
  onCancelSearch,
  onSendStrangerMessage,
  onTyping,
  onLeaveChat,
  onAddFriend,
  onBlockPartner,
}) => {
  const myOwnTags = Array.from(
    new Set([...(profile.interests || []), ...(profile.customInterests || [])])
  );
  const hasSavedInterests = myOwnTags.length > 0;

  return (
    <StrangerChatPanel
      title="Interest Chat"
      subtitle="Matches you with verified students from any university in Bangladesh who share your saved interests."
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
      onStartSearch={() => {
        if (!hasSavedInterests) {
          onEditProfile?.();
          return;
        }
        onStartQueue('Any interest');
      }}
      onCancelSearch={onCancelSearch}
      onSendMessage={onSendStrangerMessage}
      onTyping={onTyping}
      onLeaveChat={onLeaveChat}
      onAddFriend={onAddFriend}
      onBlockPartner={onBlockPartner}
      headerControls={
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs text-[#9ef3d5]">
              <Globe className="w-4 h-4 shrink-0" />
              <span>
                Open across <strong>all universities</strong> — matching strictly by the interests saved in your Profile.
              </span>
            </div>
            {onEditProfile && (
              <button
                type="button"
                onClick={onEditProfile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-[#e3dcff] bg-[#9278ff]/20 border border-[#9278ff]/40 hover:bg-[#9278ff]/35 transition-colors cursor-pointer shrink-0"
              >
                <UserCog className="w-3.5 h-3.5" />
                <span>Edit in Profile</span>
              </button>
            )}
          </div>

          {hasSavedInterests ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[#c6d0e8] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#b7a7ff]" />
                <span>Your saved matching interests</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {myOwnTags.map((tag) => (
                  <span
                    key={tag}
                    className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-white/[0.06] border border-white/14 text-[#e6ecfa]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-[#ffd27a]/10 border border-[#ffd27a]/30 text-xs text-[#ffe3a8] flex flex-wrap items-center justify-between gap-3">
              <span>
                You have no saved interests yet. Add your interests in Profile to match with students who share them.
              </span>
              {onEditProfile && (
                <button
                  type="button"
                  onClick={onEditProfile}
                  className="px-3 py-1.5 rounded-lg bg-[#ffd27a]/20 border border-[#ffd27a]/45 text-white font-bold hover:bg-[#ffd27a]/30 transition-colors cursor-pointer shrink-0"
                >
                  Open Profile
                </button>
              )}
            </div>
          )}
        </div>
      }
    />
  );
};
